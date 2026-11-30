import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { patchScreenText, SCREEN_TEXT_PATCHES } from '../scripts/generate-screen.mjs';
import { MACROS } from '../src/backend.js';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const koreanMacro = /\{\{(?:::)?(?:세계외형|세계|기억)\}\}/;

test('screen display patches reject missing or repeated upstream anchors', () => {
    const original = read('vendor/upstream/extension/extension.js');
    for (const [before] of SCREEN_TEXT_PATCHES) {
        assert.throws(() => patchScreenText(original.replace(before, '')), /screen text anchor/);
        assert.throws(() => patchScreenText(`${original}\n${before}`), /screen text anchor/);
    }
});

test('generated screen and all frontend bundles use English macros in visible copy and accessibility text', () => {
    const files = ['src/generated/screen.generated.js', ...readdirSync(new URL('../dist/', import.meta.url))
        .filter(name => /^frontend.*\.js$/.test(name)).map(name => `dist/${name}`)];
    assert.ok(files.length > 1, 'build the frontend before running tests');
    for (const file of files) {
        const source = read(file).replace(/\\u\{([\da-f]+)\}|\\u([\da-f]{4})/gi,
            (_, braced, plain) => String.fromCodePoint(parseInt(braced || plain, 16)));
        if (file.startsWith('dist/')) assert.doesNotMatch(source, koreanMacro, file);
        // The pinned screen retains full-line comments; every other occurrence is checked, including HTML attributes.
        const copy = source.split('\n').filter(line => !/^\s*(?:\/\/|\/\*|\*)/.test(line)).join('\n');
        assert.doesNotMatch(copy, koreanMacro, file);
        for (const text of [
            '프리셋에 <b>{{world}}</b>', '프리셋의 {{world}} 자리에',
            '삽화용 외형 · {{world_looks}}</h2>', '<b>{{world_looks}}</b>를 넣으면',
            'title="켜면 {{world}}에', 'for="w-budget">{{world}}에',
            'aria-label="{{world}}에', '<h3>{{world}}에 들어갈 내용</h3>',
        ]) assert.ok(copy.includes(text), `${file}: ${text}`);
        assert.doesNotMatch(copy, /\(또는 \{\{world_looks\}\}\)/);
    }
    for (const { name, description } of MACROS) {
        assert.doesNotMatch(description, koreanMacro);
        assert.ok(description.includes(`{{${name}}}`));
    }
});
