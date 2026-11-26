// The adapter's drawer settings, using the existing frontend/backend user channel.
export function createSettingsCard({ link, doc, setFloatingButtonVisible, getAutoInsertContext = async () => null }) {
    let alive = true, revision = 0, saved = true;
    let writes = Promise.resolve();
    const card = doc.createElement('div');
    const title = doc.createElement('h3');
    title.textContent = '설정';
    const label = doc.createElement('label');
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    const text = doc.createElement('span');
    text.textContent = '떠다니는 버튼 표시';
    label.append(input, text);
    const hint = doc.createElement('p');
    hint.textContent = '꺼도 입력창 메뉴의 세계관 설정집과 서랍의 설정집 탭에서 열 수 있어요. 기억 서재와 함께 쓰면 이 버튼은 기억 서재 쪽(세계관 칸)으로 합쳐져서 설정과 상관없이 보이지 않아요.';
    const status = doc.createElement('p');
    status.setAttribute('role', 'status');
    card.append(title, label, hint, status);
    const autoLabel = doc.createElement('label');
    const autoInput = doc.createElement('input');
    autoInput.type = 'checkbox';
    autoInput.checked = true;
    const autoText = doc.createElement('span');
    autoText.textContent = '프리셋에 자동으로 넣기';
    autoLabel.append(autoInput, autoText);
    const autoNote = doc.createElement('p');
    autoNote.setAttribute('role', 'status');
    const warning = doc.createElement('p');
    warning.textContent = '확장을 지우거나 끄기 전에 이 설정을 먼저 끄세요. 꺼진 확장은 자기 블록을 지울 수 없어요.';
    card.append(autoLabel, autoNote, warning);
    let autoRevision = 0, autoSaved = true;
    const setAutoInsertNote = note => { if (alive) autoNote.textContent = note || ''; };
    const autoChange = () => {
        if (!alive) return;
        const current = ++autoRevision, enabled = autoInput.checked;
        setAutoInsertNote('저장 중…');
        writes = writes.then(async () => {
            try {
                const autoInsertContext = await getAutoInsertContext();
                if (!alive) return;
                const result = await link.call('POST', 'ext/settings', { autoInsert: enabled, autoInsertContext });
                autoSaved = enabled;
                if (alive && current === autoRevision) setAutoInsertNote(result.autoInsertNote);
            } catch {
                if (alive && current === autoRevision) {
                    autoInput.checked = autoSaved;
                    setAutoInsertNote('설정을 저장하지 못했어요. 다시 시도해 주세요.');
                }
            }
        });
    };
    autoInput.addEventListener('change', autoChange);
    const apply = visible => {
        if (!alive) return;
        input.checked = visible;
        setFloatingButtonVisible(visible);
    };
    const change = () => {
        if (!alive) return;
        const current = ++revision, visible = input.checked;
        apply(visible);
        status.textContent = '저장 중…';
        // Serialize rapid toggles; a late initial read must never undo a new choice.
        writes = writes.then(async () => {
            try {
                await link.call('POST', 'ext/settings', { floatingButton: visible });
                saved = visible;
                if (alive && current === revision) status.textContent = '';
            } catch {
                if (alive && current === revision) {
                    apply(saved);
                    status.textContent = '설정을 저장하지 못했어요. 다시 시도해 주세요.';
                }
            }
        });
    };
    input.addEventListener('change', change);
    apply(true);
    const loaded = link.call('GET', 'ext/settings').then(settings => {
        if (revision === 0) { saved = settings?.floatingButton !== false; apply(saved); }
        if (alive && autoRevision === 0) { autoSaved = settings?.autoInsert !== false; autoInput.checked = autoSaved; }
    }).catch(() => {
        if (alive && revision === 0) status.textContent = '설정을 불러오지 못했어요. 다시 열어 주세요.';
    });
    return {
        card,
        ready: loaded,
        idle: () => writes,
        setAutoInsertNote,
        dispose() { alive = false; input.removeEventListener('change', change); autoInput.removeEventListener('change', autoChange); },
    };
}
