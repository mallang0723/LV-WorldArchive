// The "engine" the pinned upstream service.cjs asks for (vendor/engine.cjs: chatMessages, model, askModel, parseJsonObject,
// listConnections, glossary), answered by Lumiverse's Spindle API instead of Marinara's server code. One engine per user.
// Chat messages come from a per-chat snapshot: read once in pages of 200 (host capability `chat-lean-messages-v1`, else the one
// read the host offers), then kept current by the host's message events; after a reply only the last messages are read again.
// There is never a full read per call (adapted from the memory library's adapter/engine.js).
import { parseJsonObject } from '../generated/lib.generated.js';
import { readGlossary } from './translator.js';

const PAGE = 200;
const TAIL = 30;
const MODEL_TIMEOUT_MS = 5 * 60_000;
const clone = v => (v == null ? v : structuredClone(v));

export function wrapHostError(error) {
    const text = String(error?.message || error || '');
    const m = text.match(/PERMISSION_DENIED:\s*([a-z_]+)/i);
    if (m) return Object.assign(new Error(`권한 "${m[1]}"을(를) 허용해 주세요. (확장 설정 > 권한)`), { code: 'permission', permission: m[1] });
    return error instanceof Error ? error : new Error(text);
}

export function createEngine({ api, userId, log = () => {}, lean = !!api.host?.capabilities?.['chat-lean-messages-v1'] }) {
    const call = async fn => { try { return await fn(); } catch (e) { throw wrapHostError(e); } };
    const stats = { fullReads: 0, pageReads: 0, tailReads: 0, events: 0 };
    const snaps = new Map();   // chatId -> { rows, loading, gen, seen }
    const dtoOf = m => ({ id: m.id, role: m.role, is_user: m.is_user, name: m.name, content: m.content, swipe_id: m.swipe_id, extra: m.extra, index_in_chat: m.index_in_chat });

    async function authorize(chatId) {
        const c = await call(() => api.chats.get(chatId, userId));
        if (!c) throw Object.assign(new Error('채팅을 찾지 못했습니다.'), { status: 404 });
        return c;
    }
    async function loadAll(chatId) {
        await authorize(chatId);
        let rows;
        if (lean) {
            rows = [];
            for (let offset = 0; ; offset += PAGE) {
                stats.pageReads++;
                const page = await call(() => api.chat.getMessages(chatId, { limit: PAGE, offset, light: true }));
                rows.push(...(page || []));
                if (!page || page.length < PAGE) break;
            }
        } else { stats.fullReads++; rows = await call(() => api.chat.getMessages(chatId)); }
        return (rows || []).map(dtoOf);
    }
    async function snapshot(chatId) {
        let s = snaps.get(chatId);
        if (s?.rows) return s;
        if (!s) { s = { rows: null, loading: null, gen: 0 }; snaps.set(chatId, s); }
        if (!s.loading) { const gen = s.gen; s.loading = loadAll(chatId).then(rows => { if (s.gen === gen) s.rows = rows; }).finally(() => { s.loading = null; }); }
        await s.loading;
        if (!s.rows) return snapshot(chatId);
        return s;
    }
    const positionOf = (s, id) => s.rows.findIndex(r => r.id === id);
    function invalidate(chatId) { const s = snaps.get(chatId); if (s) { s.gen++; s.rows = null; s.loading = null; } }
    /** Host message events (payload carries the changed message) keep the snapshot current. */
    function onMessage(type, payload) {
        const chatId = payload?.chatId;
        const s = snaps.get(chatId);
        if (!s) return;
        stats.events++; s.seen = (s.seen || 0) + 1;
        if (!s.rows) { s.gen++; return; }
        const m = payload.message;
        if (type === 'MESSAGE_DELETED') { const at = positionOf(s, payload.messageId); if (at >= 0) s.rows.splice(at, 1); else invalidate(chatId); return; }
        if (!m || typeof m.id !== 'string') return invalidate(chatId);
        const at = positionOf(s, m.id);
        if (type === 'MESSAGE_SENT' && at < 0) {
            if (payload.inserted || (Number.isFinite(m.index_in_chat) && m.index_in_chat !== s.rows.length)) return invalidate(chatId);
            s.rows.push(dtoOf(m));
        } else if (at >= 0) s.rows[at] = dtoOf(m);
        else invalidate(chatId);
    }
    /** Re-reads only the last messages (after a reply). */
    async function refreshTail(chatId, n = TAIL) {
        const s = snaps.get(chatId);
        if (!s?.rows) return;
        if (!lean) { if (!s.seen) invalidate(chatId); s.seen = 0; return; }
        s.seen = 0; stats.tailReads++;
        const tail = (await call(() => api.chat.getMessages(chatId, { tail: n, light: true }))) || [];
        if (!tail.length) return;
        const first = positionOf(s, tail[0].id);
        if (first < 0) return invalidate(chatId);
        s.rows.splice(first, s.rows.length - first, ...tail.map(dtoOf));
    }
    function dropChat(chatId) { snaps.delete(chatId); }

    const names = new Map();
    async function characterName(id) {
        if (!id) return null;
        if (names.has(id)) return names.get(id);
        const c = await call(() => api.characters.get(id, userId)).catch(() => null);
        const n = c?.name || null;
        names.set(id, n);
        return n;
    }

    /**
     * The story messages of a chat, oldest first: { id, speaker, role, content }, plus the names that already have their own card in
     * the chat (its characters and the user's persona). Hidden messages are still the story on Lumiverse (hiding is how it keeps
     * a summarized past out of the prompt), so none is left out for that.
     */
    async function chatMessages(chatId) {
        const chat = await authorize(chatId);
        const s = await snapshot(chatId);
        const meta = chat.metadata && typeof chat.metadata === 'object' ? chat.metadata : {};
        const ids = Array.isArray(meta.character_ids) && meta.character_ids.length ? meta.character_ids : chat.character_id ? [chat.character_id] : [];
        const cast = new Set();
        for (const id of ids) { const n = await characterName(id); if (n) cast.add(n); }
        const messages = [];
        for (const row of s.rows) {
            const role = row.role === 'system' ? 'system' : row.is_user || row.role === 'user' ? 'user' : 'assistant';
            if (role === 'system' || !String(row.content || '').trim()) continue;
            if (role === 'user' && row.name) cast.add(row.name);
            messages.push({ id: row.id, speaker: role === 'user' ? row.name || 'User' : row.name || (await characterName(row.extra?.character_id)) || 'Character', role, content: String(row.content) });
        }
        return { messages, cast: [...cast] };
    }

    async function connectionList() {
        const list = (await call(() => api.connections.list(userId))) || [];
        return list.map(c => ({ id: c.id, name: c.name, provider: c.provider, model: c.model, isDefault: !!c.is_default, apiUrl: c.api_url || '' }));
    }
    async function listConnections() { return (await connectionList()).map(c => ({ id: c.id, name: c.name, model: c.model, provider: c.provider })); }
    /** The handle askModel takes: the connection is checked here (the host holds the key and the address). */
    async function model(connectionId) {
        if (!connectionId) throw Error('자동 반영에 쓸 연결이 정해지지 않았습니다. 세계관 정보에서 연결을 골라 주세요.');
        const row = (await connectionList()).find(c => c.id === connectionId);
        if (!row) throw Error('자동 반영에 쓰던 연결을 찾지 못했습니다. 세계관 정보에서 연결을 다시 골라 주세요.');
        // The original (vendor/engine.cjs callOptions) switches DeepSeek's thinking off for this work ("reading and filing needs no thinking"), unless the
        // connection sets thinking/reasoning itself. On Lumiverse the host's own per-request override does the same.
        const host = String(row.apiUrl || '').replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
        const deepseek = row.provider === 'deepseek' || /(^|\.)deepseek\.com(:\d+)?$/.test(host);
        return { connectionId, model: row.model, name: row.name, provider: row.provider, extra: deepseek ? { reasoning: { source: 'off' } } : {} };
    }
    /** One model call through generate.quiet; JSON mode first, asked again without it when the host names response_format. */
    async function askModel(m, messages, { maxTokens = 4096 } = {}) {
        const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);
        const go = async json => {
            const parameters = { max_tokens: maxTokens, temperature: 0.2, ...(json ? { response_format: { type: 'json_object' } } : {}) };
            return call(() => api.generate.quiet({ messages, connection_id: m.connectionId, parameters, ...(m.extra?.reasoning ? { reasoning: m.extra.reasoning } : {}), signal, userId }));
        };
        let reply;
        try { reply = await go(true); } catch (error) {
            if (!/response_format|json_object|responseFormat/i.test(String(error?.message))) throw error;
            reply = await go(false);
        }
        const content = typeof reply === 'string' ? reply : reply?.content;
        if (!String(content ?? '').trim()) throw Error(`모델(${m.name || m.model})이 빈 답을 보냈습니다. 생각(추론) 모드가 켜진 모델이면 연결 설정에서 생각 모드를 끄거나 다른 모델을 골라 주세요.`);
        return { content: String(content), usage: (typeof reply === 'object' && reply?.usage) || null };
    }
    /** The room's 「번역 프리셋·단어장」 text ("A = B" lines) as the translator published it in the chat's metadata; null when there is none. */
    async function glossary(chatId) {
        try { return readGlossary((await authorize(chatId)).metadata); } catch { return null; }
    }
    const engineApi = { chatMessages, model, askModel, parseJsonObject, listConnections, glossary };
    return { api: engineApi, onMessage, refreshTail, invalidate, dropChat, stats, chatMessagesRaw: snapshot };
}
