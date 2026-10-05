---
name: dorigumi-cloud
description: Set up Dorigumi in Codex cloud, transfer local skills and agent guidance, check development parity, and prepare releases for the existing Ubuntu server.
---

# Dorigumi cloud handoff

Read `docs/cloud-handoff.md` from the repository root. Read the applicable
`AGENTS.md` files and imported context before implementation.

1. Check current cloud readiness using the connected cloud environment tool.
   Inspect variable names, file bindings, and networking without printing
   credential values. A saved configuration is not proof of runtime readiness.
2. Run `python3 scripts/cloud-transfer.py check --project .` and review its
   report. The actual local export is already imported in this checkout; see
   `.migration/SKILLS.md` and `.migration/VALIDATION.cloud.md`. The transfer
   script's import subcommand expects its own exporter format, not the separate
   Windows migration format. Keep secrets separate and use secure bindings.
3. For Supabase work, use the connected Supabase skill and tools. The existing
   project is `lieattnufnvlzgpergiu`. Distinguish plugin OAuth, CLI personal
   access tokens, public application keys, and server service-role keys.
4. Install locked dependencies using `.migration/bootstrap.mjs`. Use
   `.migration/build.mjs` to load public configuration and call the isolated
   build; it writes to `.cache/cloud-release/` and copies `playwright-core`.
   For Agent Reach, run `.migration/bootstrap-tools.mjs` and source
   `.migration/tool-env.sh`. Keep proxy and CA settings enabled.
5. Verify the relevant tests, typecheck, frontend/server build, actual data
   requests, authenticated flows when configured, and the required browser
   sandbox. Record unsupported local dependencies as unresolved.
6. For a requested release, use `scripts/upload-release.sh` to stage the
   archive and verify its checksum. Review the retained release and rollback
   commands in the handoff guide before switching `current`.

The documented production endpoint is `ubuntu@43.160.200.196`, application root
`/home/ubuntu/dorigumi`, service `dorigumi`. Its live state must be checked after
an authorized SSH path is configured. Current cloud raw TCP supports granted
private/VPN destinations; adding this public IP to an HTTP allowlist cannot
enable SSH. Use a configured private VPN endpoint or a deployment runner that
can reach the server. Never bypass the proxy or disable SSH host verification.
