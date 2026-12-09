"""Локальный предпросмотр Amodu, игровой комнаты и почтового ящика."""

import argparse
import mimetypes
from pathlib import Path
from wsgiref.simple_server import make_server

from service import Mailer, TableService

APP = Path(__file__).resolve().parent
HOME_SITE = APP.parent / "amodu" / "site"


def preview(database_dir, url):
    api = TableService(database_dir / "rooms.sqlite3", Mailer(url, outbox=database_dir / "mail"))

    def application(env, respond):
        path = env["PATH_INFO"]
        if path == "/mafia/api.cgi":
            return api(env, respond)
        if path == "/mafia":
            respond("301 Moved Permanently", [("Location", "/mafia/")])
            return []
        game = path.startswith("/mafia/")
        root = APP / "site" if game else HOME_SITE
        name = path.removeprefix("/mafia/" if game else "/") or "index.html"
        file = (root / name).resolve()
        if not file.is_relative_to(root) or file.suffix not in (".html", ".css", ".js", ".jpg", ".webp", ".svg") or not file.is_file():
            respond("404 Not Found", [("Content-Type", "text/plain")])
            return [b"404"]
        respond("200 OK", [("Content-Type", mimetypes.guess_type(file.name)[0])])
        return [file.read_bytes()]

    return application


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4187)
    parser.add_argument("--data", type=Path, default=Path.home() / ".local" / "share" / "mafia-preview")
    args = parser.parse_args()
    base = f"http://127.0.0.1:{args.port}"
    with make_server("127.0.0.1", args.port, preview(args.data, base + "/mafia/")) as server:
        print(f"Главная {base}/ · Игра {base}/mafia/ · Письма {args.data / 'mail'}", flush=True)
        server.serve_forever()
