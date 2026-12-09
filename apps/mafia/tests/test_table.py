import concurrent.futures
import io
import json
import sys
import tempfile
import unittest
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from game import Problem
from service import Mailer, TableService


class TableTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.now = 100000
        self.mail = Mailer("http://localhost/mafia/", outbox=self.path / "mail")
        self.api = TableService(self.path / "db", self.mail, lambda: self.now)
        self.room = "11" * 16
        self.call(1, "create", name="Игрок 1")

    def call(self, number, action="state", **values):
        return self.api.request({"room": self.room, "token": f"{number:064x}",
                                 "action": action, **values}, "test-client")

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

    def test_invitation_reaches_right_table_and_retries_once(self):
        email = "guest@example.test"
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as workers:
            results = list(workers.map(lambda _: self.call(1, "invite", email=email)["mail"], range(4)))
        self.assertIn("preview", results)
        files = list(self.mail.outbox.iterdir())
        self.assertEqual(len(files), 1)
        message = BytesParser(policy=policy.default).parsebytes(files[0].read_bytes())
        self.assertEqual(str(message["To"]), email)
        url = next(line for line in message.get_content().splitlines() if "#room=" in line)
        self.assertEqual(url, "http://localhost/mafia/#room=" + self.room)
        self.assertTrue(self.call(2)["joinable"])
        joined = self.call(2, "join", name="Гость")
        self.assertEqual(joined["me"], self.call(2, "join", name="Дубликат")["me"])
        self.assertEqual(len(self.call(2)["players"]), 2)
        with self.assertRaises(Problem):
            self.call(2, "invite", email="other@example.test")
        with self.assertRaises(Problem):
            self.call(1, "invite", email="x@example.test\nBcc: y@example.test")

    def test_mail_transport_and_ambiguous_result(self):
        self.api.mailer = Mailer("https://table.example.test/mafia/", "sender@example.test")
        with patch("service.subprocess.run") as transport:
            self.assertEqual(self.call(1, "invite", email="a@example.test")["mail"], "accepted")
            message = BytesParser(policy=policy.default).parsebytes(transport.call_args.kwargs["input"])
            self.assertEqual(str(message["From"]), "sender@example.test")
            self.assertIn("https://table.example.test/mafia/#room=" + self.room, message.get_content())
            transport.side_effect = TimeoutError()
            for _ in range(2):
                self.assertEqual(self.call(1, "invite", email="b@example.test")["mail"], "unknown")
            self.assertEqual(transport.call_count, 2)

    def test_membership_and_host_transfer(self):
        with self.assertRaises(Problem):
            self.call(1, "start")
        self.call(2, "join", name="Саша")
        with self.assertRaises(Problem):
            self.call(3, "join", name="саша")
        self.call(1, "leave")
        self.assertEqual(self.call(2)["host"], self.call(2)["me"])
        with self.assertRaises(Problem):
            self.call(1, "invite", email="a@example.test")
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
