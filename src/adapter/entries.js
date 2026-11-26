// Our own ways in to the screen, on top of the original (which is not changed): an entry in the input bar's menu and a tab in the
// extension drawer. Both do what pressing the original's launcher does, so the archive stays reachable on the chat screen even when
// the floating button is hidden or out of reach. They only open: when the window is already open they leave it alone.
export const ENTRY_LABEL = '세계관 설정집';
export const TAB_TITLE = '설정집';
const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5C4.7 20 4 19.3 4 18.5z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/></svg>';

/** @param {{ ctx: any, open: () => void, isOpen?: () => boolean, doc?: Document }} p  @returns {() => void} dispose */
export function addEntries({ ctx, open, isOpen = () => false, doc = globalThis.document, settingsCard }) {
    const handles = [], offs = [];
    const press = () => { try { if (!isOpen()) open(); } catch { /* not mounted */ } };
    try {
        const tab = ctx.ui.registerDrawerTab({ id: 'world-archive', title: ENTRY_LABEL, shortName: TAB_TITLE, headerTitle: ENTRY_LABEL, description: '인물·장소·집단·규칙·일정 정리 열기', keywords: ['세계관', '설정집', '세계', 'world', 'archive'], iconSvg: ICON });
        handles.push(tab);
        const card = doc.createElement('div');
        card.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:10px';
        const note = doc.createElement('p');
        note.textContent = '롤플레이를 읽어 정리한 세계관 설정집을 엽니다.';
        note.style.cssText = 'margin:0;font-size:13px;opacity:.8';
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = `${ENTRY_LABEL} 열기`;
        btn.style.cssText = 'padding:8px 12px;border-radius:8px;cursor:pointer';
        btn.addEventListener('click', press);
        card.append(note, btn);
        if (settingsCard) card.append(settingsCard);
        tab.root.replaceChildren(card);
    } catch { /* no drawer on this host */ }
    try {
        const a = ctx.ui.registerInputBarAction({ id: 'world-archive-open', label: ENTRY_LABEL, iconSvg: ICON });
        handles.push(a);
        offs.push(a.onClick(press));
    } catch { /* no input bar menu on this host */ }
    return () => {
        for (const o of offs) { try { o?.(); } catch { /* ignore */ } }
        for (const h of handles) { try { h.destroy(); } catch { /* ignore */ } }
    };
}
