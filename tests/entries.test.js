import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addEntries, ENTRY_LABEL, TAB_TITLE } from '../src/adapter/entries.js';

const el = () => { const e = { children: [], style: {}, listeners: {}, append(...c) { e.children.push(...c); }, replaceChildren(...c) { e.children = c; }, addEventListener(t, f) { e.listeners[t] = f; } }; return e; };
const doc = { createElement: () => el() };
function fakeCtx({ drawer = true, bar = true } = {}) {
    const rec = { tab: null, action: null, clicks: null, destroyed: [], offCalls: 0 };
    const ui = {};
    if (drawer) ui.registerDrawerTab = opts => { rec.tab = { opts, root: el(), destroy: () => rec.destroyed.push('tab') }; return rec.tab; };
    if (bar) ui.registerInputBarAction = opts => { rec.action = { opts, destroy: () => rec.destroyed.push('action'), onClick: f => { rec.clicks = f; return () => { rec.offCalls++; }; } }; return rec.action; };
    return { ctx: { ui }, rec };
}

test('registers the input bar entry 「세계관 설정집」 and the drawer tab 「설정집」, both open the screen', () => {
    const { ctx, rec } = fakeCtx(); let opened = 0;
    addEntries({ ctx, open: () => { opened++; }, doc });
    assert.equal(rec.action.opts.label, ENTRY_LABEL); assert.equal(ENTRY_LABEL, '세계관 설정집');
    assert.equal(rec.tab.opts.shortName, TAB_TITLE); assert.equal(TAB_TITLE, '설정집');
    rec.clicks(); assert.equal(opened, 1);
    const btn = rec.tab.root.children[0].children.find(c => c.listeners.click);
    assert.match(btn.textContent, /열기/); btn.listeners.click(); assert.equal(opened, 2);
});
test('only opens: a window that is already open is left alone', () => {
    const { ctx, rec } = fakeCtx(); let opened = 0, isOpen = true;
    addEntries({ ctx, open: () => { opened++; }, isOpen: () => isOpen, doc });
    rec.clicks(); assert.equal(opened, 0);
    isOpen = false; rec.clicks(); assert.equal(opened, 1);
});
test('dispose removes both; a host without the surfaces is fine', () => {
    const { ctx, rec } = fakeCtx(); const off = addEntries({ ctx, open() {}, doc });
    off(); assert.deepEqual(rec.destroyed.sort(), ['action', 'tab']); assert.equal(rec.offCalls, 1);
    for (const o of [{ drawer: false }, { bar: false }, { drawer: false, bar: false }]) assert.doesNotThrow(() => addEntries({ ctx: fakeCtx(o).ctx, open() {}, doc })());
    assert.doesNotThrow(() => addEntries({ ctx: {}, open() {}, doc })());
});
