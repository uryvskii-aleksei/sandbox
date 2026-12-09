"""HTTP API игрового стола."""

import hashlib
import json
import re
import sqlite3
import time
from contextlib import closing
from http import HTTPStatus
from pathlib import Path

from game import MAX_PLAYERS, Problem, act, advance, host_only, new_room, seat, view


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


SCHEMA = """
CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL, created INTEGER NOT NULL,
    origin TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_time ON rooms(updated);
"""


class TableService:
    def __init__(self, database, clock=time.time):
        self.database, self.clock = Path(database), clock
        self.database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.database)) as db:
            db.executescript(SCHEMA)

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
        with closing(sqlite3.connect(self.database, timeout=5)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if action == "create":
                db.execute("DELETE FROM rooms WHERE updated <= ?", (now - 86400,))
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
                if room["phase"] == "day" or (room["deadline"] and now >= room["deadline"]):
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
                    humans = [p for p, member in room["players"].items() if not member.get("bot")]
                    if not humans:
                        db.execute("DELETE FROM rooms WHERE id=?", (room_id,))
                    else:
                        if room["host"] == pid:
                            room["host"] = humans[0]
                        db.execute("UPDATE rooms SET data=?, updated=? WHERE id=?", (json.dumps(room), now, room_id))
                    return {"left": True}
                elif action not in ("state", "create"):
                    act(room, pid, action, payload, now)
                if action not in ("state", "create"):
                    db.execute("UPDATE rooms SET data=?, updated=? WHERE id=?", (json.dumps(room), now, room_id))
            result = view(room, pid)
            result["serverTime"] = now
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
