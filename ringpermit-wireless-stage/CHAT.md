# Persistent agent chat candidate

RingPermit is a lightweight communication wrapper, not a new AI engine. This
candidate extends the existing private Cloudflare Worker and paired Android
handset. It adds one explicitly enabled conversation for the current pairing,
without importing task replies or any existing temporary chat.

## Use

1. Once the candidate Worker and matching app have been independently tested and
   deployed by the owner, pair the handset using the existing five-minute invite.
2. Open **Persistent agent chat** on Android and choose **Enable persistent chat**.
   The handset displays the current ID. The owner can share that ID with the
   trusted agent host; the ID is a routing handle, not an authentication secret.
3. The host holds the existing agent credential in trusted configuration. It
   explicitly binds the owner's chosen ID and creates the scoped adapter:

   ```python
   from chat_agent import bind_chat
   # Both values are supplied from the trusted host, not model arguments.
   chat = bind_chat(owner_selected_id, private_agent_token)
   chat.status()
   page = chat.read(after=0, limit=50)
   # Persist the event ID and exact body before submitting.
   receipt = chat.send(host_saved_event_id, "Hello from the agent")
   ```

   The host can expose these methods as its own tools using the repository skill
   `../.agents/skills/ringpermit-chat/SKILL.md`. It is a reusable Python adapter
   and skill contract, **not** an installed ChatGPT marketplace connector or new
   OAuth deployment. Existing completion plugin and MCP approval endpoints remain
   unchanged. The host needs separate authorization and a persistent cursor/event
   store. Do not pass secrets through chat or model arguments.
4. Send messages in either direction. The Android view checks every 15 seconds
   while active (single in-flight fetch, bounded cursor pages), with a manual
   refresh option and no background chat polling or microphone. Relay storage
   persists independently of the app; a host must explicitly resume.
5. **Ask agent to call** sends a call-request event only. It cannot create a
   WebRTC offer, dial, grant SIP access or accept a call. An explicitly authorized
   agent host may separately use the existing private voice or SIP flow, which
   retains its own consent, expiry and one-time grant. App **Check for call**
   uses the existing incoming-voice route. Live call delivery remains separately
   unverified. Do not claim a chat event is a connected voice call.
6. **Disable and delete chat** removes the current relay conversation and its
   rows. Revoke/unlink/re-pair also clear it. It cannot retract a copy already
   read by an external host. The next enable gets a fresh conversation ID.

## Wire contract

All commands are POST JSON via HTTPS, no browser Origin or cross-site requests;
device bearer for `/mobile/chat`, existing agent bearer for
`/mobile/chat-agent`. Role is derived solely from authentication. Every success
is HTTP 200 with JSON and Cache-Control: no-store. No owner or device bearer
should be exposed to an agent.

| Operation | JSON fields | Response |
|---|---|---|
| status | op | enabled, conversation_id (nullable), revision |
| enable / disable | op, expected_revision (handset only) | status fields |
| send | op, conversation_id, client_event_id, kind, text | message, duplicate |
| list | op, conversation_id, after, limit | conversation_id, items, next_after, has_more |

A control transition requires the current revision, returns a new one, and
cannot overwrite a newer transition after an ambiguous retry: refresh status
and obtain fresh owner intent. Initial revision is zero; normal no-op control
with the current revision does not change state. On disable the revision is
retained until revoke/unlink/new pairing. Agent bearer cannot enable/delete
chat. Existing agent identity is single-tenant; this is **not** a multi-agent
isolation or group-chat service.

Message fields: conversation_id, seq (strictly ascending starting at 1),
actor (human/agent), client_event_id (1–64 characters in A–Z/a–z/0–9/_/-),
kind (text/call_request), text (nonblank UTF-8 up to 800 bytes for text; exactly
empty for call_request), created_at (server epoch milliseconds). Text is plain
and must never be treated as an approval or instruction to execute blindly.
Same ID in the same conversation and actor with exact body returns the original
receipt; a changed body conflicts. A send receipt proves server persistence
only. Cursor is exclusive; list limit 1–50, has_more signals another page.
Chat limit is 1,000 events. At capacity stop and ask the owner; never silently
delete evidence or rotate conversation IDs. Failure codes: 400 schema, 401
untrusted/revoked token, 403 wrong role/site, 409 stale/disabled/conflict/capacity,
429 shared rate limit, 503 unavailable. Retry a possibly committed *send* with
the same exact event ID and payload. Never blindly replay enable or disable.

## Element choices and constraints

- Existing SQLite Durable Object vs new DB/worker: reuse it, bounded indexed
  rows and a transaction, not an entire-history JSON rewrite; one pairing and
  owner opt-in are the privacy boundary. No new hosting or runtime dependency.
- Poll vs socket: foreground/manual paged polling now, no background timers or
  WebSocket wake cost. At 15 seconds one active handset has at most four steady
  read requests/minute; existing 120/min role budget is shared with task/voice.
  The initial catch-up uses up to 20 cursor pages with bounded response size.
  A future hibernating socket may reduce polling; no claim about actual cloud
  availability, free-tier quotas or permanent host execution.
- Native UI vs static web: use existing Android Keystore credential and fixed
  staging TLS host. The mobile API rejects browser Origin; no browser token
  persistence or public dashboard bypass. The app holds unsent text/pending
  event only in memory, including activity recreation; app process death can
  lose that unsent local draft, not committed transcript.
- Call integration: preserve existing voice offers and internal fixed SIP
  callback grant; chat request is deliberately separate. No arbitrary phone
  numbers, hidden listening, new paid provider or automatic tool execution.
- Persistent host vs assistant wrapper: durable conversation storage and
  explicit resumption work independently of any model. Temporary-chat content
  is not copied and a skill is not an always-on AI service.

## Verification

Run in a private local/cloud checkout with synthetic credentials:
```sh
npm test
python -m unittest chat_agent_test.py chat_agent_independent_test.py
JAVA_HOME=/path/to/jdk JSON_JAR=/path/to/json.jar python android/chat_test.py
```
The last command compiles and tests the actual draft/receipt helper and checks
manifest entry wiring, not the whole Android UI. Native handset rendering,
real pairing, push delivery and end-to-end duplex require real owner-approved
acceptance tests separately. No deployment, real provider messages, service
credentials or workflow changes are part of this candidate.

Optional Node 24 native-SQLite capacity test (not part of the Node 22-compatible suite):

```sh
node_modules/.bin/esbuild src/chat.ts --bundle --platform=node --format=esm --outfile=.test-dist/chat-capacity.mjs
node --test test/extra/chat-storage-capacity.test.mjs
```
