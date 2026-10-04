# AGENTS.md

## Deployment

- Production domain: `anime.dorigumi.com`
- Production server: `ubuntu@43.160.200.196`
- Preferred SSH alias on this machine: `dorigumi-deploy`
- Login commands:
  - `ssh dorigumi-deploy`
  - `ssh ubuntu@43.160.200.196`
- Authentication uses local SSH key authentication. Do not store, print, copy, or commit SSH private keys, passphrases, API keys, tokens, cookies, or other secrets.
- Local deploy key path on this machine: `~/.ssh/dorigumi_deploy_nopass_ed25519`
- Server app base directory: `/home/ubuntu/dorigumi`
- Current release symlink: `/home/ubuntu/dorigumi/current`
- Runtime service: `dorigumi`
- Reverse proxy service: `nginx`

## Deployment Preference

After verified code changes for this project, deploy automatically unless the change is high-risk, destructive, or requires production secret/config decisions.

Recommended deployment flow:

1. Run tests, typecheck, and production build.
2. Package `dist`, `dist-server`, and `package.json`.
3. Upload the package with `scp ... dorigumi-deploy:/tmp/`.
4. On the server, create a new release under `/home/ubuntu/dorigumi/releases/`, update `current`, restart `dorigumi`, validate and reload `nginx`.
5. Verify the public domain and relevant API endpoints.

## Video Source Rule Addition

- Local skill: `adding-video-source-rules`
- Skill path on this machine: `C:\Users\Xinran Wang\.codex\skills\adding-video-source-rules\SKILL.md`
- When the user says `添加规则`, `添加网站`, `添加视频源`, `新增播放源`, `解析规则`, `Kazumi 规则`, or asks to add a playback/source website URL, use this skill before changing code.
- Use the skill to add a complete video playback source rule: public site inspection, parser tests, implementation in `functions/_lib/videoSources.ts`, source id/type updates, Node/API test updates, build, deploy, and public endpoint verification.
- Keep `age` first in source order unless the user explicitly changes that preference.
- Do not bypass CAPTCHA, anti-bot controls, login walls, cookies, private APIs, or other access controls. If a source blocks automated access, report that and propose a safe alternative.
- If the skill is not auto-discovered in the current session, read the `SKILL.md` file at the path above before implementing source-rule changes.

## Web Black Screen Troubleshooting

- Local skill: `web-black-screen-troubleshooting`
- Skill path on this machine: `C:\Users\Xinran Wang\.codex\skills\web-black-screen-troubleshooting\SKILL.md`
- When the user reports `anime.dorigumi.com` or the deployed app is black, blank, empty after deploy, or the video player is black, first decide whether this skill matches the symptom.
- Use the skill when the issue may involve frontend asset mismatch, React/Vite runtime failure, nginx/systemd health, Cloudflare origin routing, or source-specific video playback failure.
- If the skill is not auto-discovered in the current session, read the `SKILL.md` file at the path above before diagnosing the black screen.
- Do not use the skill for unrelated feature work or non-web UI issues.

### High-Priority Whole-Page Black Screen Cause

If the whole app is black or blank but the public `index.html`, JS, and CSS assets all return `200`, prioritize checking whether the Vite frontend build was produced without required `VITE_` environment variables.

Known failure mode for this project:

- `AuthProvider` creates the browser Supabase client during React startup.
- If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` was missing at build time, the production bundle can throw a Supabase environment configuration error before the app shell renders.
- The visible symptom can be an empty `#root` on a black background even though nginx, systemd, `index.html`, and static assets are healthy.

Recommended checks:

1. Fetch the deployed HTML and verify the referenced `/assets/index-*.js` and `/assets/index-*.css` are the current release and return `200` with correct MIME types.
2. Inspect the current built JS bundle locally or on the server. If the Supabase env object is empty or lacks `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, treat this as the likely root cause.
3. Check browser console errors when possible; a startup error mentioning Supabase env configuration confirms this path.
4. Check only whether production env variables exist; do not print, copy, or commit secret values. Frontend builds must use a Supabase publishable/anon key, never `SUPABASE_SERVICE_ROLE_KEY`.

Fix path:

1. Rebuild with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and a fresh `VITE_ASSET_VERSION` in the build environment.
2. Verify the new bundle contains the Supabase URL and a publishable/anon key marker, and does not contain `SUPABASE_SERVICE_ROLE_KEY`.
3. Run tests, typecheck, and production build.
4. Deploy `dist`, `dist-server`, and `package.json` together.
5. Verify `https://anime.dorigumi.com/` loads, the new assets return `200`, and a browser/headless screenshot shows rendered app content rather than an empty root.

Server-side Supabase variables such as `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are separate from the frontend `VITE_` build variables. Missing server-side variables can break specific APIs, but they are not sufficient to explain an empty React root unless the frontend build variables are also missing.
