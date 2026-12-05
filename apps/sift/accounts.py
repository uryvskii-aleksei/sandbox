"""Учётные записи, закрытые сессии и перенос прежних журналов."""

import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from contextlib import closing

from catalog import connect

LIFETIME = 30 * 86400
ROUNDS = 600_000


class AuthError(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session(path, token):
    if not re.fullmatch(r"[a-f0-9]{64}", token):
        return None
    with closing(connect(path)) as db:
        return db.execute(
            "SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account "
            "WHERE s.token=? AND s.expires>?",
            (digest(token), int(time.time())),
        ).fetchone()


def cookie_value(token, local, age=LIFETIME):
    path = "/" if local else "/sift/"
    secure = "" if local else "; Secure"
    return f"sift_session={token}; Path={path}; HttpOnly; SameSite=Lax; Max-Age={age}{secure}"


def authenticate(path, action, data, current, legacy, remote, local):
    if action == "logout":
        with closing(connect(path)) as db, db:
            db.execute("DELETE FROM sessions WHERE token=?", (digest(current),))
        return None, ""
    email = data.get("email")
    password = data.get("password")
    if not isinstance(email, str) or not isinstance(password, str) or not password:
        raise AuthError(400, "Введите адрес электронной почты и пароль.")
    email = email.strip()
    if not re.fullmatch(r"[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+", email):
        raise AuthError(400, "Проверьте адрес электронной почты.")
    key = email.casefold()
    stamp = int(time.time())
    # Ограничиваем частоту дорогих вычислений независимо от выбранного адреса.
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        slot = stamp // 300
        peer = digest(remote)
        db.execute("DELETE FROM login_attempts WHERE slot<?", (slot,))
        db.execute(
            "INSERT INTO login_attempts VALUES(?,?,1) ON CONFLICT(peer,slot) "
            "DO UPDATE SET count=count+1",
            (peer, slot),
        )
        attempts = db.execute(
            "SELECT count FROM login_attempts WHERE peer=? AND slot=?", (peer, slot)
        ).fetchone()[0]
        if attempts > 40:
            raise AuthError(429, "Попробуйте снова через пять минут.")
        user = db.execute("SELECT * FROM accounts WHERE email_key=?", (key,)).fetchone()
    salt = user["salt"] if user and action == "login" else secrets.token_bytes(16)
    rounds = user["rounds"] if user and action == "login" else ROUNDS
    verifier = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, rounds)
    if action == "login" and (
        not user or not hmac.compare_digest(verifier, user["verifier"])
    ):
        raise AuthError(401, "Почта или пароль введены неверно.")
    token = secrets.token_hex(32)
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if action == "register":
            account = "account:" + secrets.token_hex(16)
            try:
                db.execute(
                    "INSERT INTO accounts VALUES(?,?,?,?,?,?)",
                    (account, email, key, salt, rounds, verifier),
                )
            except sqlite3.IntegrityError:
                raise AuthError(
                    409, "Не удалось зарегистрировать этот адрес. Попробуйте войти."
                ) from None
            if local:
                db.execute(
                    "INSERT OR IGNORE INTO maintenance VALUES('local_cli_owner',?)",
                    (account,),
                )
                if (
                    db.execute(
                        "SELECT value FROM maintenance WHERE key='local_cli_owner'"
                    ).fetchone()[0]
                    == account
                ):
                    db.execute(
                        "UPDATE owners SET owner=? WHERE owner='local'", (account,)
                    )
        else:
            account, email = user["id"], user["email"]
        if re.fullmatch(r"[a-f0-9]{64}", legacy):
            db.execute(
                "UPDATE owners SET owner=? WHERE owner=?", (account, digest(legacy))
            )
        db.execute(
            "DELETE FROM sessions WHERE expires<=? OR token=?", (stamp, digest(current))
        )
        db.execute(
            "INSERT INTO sessions VALUES(?,?,?)",
            (digest(token), account, stamp + LIFETIME),
        )
    return email, token
