import { wrapHostError } from './engine.js';

export const LOOKS_TAIL = 30;

/** The host gives image macros no reply or image-context flag. All world_looks calls use this bounded read. */
export async function renderIllustratorLooks({ api, userId, svc, run }, chatId) {
    try {
        const chat = await api.chats.get(chatId, userId);
        if (!chat) return '';
        // Older hosts can ignore pagination options and return the entire chat. Never use that fallback here.
        if (!api.host?.capabilities?.['chat-lean-messages-v1']) return '';
        if (!svc.roomEntities(chatId)?.worldId) return '';
        const recentMessages = await api.chat.getMessages(chatId, { tail: LOOKS_TAIL, light: true, includeExtra: false });
        const reply = [...(recentMessages || [])].reverse().find(message => message.role === 'assistant');
        const mainResponse = typeof reply?.content === 'string' ? reply.content : '';
        // Do not let upstream fall back to an older reply when the newest assistant message is empty.
        if (!mainResponse.trim()) return '';
        // No prompt rewrite hook exists on this host. Upstream also disables @name labels without both fix hooks.
        // Character image overrides are not exposed by the host; keep upstream's appearance-reference priority directive.
        return run(() => svc.illustratorLooks({ chatId, mainResponse, recentMessages, characters: [] }, false));
    } catch (error) { throw wrapHostError(error); }
}
