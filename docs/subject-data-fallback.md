# Subject data failure handling

Subject detail requests try the official Bangumi API first. Each upstream request has a six-second timeout. Network failures, timeouts, HTTP 5xx, or invalid responses can use the optional `BANGUMI_FALLBACK_URL` HTTPS endpoint with the same path and query. HTTP 4xx does not trigger provider switching.

The fallback receives no Bangumi authorization token. Only public subject, episode, character, and staff metadata use this loader. Account APIs and other application endpoints are unchanged.

Successful responses are retained in a bounded process-local cache (256 endpoint entries, up to 24 hours). Cached responses are used only when live providers fail. The cache is lost on process restart and does not guarantee availability for subjects that have never been loaded. Every new request tries the official provider again, allowing automatic recovery without an administrative switch.

If episode providers and cache are unavailable, the detail response remains HTTP 200 with `episodesUnavailable: true`, an empty episode list, and the available subject information. The page distinguishes an outage from a legitimately empty episode list and offers a retry. Existing subject and episode identities are preserved; no synthetic IDs or database migrations are introduced.

`dataSource.subject` and `dataSource.episodes` identify `primary`, `fallback`, or `cache`; episodes may additionally be `unavailable`. Cached metadata is labelled in the UI. Detail responses use `Cache-Control: no-store` so retry requests do not reuse degraded HTTP responses.

Deployment configuration: `BANGUMI_FALLBACK_URL=https://api.kazumi.fyi`. This external service is not operated by Dorigumi and has no availability guarantee established by this change. It can be replaced or disabled by changing the server environment variable and restarting the service.

Verification: full Vitest suite (34 files, 220 tests), TypeScript checking, frontend and server builds. Tests cover fallback without credentials, timeout and 5xx handling, no switching on 4xx, stale cache and expiry, primary recovery, invalid responses, partial detail rendering, and retry recovery.

Deployed release: `/home/ubuntu/dorigumi/releases/20260920-subject-fallback`. Previous release retained: `/home/ubuntu/dorigumi/releases/20260919-summary`. The package SHA-256 was verified before switching. No database migration was performed.

Public verification returned HTTP 200 for subjects 253 (26 regular episodes) and 633836 (8 regular episodes). Both reported primary data: the official episode endpoint had recovered by post-deployment verification. The fallback had separately returned HTTP 200 from the production Node runtime before deployment. Browser verification confirmed the rendered subject page, no runtime errors, and successful retry after a simulated unavailable-episodes response. The deployed JS/CSS assets returned HTTP 200 with correct MIME types. Authenticated playback and progress writes were not re-tested.
