import unittest
from unittest.mock import patch
import thread_agent


class Callback(unittest.TestCase):
    @patch("thread_agent.api")
    def test_binding(self, api):
        row = dict(task="task", id="turn", question="Question?", state="pending")
        api.return_value = row
        receipts = []
        poll = thread_agent.open_turn("fixture", "task", "turn", "Question?", lambda *args: receipts.append(args))
        self.assertEqual(poll(), "pending")
        row.update(task="other", state="answered", text="हाँ  अभी", source="speech")
        with self.assertRaises(ValueError):
            poll()
        self.assertFalse(receipts)
        row.update(task="task")
        poll()
        poll()
        self.assertEqual(receipts, [("task", "turn", "हाँ  अभी", "speech")])


if __name__ == "__main__":
    unittest.main()
