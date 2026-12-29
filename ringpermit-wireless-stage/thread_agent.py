"""Private caller-side adapter. The host must persist turn IDs and deduplicate callbacks."""
from agent_bridge import ORIGIN
from staging import api


def open_turn(agent_token, task, turn_id, question, deliver_once):
    """Call only after authorizing this task. Reuse the same UUID across restarts."""
    key = {"task": task, "id": turn_id}

    def request(op, **extra):
        try:
            row = api(ORIGIN, agent_token, "/mobile/thread-agent", dict(key, op=op, **extra))
        except (SystemExit, OSError, ValueError):
            raise RuntimeError("Task relay unavailable") from None
        if any(row.get(k) != v for k, v in key.items()) or row.get("question") != question:
            raise ValueError("Task mismatch")
        return row

    request("ask", question=question)
    delivered = False

    def poll(cancel=False):
        nonlocal delivered
        row = request("cancel" if cancel else "get")
        if row["state"] == "answered" and not delivered:
            if row.get("source") not in ("typed", "speech") or not isinstance(row.get("text"), str):
                raise ValueError("Invalid final answer")
            # Sink must atomically commit by (task, turn_id), including upon retries.
            deliver_once(task, turn_id, row["text"], row["source"])
            delivered = True
        return row["state"]

    return poll
