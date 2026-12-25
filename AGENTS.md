# RingPermit agents

RingPermit has three engineering specialties and one Human Layer. Use the same roles across coding sessions, including Codex. The versioned profiles in `.github/agents/` also support the GitHub Copilot custom agent selector when the account and repository have access.

- Pulse: backend, protocols, safe decision lifecycle.
- Canvas: frontend, motion, accessibility.
- Harbor: infrastructure, CI, release verification.
- Human Layer: question design, human copy, documentation and Android approval UX.

Supported local Codex clients can discover these same names via `.codex/agents/`: `pulse`, `canvas`, `harbor`, and `human_layer`. The TOML registration files point to the canonical role profiles. They inherit the parent session's model and permissions. In clients without native registration, read the matching profile directly. No jobs run simply because the files exist.

Read the matching profile before starting. A task has one owner; coordinate shared files and independent branches rather than overwriting other work. Start from the current branch head. Use a separate branch or worktree for independent tasks and review diffs before merging. Record evidence, exact tests and remaining limitations in the pull request.

Keep changes scoped. No plaintext credentials, production data, account settings changes, paid services, real phone calls, DNS changes or live deployments unless the maintainer explicitly authorizes that specific action. Never publish sensitive material, bypass approvals, force push, fabricate authorship, or claim an untested feature works. Local tests should use synthetic data and disposable credentials.

The profiles are reusable instructions, not independent GitHub accounts or permanently running processes. They do not schedule AI jobs or start paid usage. The maintainer decides when to run them.
