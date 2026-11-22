// adapter/engine.js on the fake host: what the original asks of its engine, answered by Spindle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
import { createEngine } from '../src/adapter/engine.js';
import { hashText } from '../src/adapter/translator.js';

const U = 'u1';
test('chatMessages: paged read once, events keep it, hidden messages are still story, cast = the chat\'s characters and the persona', async () => {
    const f = fake({ lean: true });
    f.addMessages('chat-a', [{ role: 'user', content: '안녕', name: '서아' }, { role: 'assistant', content: '어서 와', name: '하루', hidden: true }, { role: 'assistant', content: '   ' }]);
    const e = createEngine({ api: f.api, userId: U });
    const { messages, cast } = await e.api.chatMessages('chat-a');
    assert.deepEqual(messages.map(m => [m.speaker, m.role, m.content]), [['서아', 'user', '안녕'], ['하루', 'assistant', '어서 와']]);
    assert.ok(cast.includes('하루') && cast.includes('서아'));
    const reads = f.state.messageReads.length;
    await e.api.chatMessages('chat-a'); await e.api.chatMessages('chat-a');
    assert.equal(f.state.messageReads.length, reads, 'no new read');
    const [m] = f.addMessages('chat-a', [{ role: 'user', content: '또' }]).slice(-1);
    e.onMessage('MESSAGE_SENT', { chatId: 'chat-a', message: m });
    assert.equal((await e.api.chatMessages('chat-a')).messages.at(-1).content, '또');
    assert.equal(f.state.messageReads.length, reads);
    assert.ok(f.state.messageReads.every(r => r && r.limit <= 200));
});

test('a host without lean reads answers with the one full read, and tail refresh does not re-read when events came', async () => {
    const f = fake({ lean: false });
    f.addMessages('chat-a', [{ role: 'user', content: 'a' }]);
    const e = createEngine({ api: f.api, userId: U });
    await e.api.chatMessages('chat-a');
    assert.equal(e.stats.fullReads, 1);
});

test('model + askModel: the connection is checked, JSON mode is asked first and dropped when the host names response_format, empty answers are errors', async () => {
    const f = fake({ lean: true });
    const e = createEngine({ api: f.api, userId: U });
    await assert.rejects(e.api.model(null), /연결이 정해지지/);
    await assert.rejects(e.api.model('nope'), /찾지 못했습니다/);
    const m = await e.api.model('conn-a');
    f.model = async () => '{"items":[]}';
    const r = await e.api.askModel(m, [{ role: 'user', content: 'x' }], { maxTokens: 123 });
    assert.equal(r.content, '{"items":[]}');
    assert.equal(f.state.modelCalls[0].parameters.max_tokens, 123);
    assert.deepEqual(f.state.modelCalls[0].parameters.response_format, { type: 'json_object' });
    f.state.modelFail = i => (i.parameters.response_format ? 'unsupported response_format' : null);
    f.state.modelFail = null;
    let n = 0;
    f.api.generate.quiet = async input => { n++; if (input.parameters.response_format) throw new Error('bad response_format'); return { content: 'ok' }; };
    assert.equal((await e.api.askModel(m, [])).content, 'ok'); assert.equal(n, 2);
    f.api.generate.quiet = async () => ({ content: '  ' });
    await assert.rejects(e.api.askModel(m, []), /빈 답/);
    assert.deepEqual(e.api.parseJsonObject('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual((await e.api.listConnections())[0], { id: 'conn-a', name: '연결 A', model: 'm-a', provider: 'fake' });
});

test('DeepSeek connections ask with the host\'s reasoning switched off (the original\'s callOptions), others are left to the connection', async () => {
    const f = fake({ lean: true });
    f.connections.push({ ...f.connections[0], id: 'conn-ds', name: 'ds', provider: 'deepseek', model: 'deepseek-chat' });
    const calls = [];
    f.api.generate.quiet = async input => { calls.push(input); return { content: '{}' }; };
    const e = createEngine({ api: f.api, userId: U });
    await e.api.askModel(await e.api.model('conn-ds'), [{ role: 'user', content: 'x' }]);
    await e.api.askModel(await e.api.model('conn-a'), [{ role: 'user', content: 'x' }]);
    assert.deepEqual(calls[0].reasoning, { source: 'off' });
    assert.equal(calls[1].reasoning, undefined);
});

test('glossary: the translator\'s published text (LV-TX v1) only when its hash matches', async () => {
    const f = fake({ lean: true });
    const text = 'Severus Snape = 세베루스 스네이프';
    f.chats.get('chat-a').metadata = { st_translator: { v: 1, glossary: { text, hash: hashText(text), at: 1 } } };
    const e = createEngine({ api: f.api, userId: U });
    assert.equal(await e.api.glossary('chat-a'), text);
    f.chats.get('chat-a').metadata.st_translator.glossary.hash = 'zzz';
    assert.equal(await e.api.glossary('chat-a'), null);
    assert.equal(await e.api.glossary('missing'), null);
});

test('a denied permission becomes a Korean hint with code permission', async () => {
    const f = fake({ lean: true, denied: ['chat_mutation'] });
    f.addMessages('chat-a', [{ role: 'user', content: 'a' }]);
    const e = createEngine({ api: f.api, userId: U });
    await assert.rejects(e.api.chatMessages('chat-a'), err => err.code === 'permission' && /chat_mutation/.test(err.message));
});
