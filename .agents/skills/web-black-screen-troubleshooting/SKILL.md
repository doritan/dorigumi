---
name: web-black-screen-troubleshooting
description: Use when a deployed web app shows a black/blank screen, empty React/Vite shell, missing UI after deployment, asset 404s, Cloudflare-origin display issues, or a video player stays black on anime.dorigumi.com or similar sites.
---

# Web Black Screen Troubleshooting

## Overview

Use evidence first. A black screen can be a frontend runtime crash, stale or missing assets, a down backend, Cloudflare/origin routing, or only a video-source playback failure.

## First Classify The Symptom

1. **Whole page is black or blank**: header/content does not render, app shell is missing, or browser console has JS errors.
2. **Page renders but video area is black**: navigation and title render, but playback stays black.
3. **HTTP error masquerading as black screen**: Cloudflare, nginx, or app returns 4xx/5xx, redirect loop, 521/525/526, or an empty response.

Do not change DNS, SSL, nginx, or production services before collecting at least one browser or HTTP signal.

## Quick Evidence Checks

Run these before proposing a fix:

```bash
curl -I https://anime.dorigumi.com/
curl -L https://anime.dorigumi.com/ | head -n 20
```

Check the built asset names referenced in HTML, then verify those assets return 200:

```bash
curl -I https://anime.dorigumi.com/assets/<asset-name>.js
curl -I https://anime.dorigumi.com/assets/<asset-name>.css
```

If browser access is available, inspect console and network errors. Prioritize:

- JavaScript syntax/runtime errors
- Failed module loads or 404 assets
- MIME type errors for JS/CSS
- API 500/502 responses during app startup
- Mixed content or CORS errors

## Whole-Page Black Screen Path

1. Verify `index.html` is fresh and references the latest deploy asset version.
2. Verify every referenced `/assets/*.js` and `/assets/*.css` returns 200 with the expected content type.
3. If assets are stale or mismatched, rebuild with a new `VITE_ASSET_VERSION`, deploy both `dist` and `dist-server`, restart `dorigumi`, and reload nginx.
4. If assets load but JS crashes, reproduce from the console stack trace and fix the frontend/runtime bug.
5. If HTTP status is not 200, check server health before frontend changes.

Server checks for this project:

```bash
ssh -F .cloud-handoff/ssh/config dorigumi-deploy "systemctl is-active dorigumi; systemctl is-active nginx; sudo nginx -t"
ssh -F .cloud-handoff/ssh/config dorigumi-deploy "journalctl -u dorigumi -n 80 --no-pager"
ssh -F .cloud-handoff/ssh/config dorigumi-deploy "curl -s -o /dev/null -w 'app:%{http_code}\n' http://127.0.0.1:3000/; curl -s -o /dev/null -w 'nginx:%{http_code}\n' http://127.0.0.1/"
```

## Cloudflare And Origin Path

Use this path when the public domain fails but localhost/server checks pass.

Check:

- `anime.dorigumi.com` has an A record to `43.160.200.196`.
- Cloudflare proxy status matches the intended setup.
- SSL mode matches origin capabilities. For an HTTP-only nginx origin, Flexible can work; for HTTPS origin with a valid certificate, use Full or Full Strict. Do not switch modes blindly.
- Public URL does not redirect loop.

After changing DNS/SSL/cache, verify again from the public domain and include exact HTTP statuses.

## Video-Only Black Screen Path

Use this path when the page shell renders but the player is black.

1. Confirm the selected source and episode URL.
2. Call the resolve API and inspect only shape, not full private URLs unless needed:

```bash
curl -L "https://anime.dorigumi.com/api/video-sources/resolve?sourceId=<source>&episodeUrl=<encoded-url>"
```

3. If resolve fails, the source rule or target site changed.
4. If resolve returns a video URL but playback is black, check browser media errors, CORS, MIME type, and whether the stream URL works outside the app.
5. Try another source before changing global playback code. Source-specific failures should not be treated as whole-site black screens.

## Deployment Verification

Before claiming fixed:

1. Run relevant tests and typecheck.
2. Build production assets.
3. Deploy automatically for normal verified code fixes.
4. Verify the public page loads, asset version changed if assets changed, and the affected API/player path works.
5. Report exact commands and observed statuses.

## Common Mistakes

| Mistake | Better action |
| --- | --- |
| Assuming black screen means server is down | Check public HTTP, assets, console, and server health separately. |
| Fixing Cloudflare before checking asset 404s | Verify HTML and JS/CSS responses first. |
| Deploying only frontend or only server bundle | Deploy `dist`, `dist-server`, and `package.json` together for this project. |
| Treating player black screen as app black screen | Separate video source/stream issues from app shell failures. |
| Claiming fixed after local build only | Verify `https://anime.dorigumi.com/` and affected APIs from the public domain. |
