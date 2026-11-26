import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
import { start } from '../src/backend.js';
import { addEntries } from '../src/adapter/entries.js';
import { setLauncherVisible } from '../src/adapter/launcher.js';
import { createSettingsCard } from '../src/adapter/settings-card.js';
import { SETTINGS_PATH } from '../src/adapter/settings.js';

function element(tag) {
    return {
        tag, children: [], listeners: {}, attrs: {}, style: {},
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = nodes; },
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k]; },
        addEventListener(k, fn) { this.listeners[k] = fn; },
        removeEventListener(k) { delete this.listeners[k]; },
    };
}
const doc = { createElement: element, documentElement: { dataset: {} } };
function launcher() {
    const node = element('button');
    node.ownerDocument = { documentElement: { dataset: {} } };
    node.style = {
        setProperty(k, v, priority) { this[k] = v; this.priority = priority; },
        removeProperty(k) { delete this[k]; },
    };
    return node;
}
function mount(link) {
    const button = launcher();
    const settings = createSettingsCard({ link, doc, setFloatingButtonVisible: visible => setLauncherVisible(button, visible) });
    const input = settings.card.children[1].children[0];
    const toggle = visible => { input.checked = visible; input.listeners.change(); };
    return { ...settings, button, input, toggle, status: settings.card.children[3] };
}
function channel(f, user = 'u1') {
    return { async call(method, path, body) {
        const reply = await f.rpc(method, path, body, user);
        if (!reply.ok) throw new Error(reply.error);
        return reply.data;
    } };
}

test('default ON; OFF applies immediately, persists per user across restart, and both entries still open', async () => {
    const f = fake();
    let stop = start(f.api);
    let ui;
    try {
        ui = mount(channel(f));
        await ui.ready;
        assert.equal(ui.input.checked, true);
        assert.equal(ui.button.hidden, false);
        assert.equal(ui.button.style.display, undefined);
        assert.equal(ui.card.children[1].children[1].textContent, '떠다니는 버튼 표시');
        ui.toggle(false);
        assert.equal(ui.button.hidden, true);
        assert.equal(ui.button.style.display, 'none');
        assert.equal(ui.button.style.priority, 'important');
        await ui.idle();
        assert.deepEqual(JSON.parse(f.files.get(`u1:${SETTINGS_PATH}`)), { floatingButton: false, autoInsert: true });
        assert.deepEqual(await channel(f, 'u2').call('GET', 'ext/settings'), { floatingButton: true, autoInsert: true });

        let press, opened = false, clicks = 0;
        ui.button.click = () => { clicks++; opened = true; };
        const tab = { root: element('div'), destroy() {} };
        const ctx = { ui: {
            registerDrawerTab: () => tab,
            registerInputBarAction: () => ({ onClick(fn) { press = fn; return () => {}; }, destroy() {} }),
        } };
        const off = addEntries({ ctx, doc, open: () => ui.button.click(), isOpen: () => opened, settingsCard: ui.card });
        assert.ok(tab.root.children[0].children.includes(ui.card));
        press(); assert.equal(clicks, 1);
        press(); assert.equal(clicks, 1);
        opened = false;
        tab.root.children[0].children[1].listeners.click();
        assert.equal(clicks, 2);
        assert.equal(ui.button.style.display, 'none');
        off(); ui.dispose();
        await stop();
        stop = start(f.api);
        ui = mount(channel(f));
        await ui.ready;
        assert.equal(ui.input.checked, false);
        assert.equal(ui.button.style.display, 'none');
        ui.toggle(true);
        assert.equal(ui.button.hidden, false);
        assert.equal(ui.button.style.display, undefined);
        await ui.idle();
        assert.deepEqual(await channel(f).call('GET', 'ext/settings'), { floatingButton: true, autoInsert: true });
    } finally { ui?.dispose(); await stop(); }
});

test('original timer cannot reveal OFF; ON respects the original open-window and memory-tab rules', () => {
    const button = launcher();
    setLauncherVisible(button, false);
    button.hidden = false; // Original two-second tabShown() poll.
    assert.equal(button.style.display, 'none');
    button.setAttribute('aria-expanded', 'true');
    setLauncherVisible(button, true);
    assert.equal(button.hidden, true);
    assert.equal(button.style.display, undefined);
    button.setAttribute('aria-expanded', 'false');
    button.ownerDocument.documentElement.dataset.memoryWorldTab = 'on';
    setLauncherVisible(button, true);
    assert.equal(button.hidden, true);
    delete button.ownerDocument.documentElement.dataset.memoryWorldTab;
    setLauncherVisible(button);
    assert.equal(button.hidden, false);
    assert.doesNotThrow(() => setLauncherVisible(null, false));
});

test('late initial read cannot override a toggle; rapid writes stay ordered', async () => {
    let load, release;
    const calls = [];
    const ui = mount({ call(method, path, body) {
        if (method === 'GET') return new Promise(resolve => { load = resolve; });
        calls.push(body.floatingButton);
        if (calls.length === 1) return new Promise(resolve => { release = resolve; });
        return Promise.resolve({ settings: body });
    } });
    ui.toggle(false);
    load({ floatingButton: true, autoInsert: true });
    await ui.ready;
    assert.equal(ui.input.checked, false);
    ui.toggle(true);
    ui.toggle(false);
    assert.deepEqual(calls, [false]);
    release({ settings: { floatingButton: false } });
    await ui.idle();
    assert.deepEqual(calls, [false, true, false]);
    assert.equal(ui.button.style.display, 'none');
    ui.dispose();
});

test('failed save restores the persisted choice and reports failure; disposed cards ignore late loads', async () => {
    const ui = mount({ async call(method) {
        if (method === 'GET') return { floatingButton: false };
        throw new Error('storage unavailable');
    } });
    await ui.ready;
    ui.toggle(true);
    await ui.idle();
    assert.equal(ui.input.checked, false);
    assert.equal(ui.button.style.display, 'none');
    assert.match(ui.status.textContent, /저장하지 못/);
    ui.dispose();
    let load;
    const other = mount({ call: () => new Promise(resolve => { load = resolve; }) });
    other.dispose();
    load({ floatingButton: false, autoInsert: true });
    await other.ready;
    assert.equal(other.button.hidden, false);
});

test('settings routes require host user identity, reject invalid values, and surface write failures', async () => {
    const f = fake(), stop = start(f.api);
    try {
        assert.equal((await f.rpc('POST', 'ext/settings', { floatingButton: false }, '')).status, 401);
        assert.equal((await f.rpc('POST', 'ext/settings', { floatingButton: 'false' })).status, 400);
        assert.equal(f.files.size, 0);
        f.api.userStorage.write = async () => { throw new Error('storage unavailable'); };
        assert.equal((await f.rpc('POST', 'ext/settings', { floatingButton: false })).ok, false);
        assert.deepEqual(await channel(f).call('GET', 'ext/settings'), { floatingButton: true, autoInsert: true });
    } finally { await stop(); }
});

test('auto insert toggle defaults ON, serializes choices, and shows the backend note', async () => {
    const calls = [];
    const ui = mount({ async call(method, path, body) {
        if (method === 'GET') return { floatingButton: true, autoInsert: true };
        calls.push(body.autoInsert);
        return { autoInsertNote: '프리셋 권한이 없어요.' };
    } });
    await ui.ready;
    const input = ui.card.children[4].children[0], note = ui.card.children[5];
    assert.equal(input.checked, true);
    input.checked = false; input.listeners.change();
    input.checked = true; input.listeners.change();
    await ui.idle();
    assert.deepEqual(calls, [false, true]);
    assert.equal(note.textContent, '프리셋 권한이 없어요.');
    assert.equal(ui.input.checked, true);
    ui.dispose();
});

test('failed auto insert save restores its persisted choice without changing the floating button', async () => {
    const ui = mount({ async call(method) {
        if (method === 'GET') return { floatingButton: false, autoInsert: false };
        throw Error('unavailable');
    } });
    await ui.ready;
    const input = ui.card.children[4].children[0];
    input.checked = true; input.listeners.change(); await ui.idle();
    assert.equal(input.checked, false);
    assert.equal(ui.input.checked, false);
    assert.match(ui.card.children[5].textContent, /저장하지 못/);
    ui.dispose();
});
