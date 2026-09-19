# Subject summary toggle release

Deployed on 2026-09-19 with authorization to include the existing workspace changes.

- Current release: `/home/ubuntu/dorigumi/releases/20260919-summary`
- Previous release retained: `/home/ubuntu/dorigumi/releases/20260919-viewport`
- Frontend asset version: `20260919-summary`
- Full package: `.cache/releases/dorigumi-summary-20260919.tgz`
- Uploaded delta: `.cache/releases/dorigumi-summary-delta-20260919.tgz`
- Delta SHA-256: `251a4972e5455a10171682b8271e3fa912b83ba2588007d07b61e35d33b6ab23`

The server bundle, package.json, and three static images matched the previous release by SHA-256. To avoid a slow full upload, deployment copied the previous release into a new directory, then extracted the new frontend HTML and assets. No database migration was executed during this deployment.

Validation: 33 test files / 208 tests passed; TypeScript and both production builds passed. The homepage and new JS/CSS assets returned HTTP 200 with correct MIME types. Recommendation and subject-detail APIs returned HTTP 200. The video-source endpoint without its required query returned HTTP 400. Both dorigumi and nginx were active, and nginx configuration validation passed.

Public browser verification confirmed a rendered detail page, a four-line desktop summary, and working expand/collapse controls. Mobile layout and keyboard interaction were verified locally before deployment. Authenticated playback and playback-progress writes were not re-tested on production.

The previous release can be restored by updating the current symlink and restarting dorigumi. Deployment used an automatic rollback trap for failures during version switching and health checks; no rollback was needed.
