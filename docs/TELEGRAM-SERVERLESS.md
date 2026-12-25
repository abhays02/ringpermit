# Telegram Serverless / tgcloud (proposed integration)

Status: design candidate only; developer access, SDK execution, pairing and live calls have not been verified. This evaluates Telegram's hosting platform, not ordinary bot notifications as a substitute for it.

## Architecture

Keep the Go relay as the canonical approval store and public, authenticated MCP/A2A gateway. Telegram's hosted Mini App can offer a no-extra-install human review experience; a thin JavaScript module can forward scoped decisions to the Go relay through outbound HTTPS. tgcloud is a managed V8 runtime with storage and background jobs, not a host for a native Go executable. Its Mini App endpoints require Telegram user authentication and cannot directly expose the public MCP/A2A interfaces.

Pair the Telegram account to a relay identity using a short-lived, single-use enrollment grant; use only the verified server-side Telegram identity, never a user ID supplied by the client. Bind every decision to the exact request ID, action scope, actor and expiry. The relay remains responsible for deduplication, expiry and the final decision; a Telegram-side success message requires confirmation from the relay. No global owner token in the Mini App, no credentials in logs or source. Any local cache is nonauthoritative. A missing reply, timeout or failed background task is never consent.

## Access and isolated verification

1. In the official @BotFather account, check Serverless availability for a dedicated test bot; don't alter an existing production bot or webhook.
2. Once authorized, enroll the test bot and obtain its separate CLI credential via BotFather. Keep credentials out of Git and user-visible logs.
3. Scaffold with the official tgcloud tooling; use synthetic data and mocked transport first. Live CLI handler runs can affect the linked bot's real services even without publishing modules.
4. Verify the runtime, authenticated Mini App endpoints, outbound relay connectivity, identity pairing, expiry, replays and error handling. Test deployment and migrations separately. Background delivery cannot be assumed to retry.
5. Only offer this deployment path after independent verification. Free access, limits, external gateway hosting and native ringing are not established by this design.

Reference: [Telegram Serverless documentation](https://core.telegram.org/bots/serverless/).
