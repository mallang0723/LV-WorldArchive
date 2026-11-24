// What the original screen sees of the page (its `document`).
//
// The original hides its floating launcher while 「기억 서재」 shows 세계관 설정집 as a tab of its own: it reads
// `document.documentElement.dataset.memoryWorldTab === 'on'` (extension.js, tabShown()) and re-reads it every 2 s. In Marinara that
// tab sits next to a launcher of its own on the same screen. On Lumiverse the memory library sets the same flag as soon as this
// extension answers, but its tab is only inside its own window (drawer → open), so with the flag on there is no way left to the archive
// from the chat screen. The flag is therefore not shown to the original: everything else of `document` is passed through as it is.
export const HIDDEN_FLAGS = ['memoryWorldTab'];

/** `doc` as the original reads it: the same document, except that the dataset keys in `hide` read as absent. */
export function pageView(doc, hide = HIDDEN_FLAGS) {
    const bound = (t, p) => { const v = Reflect.get(t, p); return typeof v === 'function' ? v.bind(t) : v; };
    const dataset = t => new Proxy(t, {
        get: (d, p) => (hide.includes(p) ? undefined : Reflect.get(d, p)),
        has: (d, p) => !hide.includes(p) && Reflect.has(d, p),
        set: (d, p, v) => Reflect.set(d, p, v),
        deleteProperty: (d, p) => Reflect.deleteProperty(d, p),
    });
    const root = t => new Proxy(t, { get: (e, p) => (p === 'dataset' ? dataset(e.dataset) : bound(e, p)), set: (e, p, v) => Reflect.set(e, p, v) });
    return new Proxy(doc, {
        get: (d, p) => (p === 'documentElement' ? root(d.documentElement) : bound(d, p)),
        set: (d, p, v) => Reflect.set(d, p, v),
    });
}
