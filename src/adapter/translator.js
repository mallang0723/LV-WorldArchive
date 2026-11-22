// The glossary side of the translator contract "LV-TX v1" (LV-Translator, extension id st_translator), read only. The original
// world archive reads the Marinara extension 「번역 프리셋·단어장」 (config.chats[room].glossary); on Lumiverse the same glossary text
// is what the translator publishes in the chat's metadata (chat.metadata.st_translator.glossary = { text, hash, at }, v 1).
// Copied from the memory library's adapter (same contract, same hash).
export const PEER_ID = 'st_translator';
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** FNV-1a 32 base36, byte for byte the translator's hashText. */
export function hashText(str) {
    let h = 0x811c9dc5;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}

/** The glossary text the translator published for a chat, or null (none, unknown version, or text that does not match its hash). */
export function readGlossary(chatMetadata) {
    const own = isObject(chatMetadata) ? chatMetadata[PEER_ID] : null;
    const g = isObject(own) && own.v === 1 ? own.glossary : null;
    if (!isObject(g) || typeof g.text !== 'string' || g.hash !== hashText(g.text)) return null;
    return g.text;
}
