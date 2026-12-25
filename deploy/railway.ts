// Optional infrastructure-authoring convenience, not part of the Go runtime.
// Review a plan for a NEW, DEDICATED Railway project before applying anything.
import { defineRailway, github, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const repository = process.env.RINGPERMIT_REPOSITORY;
  if (!repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("Set RINGPERMIT_REPOSITORY to your verified owner/repo");
  }
  const data = volume("ringpermit-data", { sizeMB: 400 });
  const app = service("RingPermit", {
    source: github(repository, { branch: "main" }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/readyz",
    healthcheckTimeout: 90,
    replicas: 1,
    volumeMounts: { "/data": data },
    env: {
      RINGPERMIT_DATA_DIR: "/data",
      // Separate generations are intentionally readable by authorized project
      // admins, who must provision them to their clients out of band.
      RINGPERMIT_OWNER_TOKEN: {
        generator: '${{secret(64, "abcdef0123456789")}}',
      },
      RINGPERMIT_AGENT_TOKEN: {
        generator: '${{secret(64, "abcdef0123456789")}}',
      },
      // The Docker entrypoint initializes only /data and drops to UID 65532.
      RAILWAY_RUN_UID: "0",
    },
  });
  // Generated Railway HTTPS domain is configured manually in the dashboard.
  return project("ringpermit", {
    variables: { ignore: ["PORT"] },
    resources: [app, data],
  });
});
