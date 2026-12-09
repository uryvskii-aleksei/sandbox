"""Правила стола. Состояние комнаты меняется внутри транзакции сервера."""

import secrets
from collections import Counter

MIN_PLAYERS = 4
MAX_PLAYERS = 12
DURATION = {"night": 75, "day": 120, "vote": 60}


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def clean_text(value, limit, label):
    if not isinstance(value, str):
        raise Problem(f"Проверьте поле «{label}».")
    value = " ".join(value.split())
    if not 1 <= len(value) <= limit or not value.isprintable():
        raise Problem(f"Поле «{label}» должно содержать от 1 до {limit} символов.")
    return value


def new_room():
    return {"players": {}, "host": "", "phase": "lobby", "step": 0, "round": 0,
            "deadline": 0, "moves": {}, "winner": None, "history": [], "chat": []}


def seat(room, key, name):
    for pid, player in room["players"].items():
        if player["key"] == key:
            return pid
    if room["phase"] != "lobby":
        raise Problem("Партия уже началась. Присоединиться можно до раздачи карт.", 409)
    if len(room["players"]) >= MAX_PLAYERS:
        raise Problem("Все места за столом заняты.", 409)
    name = clean_text(name, 24, "Имя")
    if any(p["name"].casefold() == name.casefold() for p in room["players"].values()):
        raise Problem("Это имя уже занято за столом.", 409)
    pid = secrets.token_hex(8)
    room["players"][pid] = {"key": key, "name": name, "alive": True, "role": None, "checks": []}
    if not room["host"]:
        room["host"] = pid
    return pid


def host_only(room, pid):
    if room["host"] != pid:
        raise Problem("Это действие доступно организатору.", 403)


def add_bot(room, pid, expected_size):
    host_only(room, pid)
    players = room["players"]
    if room["phase"] != "lobby" or len(players) != expected_size:
        raise Problem("Состав стола изменился. Проверьте список игроков.", 409)
    names = {p["name"].casefold() for p in players.values()}
    number = next(n for n in range(1, MAX_PLAYERS + 2) if f"бот {n}" not in names)
    bot = seat(room, "bot:" + secrets.token_hex(16), f"Бот {number}")
    players[bot]["bot"] = True


def phase(room, name, now):
    room.update(phase=name, step=room["step"] + 1, moves={},
                deadline=now + DURATION[name] if name in DURATION else 0)
    if name in ("night", "vote"):
        actors = eligible(room)
        for actor in actors:
            player = room["players"][actor]
            if player.get("bot"):
                options = targets(room, actor)
                if name == "vote" and player["role"] == "mafia":
                    options = [p for p in options if room["players"][p]["role"] != "mafia"]
                room["moves"][actor] = secrets.choice(options)
        if actors and actors == room["moves"].keys():
            room["deadline"] = now + 2


def record(room, message):
    room["history"] = (room["history"] + [message])[-32:]


def start(room, pid, now):
    host_only(room, pid)
    n = len(room["players"])
    if room["phase"] != "lobby" or n < MIN_PLAYERS:
        raise Problem(f"Для раздачи соберите от {MIN_PLAYERS} до {MAX_PLAYERS} игроков в лобби.", 409)
    mafia_count = 1 if n < 7 else 2 if n < 10 else 3
    deck = ["mafia"] * mafia_count + ["doctor", "detective"] + ["citizen"] * (n - mafia_count - 2)
    secrets.SystemRandom().shuffle(deck)
    for player, role in zip(room["players"].values(), deck):
        player["role"] = role
    room["round"] = 1
    record(room, "Карты розданы. Город засыпает.")
    phase(room, "night", now)


def living(room):
    return {pid: p for pid, p in room["players"].items() if p["alive"]}


def eligible(room):
    return {pid for pid, p in living(room).items()
            if room["phase"] == "vote" or (room["phase"] == "night" and p["role"] != "citizen")}


def targets(room, pid):
    if pid not in eligible(room):
        return []
    role = room["players"][pid]["role"]
    if room["phase"] == "vote":
        return [other for other in living(room) if other != pid]
    return [other for other, player in living(room).items()
            if (role != "mafia" or player["role"] != "mafia") and (role != "detective" or other != pid)]


def choice(votes):
    top = Counter(votes).most_common(2)
    if not top or (len(top) == 2 and top[0][1] == top[1][1]):
        return None
    return top[0][0]


def advance(room, now):
    current = room["phase"]
    if current == "day":
        phase(room, "vote", now)
        return
    players, moves = room["players"], room["moves"]
    if current == "night":
        victim = choice(target for actor, target in moves.items() if players[actor]["role"] == "mafia")
        for actor, target in moves.items():
            role = players[actor]["role"]
            if role == "doctor" and target == victim:
                victim = None
            if role == "detective":
                players[actor]["checks"].append({"round": room["round"], "name": players[target]["name"],
                                                 "mafia": players[target]["role"] == "mafia"})
        event = f"Ночью выбыл игрок {players[victim]['name']}." if victim else "Этой ночью все выжили."
    else:
        victim = choice(moves.values())
        event = f"Город исключил игрока {players[victim]['name']}." if victim else "Город никого не исключил."
    record(room, f"Круг {room['round']}. {event}")
    if victim:
        players[victim]["alive"] = False
    survivors = living(room)
    mafias = sum(p["role"] == "mafia" for p in survivors.values())
    if mafias == 0 or mafias >= len(survivors) - mafias:
        room["winner"] = "city" if mafias == 0 else "mafia"
        phase(room, "finished", now)
    elif current == "night":
        phase(room, "day", now)
    else:
        room["round"] += 1
        phase(room, "night", now)


def act(room, pid, action, payload, now):
    if action == "addBot":
        add_bot(room, pid, payload.get("seats"))
        return
    if action == "start" and payload.get("step", room["step"]) == room["step"]:
        start(room, pid, now)
        return
    if payload.get("step") != room["step"]:
        raise Problem("Этап изменился. Обновите стол.", 409)
    if action == "removeBot":
        host_only(room, pid)
        target = payload.get("target")
        if room["phase"] != "lobby":
            raise Problem("Убрать бота можно только до раздачи.", 409)
        if not isinstance(target, str) or not room["players"].get(target, {}).get("bot"):
            raise Problem("Бота нет за столом. Проверьте список игроков.", 409)
        del room["players"][target]
    elif action == "rematch":
        host_only(room, pid)
        if room["phase"] != "finished":
            raise Problem("Сыграть ещё можно после окончания партии.", 409)
        players = room["players"]
        for player in players.values():
            player.update(alive=True, role=None, checks=[])
        lobby = new_room()
        lobby.update(players=players, host=pid, step=room["step"] + 1, game=room.get("game", 1) + 1)
        room.update(lobby)
    elif action == "openVote":
        host_only(room, pid)
        if room["phase"] != "day":
            raise Problem("Обсуждение уже закончилось.", 409)
        advance(room, now)
    elif action == "move":
        target = payload.get("target")
        if target not in targets(room, pid):
            raise Problem("Этот ход сейчас недоступен.", 409)
        previous = room["moves"].get(pid)
        if previous and previous != target:
            raise Problem("Ваш ход уже принят.", 409)
        room["moves"][pid] = target
        if eligible(room) == room["moves"].keys():
            advance(room, now)
    elif action == "chat":
        player = room["players"][pid]
        if not player["alive"] or room["phase"] not in ("lobby", "day", "vote"):
            raise Problem("Чат сейчас закрыт.", 403)
        message = clean_text(payload.get("text"), 400, "Сообщение")
        if any(m["id"] == payload.get("messageId") and m["by"] == pid for m in room["chat"]):
            return
        if any(m["by"] == pid and m["at"] + 1 > now for m in room["chat"]):
            raise Problem("Подождите секунду перед следующим сообщением.", 429)
        mid = clean_text(payload.get("messageId"), 64, "Номер сообщения")
        room["chat"] = (room["chat"] + [{"id": mid, "by": pid, "name": player["name"],
                                         "text": message, "at": now}])[-60:]
    else:
        raise Problem("Неизвестное действие.")


def view(room, pid):
    player = room["players"][pid]
    people = []
    for other, p in room["players"].items():
        public = {"id": other, "name": p["name"], "alive": p["alive"]}
        if p.get("bot"):
            public["bot"] = True
        if room["phase"] == "finished" or (player["role"] == "mafia" and p["role"] == "mafia"):
            public["role"] = p["role"]
        people.append(public)
    return {"game": room.get("game", 1), "phase": room["phase"], "round": room["round"], "step": room["step"],
            "deadline": room["deadline"], "winner": room["winner"], "players": people,
            "host": room["host"], "me": pid, "role": player["role"], "checks": player["checks"],
            "targets": targets(room, pid), "move": room["moves"].get(pid),
            "chat": room["chat"], "history": room["history"]}
