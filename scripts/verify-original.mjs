// Provenance check. Every file under vendor/upstream/ must be byte-identical to the pinned upstream commit
// (tlsiddl/marinara-world-archive, see vendor/PINS.json: the commit, and the sha256 of each file).
//  - always: the vendor tree has exactly the pinned files and each file's sha256 equals its pin;
//  - with UPSTREAM_WORLD=/path/to/checkout (default ~/dev/upstream-world-archive when it exists): that checkout is at the pinned commit
//    and each vendor file equals the checkout's tracked file byte for byte.
//  - UPSTREAM_WORLD=0: verify every pinned byte without invoking Git or reading an external checkout.
// Usage: node scripts/verify-original.mjs [--update]   (--update rewrites the pins from the checkout; never run it casually)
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
const tracked = co => execFileSync('git', ['-C', co, 'ls-files', '-z'], { encoding: 'buffer', maxBuffer: 1 << 26 }).toString('utf8').split('\0').filter(Boolean)
    .map(f => (f.startsWith('"') ? JSON.parse(f) : f));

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
    if (co) {
        const head = execFileSync('git', ['-C', co, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        if (head !== pins.commit) bad.push(`checkout ${co} is at ${head}, pinned ${pins.commit}`);
        else for (const f of tracked(co)) {
            const v = `${root}${VENDOR}${f}`;
            if (!existsSync(v)) bad.push(`${f}: missing in vendor (tracked upstream)`);
            else if (!readFileSync(v).equals(readFileSync(`${co}/${f}`))) bad.push(`${f}: differs from the upstream checkout`);
        }
    }
    return { bad, files: Object.keys(pins.files).length, compared: co ? tracked(co).length : 0, commit: pins.commit };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
    if (process.argv.includes('--update')) {
        const co = checkoutPath();
        if (!co) throw new Error('no upstream checkout');
        const commit = execFileSync('git', ['-C', co, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        const files = Object.fromEntries(walk(`${ROOT}${VENDOR}`.replace(/\/$/, '')).sort().map(f => [f, sha(readFileSync(`${ROOT}${VENDOR}${f}`))]));
        writeFileSync(`${ROOT}vendor/PINS.json`, JSON.stringify({ upstream: 'https://github.com/tlsiddl/marinara-world-archive', commit, files }, null, 1) + '\n');
        console.log(`pinned ${Object.keys(files).length} files at ${commit}`);
    } else {
        const r = verify();
        console.log(JSON.stringify({ ok: !r.bad.length, vendorFiles: r.files, comparedWithCheckout: r.compared, commit: r.commit, problems: r.bad.length }));
        for (const b of r.bad) console.log(b);
        process.exit(r.bad.length ? 1 : 0);
    }
}
