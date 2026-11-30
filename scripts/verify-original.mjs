// Provenance check. Every file under vendor/upstream/ must be byte-identical to the pinned upstream commit
// (tlsiddl/marinara-world-archive, see vendor/PINS.json: the commit, and the sha256 of each file).
//  - always: the vendor tree has exactly the pinned files and each file's sha256 equals its pin;
//  - with UPSTREAM_WORLD=/path/to/checkout (default ~/dev/upstream-world-archive when it exists): compare the pinned Git tree
//    byte for byte, without changing or depending on the checkout's HEAD or working tree.
//  - UPSTREAM_WORLD=0: verify every pinned byte without invoking Git or reading an external checkout.
// Usage: node scripts/verify-original.mjs [--update --ref=origin/main] (validate the vendor bytes before updating pins)
import { readFileSync, existsSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const VENDOR = 'vendor/upstream/';
const sha = buf => createHash('sha256').update(buf).digest('hex');
const walk = (dir, base = dir) => readdirSync(dir).flatMap(n => { const p = `${dir}/${n}`; return statSync(p).isDirectory() ? walk(p, base) : [p.slice(base.length + 1)]; });
const checkoutPath = () => process.env.UPSTREAM_WORLD === '0' ? null : process.env.UPSTREAM_WORLD || (existsSync(`${homedir()}/dev/upstream-world-archive/.git`) ? `${homedir()}/dev/upstream-world-archive` : null);
const git = (co, ...args) => execFileSync('git', ['-C', co, ...args], { maxBuffer: 1 << 26 });
const tracked = (co, commit) => git(co, 'ls-tree', '-r', '--name-only', '-z', commit).toString('utf8').split('\0').filter(Boolean);
const original = (co, commit, file) => git(co, 'show', `${commit}:${file}`);

export function verify(root = ROOT) {
    const bad = [];
    const pins = JSON.parse(readFileSync(`${root}vendor/PINS.json`, 'utf8'));
    const have = walk(`${root}${VENDOR}`.replace(/\/$/, ''));
    for (const f of have) if (!(f in pins.files)) bad.push(`${f}: not pinned (extra file in vendor)`);
    for (const [f, pin] of Object.entries(pins.files)) {
        const p = `${root}${VENDOR}${f}`;
        if (!existsSync(p)) { bad.push(`${f}: missing`); continue; }
        if (sha(readFileSync(p)) !== pin) bad.push(`${f}: sha256 differs from pin`);
    }
    const co = checkoutPath();
    let compared = 0;
    if (co) {
        const files = tracked(co, pins.commit);
        compared = files.length;
        const expected = new Set(files);
        for (const f of have) if (!expected.has(f)) bad.push(`${f}: absent from the pinned upstream tree`);
        for (const f of files) {
            const v = `${root}${VENDOR}${f}`;
            if (!existsSync(v)) bad.push(`${f}: missing in vendor (tracked upstream)`);
            else if (!readFileSync(v).equals(original(co, pins.commit, f))) bad.push(`${f}: differs from the pinned upstream commit`);
        }
    }
    return { bad, files: Object.keys(pins.files).length, compared, commit: pins.commit };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
    if (process.argv.includes('--update')) {
        const co = checkoutPath();
        if (!co) throw new Error('no upstream checkout');
        const ref = process.argv.find(a => a.startsWith('--ref='))?.slice(6) || 'HEAD';
        const commit = git(co, 'rev-parse', '--verify', `${ref}^{commit}`).toString('utf8').trim();
        const names = tracked(co, commit).sort();
        const have = walk(`${ROOT}${VENDOR}`.replace(/\/$/, '')).sort();
        if (JSON.stringify(have) !== JSON.stringify(names)) throw new Error('vendor file list differs from the selected upstream tree');
        const files = Object.fromEntries(names.map(f => {
            const bytes = original(co, commit, f);
            if (!readFileSync(`${ROOT}${VENDOR}${f}`).equals(bytes)) throw new Error(`${f}: differs from the selected upstream commit`);
            return [f, sha(bytes)];
        }));
        writeFileSync(`${ROOT}vendor/PINS.json`, JSON.stringify({ upstream: 'https://github.com/tlsiddl/marinara-world-archive', commit, files }, null, 1) + '\n');
        console.log(`pinned ${Object.keys(files).length} files at ${commit}`);
    } else {
        const r = verify();
        console.log(JSON.stringify({ ok: !r.bad.length, vendorFiles: r.files, comparedWithCheckout: r.compared, commit: r.commit, problems: r.bad.length }));
        for (const b of r.bad) console.log(b);
        process.exit(r.bad.length ? 1 : 0);
    }
}
