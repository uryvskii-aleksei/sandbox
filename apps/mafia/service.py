"""HTTP API стола и почтовые приглашения."""

import hashlib
import json
import re
import sqlite3
import subprocess
import time
from contextlib import closing
from email.message import EmailMessage
from http import HTTPStatus
from pathlib import Path
from uuid import uuid4

from game import MAX_PLAYERS, Problem, act, advance, host_only, new_room, seat, view


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def address(value):
    if not isinstance(value, str) or len(value) > 254 or not re.fullmatch(
        r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", value
    ):
        raise Problem("Проверьте адрес электронной почты.")
    return value


class Mailer:
    def __init__(self, url, sender=None, outbox=None):
        self.url, self.sender, self.outbox = url, sender, outbox

    def send(self, recipient, room_id):
        if not self.sender and not self.outbox:
            raise Problem("Организатору сервера нужно настроить отправителя почты.", 503)
        msg = EmailMessage()
        msg["From"] = address(self.sender or "preview@example.test")
        msg["To"] = recipient
        msg["Subject"] = "Приглашение за стол mafia"
        msg.set_content("Вас приглашают сыграть в mafia. Откройте ссылку, введите имя и займите "
                        f"место до начала партии.\n\n{self.url}#room={room_id}\n")
        if self.outbox is not None:
            self.outbox.mkdir(mode=0o700, parents=True, exist_ok=True)
            (self.outbox / f"{uuid4().hex}.eml").write_bytes(msg.as_bytes())
            return "preview"
        subprocess.run(["/usr/sbin/sendmail", "-i", "-t"], input=msg.as_bytes(), check=True,
                       timeout=8, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return "accepted"


SCHEMA = """
CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL, created INTEGER NOT NULL,
    origin TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY, room TEXT NOT NULL, recipient TEXT NOT NULL, origin TEXT NOT NULL,
    created INTEGER NOT NULL, status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS invite_time ON invites(created);
CREATE INDEX IF NOT EXISTS room_time ON rooms(updated);
"""


class TableService:
    def __init__(self, database, mailer, clock=time.time):
        self.database, self.mailer, self.clock = Path(database), mailer, clock
        self.database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.database)) as db:
            db.executescript(SCHEMA)

    def reserve_invite(self, db, room_id, email, origin, now):
        recipient = digest(email.casefold())
        recent = db.execute("SELECT status FROM invites WHERE room=? AND recipient=? AND created>? "
                            "ORDER BY id DESC LIMIT 1", (room_id, recipient, now - 900)).fetchone()
        if recent:
            return None, recent[0]
        counts = db.execute("SELECT count(*), count(CASE WHEN origin=? THEN 1 END), "
                            "count(CASE WHEN room=? THEN 1 END), count(CASE WHEN recipient=? THEN 1 END) "
                            "FROM invites WHERE created>?", (origin, room_id, recipient, now - 3600)).fetchone()
        if any(n >= limit for n, limit in zip(counts, (120, 24, 16, 3))):
            raise Problem("Достигнут часовой лимит приглашений.", 429)
        cursor = db.execute("INSERT INTO invites(room,recipient,origin,created,status) VALUES(?,?,?,?,'pending')",
                            (room_id, recipient, origin, now))
        return cursor.lastrowid, "pending"

    def request(self, payload, remote):
        room_id, token, action = (payload.get(k) for k in ("room", "token", "action"))
        if not isinstance(token, str) or not re.fullmatch("[a-f0-9]{64}", token):
            raise Problem("Обновите страницу для входа за стол.")
        if not isinstance(room_id, str) or not re.fullmatch("[a-f0-9]{32}", room_id):
            raise Problem("Ссылка на комнату неполная.", 404)
        if not isinstance(action, str):
            raise Problem("Укажите действие.")
        key, origin = digest(token), digest(remote)
        now = int(self.clock())
        invite_id = None
        mail_status = None
        with closing(sqlite3.connect(self.database, timeout=5)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if action == "create":
                db.execute("DELETE FROM rooms WHERE updated <= ?", (now - 86400,))
                db.execute("DELETE FROM invites WHERE created <= ?", (now - 86400,))
            row = db.execute("SELECT data FROM rooms WHERE id=? AND updated>?",
                             (room_id, now - 86400)).fetchone()
            if not row:
                if action != "create":
                    raise Problem("Стол закрыт или срок приглашения истёк.", 404)
                count, = db.execute("SELECT count(*) FROM rooms WHERE origin=? AND created>?",
                                    (origin, now - 3600)).fetchone()
                if count >= 10:
                    raise Problem("Достигнут часовой лимит новых комнат.", 429)
                room = new_room()
                pid = seat(room, key, payload.get("name"))
                db.execute("INSERT INTO rooms VALUES(?,?,?,?,?)", (room_id, json.dumps(room), now, now, origin))
            else:
                room = json.loads(row[0])
                pid = next((p for p, data in room["players"].items() if data["key"] == key), None)
                if room["deadline"] and now >= room["deadline"]:
                    advance(room, now)
                    # Запоздалый ход может быть отклонён. Смена этапа всё равно сохраняется.
                    db.execute("UPDATE rooms SET data=?, updated=? WHERE id=?", (json.dumps(room), now, room_id))
                    db.commit()
                    db.execute("BEGIN IMMEDIATE")
                    room = json.loads(db.execute("SELECT data FROM rooms WHERE id=?", (room_id,)).fetchone()[0])
                if action == "join":
                    pid = seat(room, key, payload.get("name"))
                elif action == "state" and not pid:
                    return {"serverTime": now, "joinable": room["phase"] == "lobby" and len(room["players"]) < MAX_PLAYERS,
                            "playing": room["phase"] != "lobby"}
                elif not pid:
                    raise Problem("Сначала займите место за столом.", 403)
                elif action == "create":
                    host_only(room, pid)
                elif action == "leave":
                    if room["phase"] != "lobby":
                        raise Problem("Партия уже началась.", 409)
                    del room["players"][pid]
                    if not room["players"]:
                        db.execute("DELETE FROM rooms WHERE id=?", (room_id,))
                    else:
                        if room["host"] == pid:
                            room["host"] = next(iter(room["players"]))
                        db.execute("UPDATE rooms SET data=?, updated=? WHERE id=?", (json.dumps(room), now, room_id))
                    return {"left": True}
                elif action == "invite":
                    host_only(room, pid)
                    if room["phase"] != "lobby":
                        raise Problem("Приглашать можно до раздачи карт.", 409)
                    email = address(payload.get("email"))
                    invite_id, mail_status = self.reserve_invite(db, room_id, email, origin, now)
                elif action not in ("state", "create"):
                    act(room, pid, action, payload, now)
                if action not in ("state", "create"):
                    db.execute("UPDATE rooms SET data=?, updated=? WHERE id=?", (json.dumps(room), now, room_id))
            result = view(room, pid)
            result["serverTime"] = now
        if invite_id is not None:
            try:
                mail_status = self.mailer.send(email, room_id)
            except (subprocess.TimeoutExpired, TimeoutError):
                mail_status = "unknown"
            except (OSError, subprocess.CalledProcessError, Problem):
                mail_status = "failed"
            with closing(sqlite3.connect(self.database)) as db, db:
                db.execute("UPDATE invites SET status=? WHERE id=?", (mail_status, invite_id))
        if mail_status:
            result["mail"] = mail_status
        return result

    def __call__(self, env, respond):
        status = 200
        try:
            if env["REQUEST_METHOD"] != "POST":
                raise Problem("Используйте POST.", 405)
            if env.get("CONTENT_TYPE", "").split(";")[0] != "application/json":
                raise Problem("Ожидается JSON.", 415)
            size = int(env.get("CONTENT_LENGTH") or "0")
            if not 0 < size <= 8192:
                raise Problem("Недопустимый размер запроса.", 413)
            data = json.loads(env["wsgi.input"].read(size))
            if not isinstance(data, dict):
                raise Problem("Некорректный запрос.")
            result = self.request(data, env.get("REMOTE_ADDR", "local"))
        except Problem as error:
            status, result = error.status, {"error": str(error)}
        except (ValueError, UnicodeError, RecursionError):
            status, result = 400, {"error": "Некорректный запрос."}
        except sqlite3.Error:
            status, result = 503, {"error": "Хранилище временно недоступно. Повторите попытку."}
        body = json.dumps(result, ensure_ascii=False).encode()
        respond(f"{status} {HTTPStatus(status).phrase}", [("Content-Type", "application/json; charset=utf-8"),
                ("Cache-Control", "no-store"), ("Content-Length", str(len(body)))])
        return [body]
