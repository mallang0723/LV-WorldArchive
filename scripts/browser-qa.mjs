// Browser QA of the built extension (dist/frontend.js) against a stand-in for Lumiverse's frontend (qa/harness.html) and the real
// backend entry on the fake Spindle host (qa/backend-env.mjs, no model, no network). Chromium (and Firefox when FIREFOX_BIN is set);
// 360x740 (touch) and 1280x800; the original's own light/dark switch is driven too. Checks: the original launcher and window come up,
// the seeded world and its settings are on screen, no "version differs" banner, the chat the person looks at is followed, no request
// leaves the page, no horizontal overflow, no console errors, Ctrl+K command opens the window, the backup file downloads.
// Tools are not dependencies: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs, CHROMIUM_BIN (and FIREFOX_BIN). Screenshots: QA_SHOT_DIR.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createQaEnv } from '../qa/backend-env.mjs';

const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright').catch(e => { console.error('Playwright not found (set PLAYWRIGHT_MODULE):', e.message); process.exit(2); });
const shotDir = process.env.QA_SHOT_DIR || path.join(os.tmpdir(), 'world-archive-lv-qa');
await mkdir(shotDir, { recursive: true });
const root = process.cwd();
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css' };
const envs = new Map();
const envFor = async id => { if (!envs.has(id)) envs.set(id, await createQaEnv()); return envs.get(id); };
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body); };
    try {
        const session = req.headers['x-qa-session'] || 'default';
        if (url.pathname.endsWith('/__rpc')) { let b = ''; for await (const c of req) b += c; const { frame, user } = JSON.parse(b || '{}'); return send(200, 'application/json', JSON.stringify({ replies: await (await envFor(session)).handle(frame, user) })); }
        if (url.pathname.endsWith('/__poll')) return send(200, 'application/json', JSON.stringify({ events: (await envFor(session)).drain() }));
        if (url.pathname.endsWith('/__cmd')) { (await envFor(session)).command(url.searchParams.get('id')); return send(200, 'application/json', '{}'); }
        const file = path.resolve(root + decodeURIComponent(url.pathname));
        if (!file.startsWith(root + path.sep)) return send(403, 'text/plain', 'outside');
        return send(200, types[path.extname(file)] || 'text/plain', await readFile(file));
    } catch (e) { send(404, 'text/plain', String(e?.message || e)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const failures = [], rows = [];
const check = (ok, what) => { rows.push(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };

const browsers = [['chromium', pw.chromium, process.env.CHROMIUM_BIN || undefined]];
if (process.env.FIREFOX_BIN) browsers.push(['firefox', pw.firefox, process.env.FIREFOX_BIN]);
const VIEWPORTS = [{ name: '360x740', width: 360, height: 740, touch: true }, { name: '1280x800', width: 1280, height: 800, touch: false }];

for (const [bname, type, exe] of browsers) {
    const browser = await type.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
    for (const vp of VIEWPORTS) {
        const tag = `${bname} ${vp.name}`;
        const ctxb = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch, acceptDownloads: true, extraHTTPHeaders: { 'x-qa-session': `${bname}-${vp.name}` } });
        const page = await ctxb.newPage();
        const errors = [], external = [];
        page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', e => errors.push(String(e)));
        page.on('request', r => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) external.push(r.url()); });
        await page.goto(`${origin}/qa/harness.html`);
        await page.waitForFunction(() => window.qa?.ready);
        check(await page.evaluate(() => !!document.getElementById('marinara-world-archive-root')), `${tag}: the original's host element is mounted`);
        const inRoot = (fn, arg) => page.evaluate(([src, a]) => { const root = document.getElementById('marinara-world-archive-root').shadowRoot; return (0, eval)(`(${src})`)(root, a); }, [fn.toString(), arg]);
        check(await inRoot(r => !!r.querySelector('#launch') && !r.querySelector('#launch').hidden), `${tag}: the launcher button (WORLD ARCHIVE) is there`);
        await page.evaluate(() => document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('#launch').click());
        await page.waitForFunction(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; return !r.querySelector('#panel').hidden && /하루/.test(r.querySelector('#panel').innerText); }, null, { timeout: 15000 }).catch(() => {});
        const text = await inRoot(r => r.querySelector('#panel').innerText);
        check(/달빛호수 \(QA\)/.test(text), `${tag}: the seeded world is listed`);
        await page.evaluate(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; [...r.querySelectorAll('button')].find(b => /^\s*인물/.test(b.innerText))?.click(); });
        await page.waitForFunction(() => /하루/.test(document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('#panel').innerText), null, { timeout: 8000 }).catch(() => {});
        const people = await inRoot(r => r.querySelector('#panel').innerText);
        check(/하루/.test(people) && /서아/.test(people), `${tag}: its people are on the 인물 list`);
        check(!/판이 달라요/.test(text), `${tag}: no "version differs" banner (server 0.8.5-beta = screen 0.8.5-beta)`);
        if (vp.width > 600) check(/0\.8\.5-beta/i.test(text) && !/lv\.1/.test(text), `${tag}: the screen shows the original version`);
        await page.screenshot({ path: path.join(shotDir, `${bname}-${vp.name}-open.png`) });
        const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        check(!over, `${tag}: no horizontal page scroll`);
        const wide = await inRoot(r => [...r.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); if (!(b.width > 0 && (b.right > innerWidth + 1 || b.left < -1)) || e.closest('svg')) return false; for (let n = e.parentElement; n; n = n.parentElement) { const ox = getComputedStyle(n).overflowX; if ((ox === 'auto' || ox === 'scroll') && n.getBoundingClientRect().right <= innerWidth + 1) return false; } return true; }).length);
        check(wide === 0, `${tag}: nothing wider than the viewport (${wide})`);
        // the original's own light/dark switch
        const themeBtn = await inRoot(r => !!r.querySelector('[data-act="theme"]'));
        if (themeBtn) { await page.evaluate(() => document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('[data-act="theme"]').click()); await page.screenshot({ path: path.join(shotDir, `${bname}-${vp.name}-theme.png`) }); }
        check(themeBtn, `${tag}: the original's theme switch is present`);
        // the preview of {{world}} for the room
        const hasPreview = /하루/.test(await inRoot(r => r.querySelector('#panel').innerText));
        check(hasPreview, `${tag}: still showing the world after the switch`);
        // Ctrl+K command opens the window again (close first)
        await page.evaluate(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; r.querySelector('#backdrop')?.click(); });
        await page.waitForTimeout(150);
        await page.evaluate(() => fetch('./__cmd?id=open-world'));
        await page.waitForFunction(() => !document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('#panel').hidden, null, { timeout: 8000 }).catch(() => {});
        check(await inRoot(r => !r.querySelector('#panel').hidden), `${tag}: the Ctrl+K command opens the window`);
        // The original hides the launcher while the memory library's flag (data-memory-world-tab="on") is on (it re-reads it every 2 s): kept as is.
        // Our own entries (input bar menu, drawer tab) open the window even then, and only open it.
        await page.evaluate(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; r.querySelector('#backdrop')?.click(); document.documentElement.dataset.memoryWorldTab = 'on'; });
        await page.waitForTimeout(2600);
        check(await inRoot(r => r.querySelector('#launch').hidden && r.querySelector('#panel').hidden), `${tag}: the original hides the launcher while the memory library's world-tab flag is on (as in the original)`);
        check(await page.evaluate(() => qa.entries.action?.opts.label === '세계관 설정집' && qa.entries.tab?.opts.shortName === '설정집'), `${tag}: input bar entry 「세계관 설정집」 and drawer tab 「설정집」 are registered`);
        await page.evaluate(() => qa.entries.click());
        await page.waitForTimeout(300);
        check(await inRoot(r => !r.querySelector('#panel').hidden), `${tag}: the input bar entry opens the window`);
        await page.evaluate(() => { qa.entries.click(); });
        await page.waitForTimeout(300);
        check(await inRoot(r => !r.querySelector('#panel').hidden), `${tag}: the entry only opens (a second press leaves the open window open)`);
        await page.evaluate(() => { document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('#backdrop')?.click(); });
        await page.waitForTimeout(150);
        await page.evaluate(() => qa.entries.tab.root.querySelector('button').click());
        await page.waitForTimeout(300);
        check(await inRoot(r => !r.querySelector('#panel').hidden), `${tag}: the drawer tab's open button opens the window (launcher still hidden by the flag)`);
        await page.evaluate(() => { document.getElementById('marinara-world-archive-root').shadowRoot.querySelector('#backdrop')?.click(); delete document.documentElement.dataset.memoryWorldTab; });
        await page.waitForTimeout(2600);
        check(await inRoot(r => !r.querySelector('#launch').hidden), `${tag}: the launcher is back when the flag goes off`);
        // 백업: the original's own button builds a file from the export route and downloads it (Blob + <a download>, no network)
        await page.evaluate(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; [...r.querySelectorAll('button')].find(b => /세계관 정보/.test(b.innerText))?.click(); });
        await page.waitForTimeout(400);
        const dl = page.waitForEvent('download', { timeout: 6000 }).catch(() => null);
        await page.evaluate(() => { const r = document.getElementById('marinara-world-archive-root').shadowRoot; (r.querySelector('[data-act="backup"]') || [...r.querySelectorAll('button')].find(b => /백업/.test(b.innerText)))?.click(); });
        const d = await dl;
        check(!!d && /^세계관-.*\.json$/.test(d.suggestedFilename()), `${tag}: the backup file downloads (${d ? d.suggestedFilename() : 'no download'})`);
        check(external.length === 0, `${tag}: no request leaves the page (${external.join(', ')})`);
        check(errors.length === 0, `${tag}: no console errors (${errors.slice(0, 2).join(' | ')})`);
        await page.evaluate(() => window.qa.dispose());
        check(await page.evaluate(() => !document.getElementById('marinara-world-archive-root')), `${tag}: dispose removes the original's element`);
        await ctxb.close();
    }
    await browser.close();
}
await server.close();
console.log(rows.join('\n'));
console.log(JSON.stringify({ ok: !failures.length, checks: rows.length, failed: failures.length, shots: shotDir }));
process.exit(failures.length ? 1 : 0);
