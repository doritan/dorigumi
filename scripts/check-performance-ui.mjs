import { chromium } from 'playwright-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const phase = process.argv[2] ?? 'baseline';
if (!/^[a-z0-9][a-z0-9_-]*$/i.test(phase)) throw new Error('Use a simple output phase name');
const supabaseUrl = process.env.VITE_SUPABASE_URL;
if (!supabaseUrl) throw new Error('Set the public VITE_SUPABASE_URL used by the frontend build');
const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const base = process.argv[3] ?? 'http://127.0.0.1:4173';
const mediaChecks = process.argv.includes('--media');
const out = resolve('.cache/performance', phase);
await mkdir(out, { recursive: true });
const userId = '00000000-0000-4000-8000-000000000001';
const cards = Array.from({ length: 6 }, (_, i) => ({ id: 42 + i, title: `测试番剧 ${i + 1}`, originalTitle: `Fixture Anime ${i + 1}`,
  cover: '', heat: 600 - i * 10, score: 8.5 - i / 10, tags: ['科幻', '冒险'], platform: 'TV', date: '2026-09-01', summary: '固定测试简介。' }));
const episodes = [{ id: 1, sort: 1, name: 'Episode 1', nameCn: '第一集', airdate: '2026-09-14' },
  { id: 2, sort: 2, name: 'Episode 2', nameCn: '第二集', airdate: '2026-09-21' }];
const anime = { ...cards[0], totalEpisodes: 2, episodes, characters: [], staff: [], airing: { status: 'airing', weekday: 1 },
  dataSource: { subject: 'primary', episodes: 'primary' } };
const following = cards.slice(0, 3).map((card, i) => ({ id: i + 1, user_id: userId, subject_id: card.id, status: 'watching',
  title: card.title, original_title: card.originalTitle, cover: '', score: card.score, rank: null, heat: card.heat,
  total_episodes: 2, updated_at: '2026-09-20T00:00:00Z', created_at: '2026-09-01T00:00:00Z' }));
const browser = await chromium.launch({ executablePath: process.env.DORIGUMI_TEST_CHROMIUM ?? chromium.executablePath(), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const results = [];
try {
  for (const [size, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    // Normalize animation and pointer state for stationary screenshots only.
    await context.route('**/assets/index*.css', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n*,*::before,*::after{transition:none!important;animation:none!important}` });
    });
    let playbackKind = 'iframe';
    let sourceErrors = false;
    let holdModule = false;
    let releaseModule;
    let moduleRequested;
    let mediaRequests = 0;
    let hlsModuleRequests = 0;
    await context.route('**/assets/hls-*.js', async route => {
      hlsModuleRequests++;
      moduleRequested?.();
      if (holdModule) await new Promise(resolve => { releaseModule = resolve; });
      await route.continue();
    });
    await context.route('**/fixture-media/*', async route => {
      mediaRequests++;
      const name = new URL(route.request().url()).pathname.split('/').at(-1);
      if (!/^(index(?:\d+)?\.(?:m3u8|ts)|video\.mp4)$/.test(name)) throw new Error('Invalid fixture media path');
      const body = await readFile(resolve('.cache/performance/media', name));
      const headers = { 'content-type': name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : name.endsWith('.ts') ? 'video/mp2t' : 'video/mp4', 'accept-ranges': 'bytes' };
      const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers()['range'] ?? '');
      if (range) {
        const start = Number(range[1]);
        const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
        await route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${body.length}` }, body: body.subarray(start, end + 1) });
      } else await route.fulfill({ headers, body });
    });
    await context.addInitScript(({ userId, storageKey }) => {
      const now = Date.parse('2026-09-21T01:00:00Z');
      const RealDate = Date;
      window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } };
      const encoded = btoa(JSON.stringify({ sub: userId, exp: 2100000000, role: 'authenticated' }));
      localStorage.setItem(storageKey, JSON.stringify({ access_token: `eyJhbGciOiJIUzI1NiJ9.${encoded}.fixture`,
        refresh_token: 'fixture', expires_at: 2100000000, expires_in: 3600, token_type: 'bearer', user: { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.test' } }));
    }, { userId, storageKey });
    await context.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/video-sources' && sourceErrors) {
        await route.fulfill({ status: 503, json: { error: { message: 'Fixture source unavailable' } } });
        return;
      }
      let payload;
      if (url.pathname === '/api/recommendations') payload = { data: url.searchParams.get('offset') === '0' ? cards : [] };
      else if (url.pathname === '/api/catalog') payload = { data: cards, total: 6, offset: 0, nextOffset: 6, hasMore: false, source: 'catalog', updatedAt: 1234 };
      else if (url.pathname === '/api/search') payload = { data: cards };
      else if (url.pathname.startsWith('/api/subjects/')) payload = { data: { ...anime, id: Number(url.pathname.split('/')[3]), title: cards.find(c => c.id === Number(url.pathname.split('/')[3]))?.title ?? anime.title } };
      else if (url.pathname === '/api/video-sources/episodes') payload = { data: [{ title: '第1集', url: 'https://yhdm.one/vod/play/42/1' }, { title: '第2集', url: 'https://yhdm.one/vod/play/42/2' }] };
      else if (url.pathname === '/api/video-sources/resolve') payload = { data: playbackKind === 'iframe'
        ? { kind: 'iframe', iframeUrl: '/fixture-frame', pageUrl: 'https://yhdm.one/vod/play/42/1' }
        : { kind: 'video', videoUrl: `/fixture-media/${playbackKind === 'hls' ? 'index.m3u8' : 'video.mp4'}`, proxyUrl: `/fixture-media/${playbackKind === 'hls' ? 'index.m3u8' : 'video.mp4'}` } };
      else if (url.pathname === '/api/video-sources') payload = { data: [{ sourceId: url.searchParams.get('sourceId') ?? 'yhdm', sourceLabel: '测试片源', status: 'ready', results: [{ id: 'fixture', sourceId: 'yhdm', sourceLabel: '樱花动漫', title: anime.title, detailUrl: 'https://yhdm.one/vod/42.html' }] }] };
      else if (url.pathname === '/api/downloads') payload = { data: [] };
      else payload = { data: [] };
      await route.fulfill({ json: payload });
    });
    await context.route(`${new URL(supabaseUrl).origin}/**`, async route => {
      const url = new URL(route.request().url());
      const table = url.pathname.split('/').at(-1);
      let data = [];
      if (table === 'profiles') data = { user_id: userId, username: 'fixture', is_admin: false };
      else if (table === 'followed_subjects') {
        const subject = Number(url.searchParams.get('subject_id')?.replace('eq.', ''));
        data = subject ? following.find(row => row.subject_id === subject) ?? null : following;
      } else if (table === 'playback_progress' && (url.searchParams.has('episode_id') || url.searchParams.get('limit') === '1')) data = mediaChecks && playbackKind !== 'iframe' && route.request().method() === 'GET'
        ? { user_id: userId, subject_id: 42, episode_id: 1, source_id: 'yhdm', detail_url: 'https://yhdm.one/vod/42.html', source_episode_url: null, position_seconds: 4, duration_seconds: 14, updated_at: '2026-09-20T00:00:00Z' } : null;
      else if (table === 'user') data = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.test' };
      await route.fulfill({ json: data });
    });
    await context.route('**/fixture-frame', route => route.fulfill({ contentType: 'text/html', body: '<html><body style="background:#000;color:#fff">固定播放器</body></html>' }));
    const page = await context.newPage();
    const settle = async () => {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode().catch(() => {}))); });
      await page.waitForTimeout(500);
    };
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    for (const [name, path, ready] of [['home', '/', '.anime-card'], ['catalog', '/?view=all', '.anime-card'],
      ['following', '/following', '.following-library'], ['subject', '/subject/42', '.subject-hero'],
      ['watch', '/watch/42/1?sourceId=yhdm&detailUrl=https%3A%2F%2Fyhdm.one%2Fvod%2F42.html&sourceLabel=fixture', 'iframe.watch-iframe']]) {
      await page.goto(`${base}${path}`);
      try { await page.locator(ready).first().waitFor({ state: 'visible', timeout: 15000 }); }
      catch (error) { console.log({ name, text: await page.locator('#root').innerText(), errors }); throw error; }
      await settle();
      await page.screenshot({ path: resolve(out, `${size}-${name}.png`), fullPage: true, animations: 'disabled' });
      await writeFile(resolve(out, `${size}-${name}.html`), await page.locator('#root').innerHTML());
      results.push({ size, name, errors: [...errors] });
    }
    await page.goto(base);
    await page.getByRole('button', { name: '今日预计播出', exact: true }).click();
    await page.locator('.following-update-card').first().waitFor();
    await settle();
    await page.screenshot({ path: resolve(out, `${size}-reminders.png`), fullPage: true, animations: 'disabled' });
    await writeFile(resolve(out, `${size}-reminders.html`), await page.locator('#root').innerHTML());
    await page.getByRole('button', { name: '关闭今日预计播出' }).click();
    const followButton = page.locator('.anime-card__follow').first();
    await followButton.waitFor();
    await followButton.click();
    await page.getByRole('dialog', { name: '设置追番状态' }).waitFor();
    if (await page.evaluate(() => document.activeElement?.textContent) !== '在看') throw new Error('Sheet focus changed');
    await settle();
    await page.screenshot({ path: resolve(out, `${size}-follow-sheet.png`), fullPage: true, animations: 'disabled' });
    await writeFile(resolve(out, `${size}-follow-sheet.html`), await page.locator('#root').innerHTML());
    await page.keyboard.press('Escape');
    if (!await followButton.evaluate(el => el === document.activeElement)) throw new Error('Focus was not restored');
    await page.getByRole('link', { name: '查看测试番剧 1', exact: true }).click();
    await page.locator('.subject-overlay .subject-page').waitFor();
    if (await page.locator('.anime-card').count() !== 6) throw new Error('Background route disappeared');
    await settle();
    await page.screenshot({ path: resolve(out, `${size}-subject-overlay.png`), fullPage: true, animations: 'disabled' });
    await writeFile(resolve(out, `${size}-subject-overlay.html`), await page.locator('#root').innerHTML());
    await page.goBack();
    await page.locator('.anime-card').first().waitFor();
    if (await page.locator('.subject-overlay').count()) throw new Error('Back did not close overlay');
    await page.goto(`${base}/subject/42`);
    await page.locator('.subject-hero').waitFor();
    for (const [name, fail] of [['source-picker', false], ['source-error', true]]) {
      sourceErrors = fail;
      await page.getByRole('button', { name: '开始播放', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '选择视频源' });
      await dialog.waitFor();
      if (fail) await dialog.getByText('片源搜索失败，请稍后重试。', { exact: true }).waitFor();
      else {
        await dialog.locator('.source-results button').first().waitFor();
        await page.waitForFunction(() => [...document.querySelectorAll('.source-tabs button strong')].every(el => el.textContent === '1'));
        await dialog.getByText('更新至第 2 集', { exact: true }).waitFor();
      }
      await settle();
      await writeFile(resolve(out, `${size}-${name}-geometry.json`), JSON.stringify(await dialog.evaluate(el => [...el.querySelectorAll('button, span, strong, small')].map(node => {
        const rect = node.getBoundingClientRect();
        const css = getComputedStyle(node);
        return { text: node.textContent, x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          fontFamily: css.fontFamily, fontSize: css.fontSize, fontWeight: css.fontWeight, transform: css.transform,
          color: css.color, background: css.backgroundColor };
      })), null, 2));
      await page.screenshot({ path: resolve(out, `${size}-${name}.png`), fullPage: true, animations: 'disabled' });
      await writeFile(resolve(out, `${size}-${name}.html`), await page.locator('#root').innerHTML());
      results.push({ size, name, errors: [...errors] });
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      if (await dialog.count()) throw new Error('Source picker did not close');
    }
    sourceErrors = false;
    if (mediaChecks) {
      if (hlsModuleRequests !== 0) throw new Error('Home or iframe eagerly loaded HLS');
      const watchPath = '/watch/42/1?sourceId=yhdm&detailUrl=https%3A%2F%2Fyhdm.one%2Fvod%2F42.html&sourceLabel=fixture';
      playbackKind = 'mp4';
      await page.goto(`${base}${watchPath}`);
      await page.waitForFunction(() => {
        const video = document.querySelector('video');
        return video && video.currentTime >= 4 && !video.paused && video.readyState >= 2;
      }, undefined, { timeout: 15000 });
      if (hlsModuleRequests !== 0) throw new Error('MP4 loaded HLS');
      await page.goto(base);
      playbackKind = 'hls';
      const nativeHlsTested = await page.evaluate(() => Boolean(document.createElement('video').canPlayType('application/vnd.apple.mpegurl')));
      if (nativeHlsTested) {
        await page.goto(`${base}${watchPath}`);
        await page.waitForFunction(() => {
          const video = document.querySelector('video');
          return video && video.currentTime >= 4 && !video.paused && video.readyState >= 2;
        }, undefined, { timeout: 15000 });
        if (hlsModuleRequests !== 0) throw new Error('Native HLS loaded the module');
        await page.goto(base);
      }
      // Change only HLS capability detection to exercise the real library/MSE
      // even on Chromium versions that support native HLS.
      await page.addInitScript(() => {
        const original = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function(type) {
          return type === 'application/vnd.apple.mpegurl' ? '' : original.call(this, type);
        };
      });
      holdModule = true;
      const requested = new Promise(resolve => { moduleRequested = resolve; });
      const beforeMedia = mediaRequests;
      await page.getByRole('link', { name: '查看测试番剧 1', exact: true }).click();
      await page.goto(`${base}${watchPath}`);
      let timer;
      try { await Promise.race([requested, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('HLS module was not requested')), 15000); })]); }
      finally { clearTimeout(timer); }
      // SPA navigation keeps the pending import alive and unmounts its owner.
      await page.getByRole('button', { name: '返回详情', exact: true }).click();
      await page.locator('.subject-hero').waitFor();
      holdModule = false;
      releaseModule();
      await page.waitForTimeout(500);
      if (mediaRequests !== beforeMedia) throw new Error('Unmounted HLS session fetched media');
      await page.goto(`${base}${watchPath}`);
      await page.waitForFunction(() => {
        const video = document.querySelector('video');
        return video && video.currentTime >= 4 && !video.paused && video.readyState >= 2 && video.currentSrc.startsWith('blob:');
      }, undefined, { timeout: 15000 });
      const state = await page.locator('video').evaluate(video => ({ currentTime: video.currentTime, duration: video.duration,
        paused: video.paused, nativeHls: video.canPlayType('application/vnd.apple.mpegurl'), currentSrc: video.currentSrc.split(':')[0] }));
      if (state.nativeHls) throw new Error('Probe did not exercise the actual HLS engine');
      if (Math.abs(state.duration - 14) > 0.1) throw new Error('Unexpected media duration');
      await page.screenshot({ path: resolve(out, `${size}-real-hls.png`), fullPage: true });
      const beforeLeave = mediaRequests;
      await page.getByRole('button', { name: '返回详情', exact: true }).click();
      await page.locator('.subject-hero').waitFor();
      if (await page.locator('video').count()) throw new Error('HLS media remained after leaving');
      await page.waitForTimeout(400);
      if (mediaRequests !== beforeLeave) throw new Error('Media continued fetching after cleanup');
      results.push({ size, name: 'real-media', nativeHlsTested, hlsModuleRequests, mediaRequests, state, errors: [...errors] });
    }
    await context.close();
  }
  if (results.some(r => r.errors.length)) throw new Error(JSON.stringify(results));
  await writeFile(resolve(out, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`Fixed-data UI passed: ${phase}, 2 viewports, 5 routes, follow focus/Escape, overlay/back.`);
} finally { await browser.close(); }
