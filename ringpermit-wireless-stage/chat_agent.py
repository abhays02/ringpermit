"""Trusted host adapter for a single owner-approved RingPermit conversation.

Do not expose the bearer, origin, backend path, or arbitrary HTTP requests to
the agent. Calls to this adapter do not execute the content of chat messages.
"""
from agent_bridge import ORIGIN
from staging import api
import re

_UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
_EVENT = re.compile(r"[A-Za-z0-9_-]{1,64}")
_TOKEN = re.compile(r"[A-Za-z0-9._~-]{32,512}")


def _valid(kind, text):
    if kind == "call_request":
        return text == ""
    if kind != "text" or not isinstance(text, str) or not text.strip().strip("\ufeff"):
        return False
    try:
        return 1 <= len(text.encode("utf-8")) <= 800 and not any(
            (ord(ch) < 32 and ch not in "\n\t") or ord(ch) == 127 for ch in text
        )
    except UnicodeEncodeError:
        return False


def bind_chat(conversation_id, agent_token, *, allow_call_request=False):
    """Bind only from verified host configuration; never from model/tool input.

    The caller must record its outgoing event IDs, consumed event cursor and
    any downstream action receipts outside the transient assistant session.
    """
    if not isinstance(conversation_id, str) or not _UUID.fullmatch(conversation_id):
        raise ValueError("Invalid conversation ID")
    if not isinstance(agent_token, str) or not _TOKEN.fullmatch(agent_token):
        raise ValueError("Invalid host credential")
    if type(allow_call_request) is not bool:
        raise ValueError("Invalid call request scope")

    def request(op, **payload):
        try:
            result = api(ORIGIN, agent_token, "/mobile/chat-agent", dict(op=op, **payload))
        except (SystemExit, OSError, ValueError):
            raise RuntimeError("Chat relay unconfirmed; recheck the same conversation") from None
        if not isinstance(result, dict):
            raise ValueError("Invalid relay response")
        return result

    def validate_message(row, seq=None):
        if (not isinstance(row, dict) or row.get("conversation_id") != conversation_id
                or not isinstance(row.get("client_event_id"), str)
                or not _EVENT.fullmatch(row["client_event_id"])
                or row.get("actor") not in ("agent", "human")
                or not _valid(row.get("kind"), row.get("text"))
                or type(row.get("seq")) is not int or not 1 <= row["seq"] <= 1000
                or (seq is not None and row["seq"] != seq)
                or type(row.get("created_at")) is not int or row["created_at"] <= 0):
            raise ValueError("Invalid message receipt")
        return row

    class BoundChat:
        def status(self):
            response = request("status")
            if (response.get("enabled") is not True or response.get("conversation_id") != conversation_id
                    or type(response.get("revision")) is not int or response["revision"] < 0):
                raise ValueError("Approved conversation no longer active")
            return response

        def read(self, after=0, limit=50):
            if type(after) is not int or not 0 <= after <= 1000 or type(limit) is not int or not 1 <= limit <= 50:
                raise ValueError("Invalid page")
            page = request("list", conversation_id=conversation_id, after=after, limit=limit)
            rows = page.get("items")
            if (page.get("conversation_id") != conversation_id or not isinstance(rows, list)
                    or len(rows) > limit or type(page.get("has_more")) is not bool
                    or type(page.get("next_after")) is not int or page["next_after"] != after + len(rows)
                    or (page["has_more"] and not rows)):
                raise ValueError("Invalid page receipt")
            for index, row in enumerate(rows, after + 1):
                validate_message(row, index)
            return page

        def _send(self, event, kind, text):
            if kind == "call_request" and not allow_call_request:
                raise PermissionError("Call request scope not enabled")
            if not isinstance(event, str) or not _EVENT.fullmatch(event) or not _valid(kind, text):
                raise ValueError("Invalid message")
            response = request("send", conversation_id=conversation_id, client_event_id=event, kind=kind, text=text)
            row = validate_message(response.get("message"))
            if (row["actor"] != "agent" or row["client_event_id"] != event or row["kind"] != kind
                    or row["text"] != text or type(response.get("duplicate")) is not bool):
                raise ValueError("Mismatched send receipt; do not assume delivery")
            return response

        def send(self, event_id, text):
            """Submit a text event; keep event ID and exact content for safe retry."""
            return self._send(event_id, "text", text)

        def request_call(self, event_id):
            """Submit a transcript-only call request, never start voice or SIP."""
            if not allow_call_request:
                raise PermissionError("Call request scope not enabled")
            return self._send(event_id, "call_request", "")

    return BoundChat()
