import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from game import Problem
from service import TableService


class TableTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.now = 100000
        self.api = TableService(self.path / "db", lambda: self.now)
        self.room = "11" * 16
        self.call(1, "create", name="Игрок 1")

    def call(self, number, action="state", **values):
        return self.api.request({"room": self.room, "token": f"{number:064x}",
                                 "action": action, **values}, "test-client")

    def test_solo_game_with_four_bots(self):
        for size in range(1, 5):
            self.call(1, "addBot", seats=size)
        with self.assertRaises(Problem):
            self.call(1, "addBot", seats=4)
        lobby = self.call(1)
        self.assertEqual(sum(bool(p.get("bot")) for p in lobby["players"]), 4)
        # Организатор получает карту мафии. Боты выбирают первую доступную цель.
        with patch("game.secrets.SystemRandom.shuffle"), patch("game.secrets.choice", side_effect=lambda ids: ids[0]):
            night = self.call(1, "start")
            self.assertEqual(night["role"], "mafia")
            with self.assertRaises(Problem):
                self.call(1, "addBot", seats=5)
            day = self.call(1, "move", step=night["step"], target=night["targets"][0])
            self.assertEqual(day["phase"], "day")
            vote = self.call(1, "openVote", step=day["step"])
            end = self.call(1, "move", step=vote["step"], target=vote["targets"][0])
            self.assertEqual(end["winner"], "city")

    def test_host_frees_a_bot_seat_for_a_friend(self):
        guest = self.call(2, "join", name="Гость")["me"]
        for seats in range(2, 12):
            full = self.call(1, "addBot", seats=seats)
        bot = full["players"][4]["id"]
        def remove(player, target, step=full["step"]):
            return self.call(player, "removeBot", step=step, target=target)

        self.assertFalse(self.call(3)["joinable"])
        with self.assertRaises(Problem) as denied:
            remove(2, bot)
        self.assertEqual(denied.exception.status, 403)
        for target in (guest, full["host"], []):
            with self.assertRaises(Problem):
                remove(1, target)
        remaining = remove(1, bot)["players"]
        self.assertEqual(remaining, [p for p in full["players"] if p["id"] != bot])
        self.assertTrue(self.call(3)["joinable"])
        joined = self.call(3, "join", name="Друг")
        with self.assertRaises(Problem):
            remove(1, bot)
        self.assertEqual(self.call(1)["players"], joined["players"])
        night = self.call(1, "start")
        with self.assertRaises(Problem):
            remove(1, remaining[-1]["id"], night["step"])

    def test_rematch_restores_the_same_table_before_a_fresh_deal(self):
        guest = self.call(2, "join", name="Гость")["me"]
        for seats in (2, 3):
            self.call(1, "addBot", seats=seats)
        first = self.call(1)
        host = first["host"]
        victim = first["players"][-1]["id"]
        self.call(1, "chat", step=first["step"], text="Первая партия", messageId="first")
        with self.assertRaises(Problem):
            self.call(1, "rematch", step=first["step"])

        roles = ["mafia", "detective", "doctor", "citizen"]
        with patch("game.secrets.SystemRandom.shuffle", side_effect=lambda deck: deck.sort(key=roles.index)), \
                patch("game.secrets.choice", side_effect=lambda ids: ids[0]):
            night = self.call(1, "start", step=first["step"])
            self.call(1, "move", step=night["step"], target=victim)
            day = self.call(2, "move", step=night["step"], target=host)
            self.assertTrue(day["checks"])
            vote = self.call(1, "openVote", step=day["step"])
            self.call(1, "move", step=vote["step"], target=guest)
            end = self.call(2, "move", step=vote["step"], target=host)
        self.assertEqual(end["phase"], "finished")
        self.assertFalse(next(p for p in end["players"] if p["id"] == host)["alive"])
        with self.assertRaises(Problem) as denied:
            self.call(2, "rematch", step=end["step"])
        self.assertEqual(denied.exception.status, 403)
        lobby = self.call(1, "rematch", step=end["step"])
        self.assertEqual(lobby["players"], first["players"])
        self.assertEqual((lobby["host"], self.call(2)["me"]), (host, guest))
        for field in ("phase", "role", "checks", "history", "chat", "winner", "round", "deadline", "move", "targets"):
            self.assertEqual(self.call(2)[field], first[field], field)
        self.assertGreater(lobby["step"], end["step"])
        self.assertTrue(self.call(3)["joinable"])
        with self.assertRaises(Problem):
            self.call(1, "rematch", step=end["step"])
        with self.assertRaises(Problem):
            self.call(1, "start", step=first["step"])
        with patch("game.secrets.SystemRandom.shuffle", side_effect=lambda deck: deck.reverse()):
            second = self.call(1, "start", step=lobby["step"])
        self.assertEqual((second["phase"], second["round"], second["role"]), ("night", 1, "citizen"))
        self.assertEqual(len(second["history"]), 1)
        self.assertGreater(second["game"], night["game"])

    def test_bots_finish_night_without_a_human_move(self):
        for size in range(1, 5):
            self.call(1, "addBot", seats=size)
        with patch("game.secrets.SystemRandom.shuffle", side_effect=lambda deck: deck.reverse()):
            night = self.call(1, "start")
        self.assertEqual(night["role"], "citizen")
        self.now += 3
        self.assertEqual(self.call(1)["phase"], "day")

    def test_bots_never_become_hosts(self):
        self.call(1, "addBot", seats=1)
        self.call(2, "join", name="Гость")
        with self.assertRaises(Problem):
            self.call(2, "addBot", seats=3)
        self.call(1, "leave")
        self.assertEqual(self.call(2)["me"], self.call(2)["host"])
        for size in range(2, 12):
            self.call(2, "addBot", seats=size)
        with self.assertRaises(Problem):
            self.call(2, "addBot", seats=12)
        self.call(2, "leave")
        with self.assertRaises(Problem):
            self.call(2)

    def deal(self, n=5):
        for i in range(2, n + 1):
            self.call(i, "join", name=f"Игрок {i}")
        self.call(1, "start")
        players = {i: self.call(i) for i in range(1, n + 1)}
        self.ids = {i: p["me"] for i, p in players.items()}
        return {role: [i for i, p in players.items() if p["role"] == role]
                for role in ("mafia", "citizen", "doctor", "detective")}

    def move(self, actor, target):
        return self.call(actor, "move", step=self.call(actor)["step"], target=self.ids[target])

    def test_full_game_and_private_information(self):
        roles = self.deal()
        mafia, doctor, detective = [roles[r][0] for r in ("mafia", "doctor", "detective")]
        citizen = roles["citizen"][0]
        self.assertTrue(all("role" not in p for p in self.call(doctor)["players"]))
        with self.assertRaises(Problem):
            self.move(citizen, mafia)
        self.move(mafia, citizen)
        self.move(mafia, citizen)  # Повтор при потере ответа.
        with self.assertRaises(Problem):
            self.move(mafia, doctor)
        self.assertIsNone(self.call(doctor)["move"])
        self.move(detective, mafia)
        self.move(doctor, citizen)
        day = self.call(detective)
        self.assertEqual(day["phase"], "day")
        self.assertEqual(day["checks"], [{"round": 1, "name": f"Игрок {mafia}", "mafia": True}])
        self.assertEqual(self.call(citizen)["checks"], [])
        self.assertTrue(all(p["alive"] for p in day["players"]))
        chat = dict(step=day["step"], text="Есть подозрение", messageId="test-msg")
        self.call(citizen, "chat", **chat)
        self.call(citizen, "chat", **chat)
        self.assertEqual(len(self.call(doctor)["chat"]), 1)
        self.call(1, "openVote", step=day["step"])
        for i in self.ids:
            self.move(i, citizen if i == mafia else mafia)
        final = self.call(doctor)
        self.assertEqual((final["phase"], final["winner"]), ("finished", "city"))
        self.assertTrue(all(p["role"] for p in final["players"]))

    def test_timers_tie_elimination_and_mafia_win(self):
        r = self.deal(7)
        first, second = r["mafia"]
        self.assertEqual(len([p for p in self.call(first)["players"] if p.get("role") == "mafia"]), 2)
        a, b, c = r["citizen"]
        self.move(first, a)
        self.move(second, b)
        self.now += 76
        self.assertTrue(all(p["alive"] for p in self.call(first)["players"]))
        self.now += 121
        self.assertEqual(self.call(a)["phase"], "vote")
        self.move(first, a)
        self.move(second, b)
        self.now += 61
        self.assertEqual(self.call(a)["round"], 2)
        self.move(first, a)
        self.now += 76
        self.assertFalse(next(p["alive"] for p in self.call(a)["players"] if p["id"] == self.ids[a]))
        with self.assertRaises(Problem):
            self.call(a, "chat", text="Подсказка", messageId="dead", step=self.call(a)["step"])
        self.now += 121
        self.move(first, b)
        self.now += 61
        self.assertEqual(self.call(c)["phase"], "night")
        self.move(second, c)
        self.now += 76
        self.assertEqual(self.call(first)["winner"], "mafia")

    def test_lobby_waits_for_organizer_after_guests_join(self):
        for i in range(2, 5):
            with self.assertRaises(Problem) as too_few:
                self.call(1, "start")
            self.assertEqual(too_few.exception.status, 409)
            self.assertTrue(self.call(i)["joinable"])
            joined = self.call(i, "join", name=f"Гость {i}")
            self.assertEqual(joined["phase"], "lobby")
            self.assertIsNone(joined["role"])
            self.assertEqual(self.call(i, "join", name=f"Гость {i}")["me"], joined["me"])
        self.assertEqual(len(self.call(1)["players"]), 4)
        with self.assertRaises(Problem):
            self.call(2, "start")
        self.assertEqual(self.call(1, "start")["phase"], "night")
        self.assertCountEqual([self.call(i)["role"] for i in range(1, 5)],
                              ["mafia", "doctor", "detective", "citizen"])
        self.assertFalse(self.call(5)["joinable"])

    def test_membership_and_host_transfer(self):
        with self.assertRaises(Problem):
            self.call(1, "start")
        self.call(2, "join", name="Саша")
        with self.assertRaises(Problem):
            self.call(3, "join", name="саша")
        self.call(1, "leave")
        self.assertEqual(self.call(2)["host"], self.call(2)["me"])
        with self.assertRaises(Problem):
            self.call(1, "start")
        self.call(2, "leave")
        with self.assertRaises(Problem) as error:
            self.call(3)
        self.assertEqual(error.exception.status, 404)

    def test_full_table_and_late_arrival(self):
        for i in range(2, 13):
            self.call(i, "join", name=f"Гость {i}")
        self.assertFalse(self.call(13)["joinable"])
        with self.assertRaises(Problem):
            self.call(13, "join", name="Ещё один")
        with self.assertRaises(Problem):
            self.call(2, "start")
        self.call(1, "start")
        self.assertEqual(sum(self.call(i)["role"] == "mafia" for i in range(1, 13)), 3)
        self.assertTrue(self.call(13)["playing"])
        self.assertNotIn("players", self.call(13))

    def test_expiry_stale_action_and_invalid_http_request(self):
        self.deal()
        step = self.call(1)["step"]
        self.now += 76
        with self.assertRaises(Problem):
            self.call(1, "move", step=step, target=self.ids[2])
        self.assertEqual(self.call(1)["phase"], "day")
        self.now += 86400
        with self.assertRaises(Problem):
            self.call(1)
        status = []
        body = self.api({"REQUEST_METHOD":"POST", "CONTENT_TYPE":"application/json",
                         "CONTENT_LENGTH":"2", "wsgi.input":io.BytesIO(b"[]")},
                        lambda line, headers: status.append(line))
        self.assertTrue(status[0].startswith("400"))
        self.assertIn("error", json.loads(body[0]))


if __name__ == "__main__":
    unittest.main()
