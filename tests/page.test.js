import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageView, HIDDEN_FLAGS } from '../src/adapter/page.js';

const fakeDoc = () => {
    const calls = [];
    const doc = {
        body: { tag: 'body' },
        documentElement: { dataset: { memoryWorldTab: 'on', other: 'x' }, marker: 1, poke(v) { calls.push(this === doc.documentElement ? 'real' : 'proxy'); return v; } },
        getElementById(id) { calls.push(this === doc ? 'real' : 'proxy'); return id; },
    };
    return { doc, calls };
};

test('the flag that hides the launcher reads as absent; other dataset keys and the rest of the page are as they are', () => {
    assert.deepEqual(HIDDEN_FLAGS, ['memoryWorldTab']);
    const { doc, calls } = fakeDoc();
    const v = pageView(doc);
    assert.equal(v.documentElement.dataset.memoryWorldTab, undefined);
    assert.equal(v.documentElement.dataset.memoryWorldTab === 'on', false);
    assert.equal('memoryWorldTab' in v.documentElement.dataset, false);
    assert.equal(v.documentElement.dataset.other, 'x');
    assert.equal(v.body, doc.body);
    assert.equal(v.documentElement.marker, 1);
    assert.equal(v.getElementById('a'), 'a');
    assert.equal(v.documentElement.poke(5), 5);
    assert.deepEqual(calls, ['real', 'real']);
});
test('the real page is not touched: the flag stays on for the memory library, writes go through', () => {
    const { doc } = fakeDoc();
    const v = pageView(doc);
    assert.equal(doc.documentElement.dataset.memoryWorldTab, 'on');
    v.documentElement.dataset.fresh = '1';
    assert.equal(doc.documentElement.dataset.fresh, '1');
    doc.documentElement.dataset.memoryWorldTab = 'off';
    assert.equal(v.documentElement.dataset.memoryWorldTab, undefined);
});
test('the original reads exactly this flag and nothing else of the page (so the view hides what it must): tabShown + a few page methods, which the view passes through bound to the real page', async () => {
    const { readFileSync } = await import('node:fs');
    const ext = readFileSync(new URL('../vendor/upstream/extension/extension.js', import.meta.url), 'utf8');
    const flags = [...ext.matchAll(/dataset\.(memory[A-Za-z]*)/g)].map(m => m[1]);
    assert.deepEqual([...new Set(flags)], ['memoryWorldTab']);
    const uses = [...new Set([...ext.matchAll(/\bdocument\.([A-Za-z]+)/g)].map(m => m[1]))].sort();
    assert.deepEqual(uses, ['body', 'createElement', 'createTreeWalker', 'documentElement', 'getElementById'], 'a new use of document in the original: look at it before re-pinning');
});
