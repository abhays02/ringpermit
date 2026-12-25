# Railway template recipe (not published)

This records the template to create in a Railway workspace **after the public
repository and the alpha have been verified**. It is not an importable Railway
template ID and doesn't create or charge anything.

| Field | Value |
|---|---|
| Template name | RingPermit |
| Service | RingPermit |
| Source | Public repository containing this Dockerfile, root directory `/` |
| Build/deploy | Dockerfile builder; preserve the Docker entrypoint |
| Replicas | Exactly 1, no multi-region or horizontal scaling |
| Healthcheck | `/readyz` |
| Public networking | Railway-provided HTTPS domain (no custom domain required) |
| Data volume | Mount a single persistent volume at `/data` |
| `RINGPERMIT_DATA_DIR` | `/data` |
| `RINGPERMIT_OWNER_TOKEN` | `${{secret(64, "abcdef0123456789")}}` |
| `RINGPERMIT_AGENT_TOKEN` | Separate function invocation: `${{secret(64, "abcdef0123456789")}}` |
| `RAILWAY_RUN_UID` | `0` only for the volume initialization entrypoint, which immediately drops to UID/GID 65532; test new volume permissions before publish |
| `PORT` | Railway-injected; don't hardcode in service settings |
| `RINGPERMIT_ADDR` | Unset so the process binds to Railway's `PORT` |
| Sleep | Allow idle sleep for cost control; not a real-time phone SLA |

No FCM credentials, service accounts, registry credentials, real phone numbers,
or owner/agent token values belong in the template. Generate fresh secrets
independently in each deployment. Do not share the owner token with an agent.

## Publication gate

1. In Railway workspace Settings → Templates → New Template, create the
   single-service template from the verified public repo. Railways's template
   composer supports generated variables, a volume mount, public networking,
   and a healthcheck ([official template documentation](https://docs.railway.com/templates/create)).
2. Deploy into **your own explicitly authorized test project**. Verify a
   terminal successful deployment, HTTPS, auth isolation, and persistence
   across restart and redeployment. Verify actual runtime user 65532. See
   [volume ownership limitations](https://docs.railway.com/volumes/reference).
3. Read the current [free plan limits](https://docs.railway.com/pricing/free-plan)
   and make clear that free-plan resources may sleep, stop, or exhaust credits.
4. If all checks pass, use Publish and copy the **real** returned template URL
   into the README. Until then a Deploy to Railway badge or template URL must
   not imply a published template or confirmed deployment.

One-click deployment is a future distribution channel, not an authorization
to create infrastructure or incur charges.

## Optional configuration as code

Use the project-level [Infrastructure as Code API](https://docs.railway.com/infrastructure-as-code)
rather than legacy `railway.toml`, which new services cannot use and which
Railway stops reading after 2026-12-31.

`deploy/railway.ts` is a starter for the Railway TypeScript authoring SDK (not
part of RingPermit's runtime). This has not been applied or typechecked against
a live Railway project. If using it, install the official Railway authoring SDK
in a separate infrastructure tooling directory that can resolve this file,
set `RINGPERMIT_REPOSITORY` to the exact public repo, link only a new dedicated
project, and review:

    railway config plan --file deploy/railway.ts

A plan must show only the intended isolated service, volume, variables and no
existing resource changes. Do not apply a plan that mutates unrelated resources
or deletes anything. Applying the plan can incur usage, so check approval and
billing first. Configure the generated Railway HTTPS domain separately in the
dashboard; generated domains are not imported by IaC.
