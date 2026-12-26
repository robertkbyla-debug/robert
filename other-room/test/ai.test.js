// Checks the AI connection against a fake local API: free, and nothing leaves the computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { newWorld } from '../world.js';

let reply, seen, calls = 0;
const api = http.createServer((req, res) => {
  let text = '';
  req.on('data', (c) => { text += c; });
  req.on('end', () => {
    calls++;
    seen = { headers: req.headers, body: JSON.parse(text) };
    res.writeHead(reply.code ?? 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(reply.json));
  });
});
await new Promise((done) => api.listen(0, '127.0.0.1', done));
process.env.OTHER_ROOM_TEST_API = `http://127.0.0.1:${api.address().port}`;
const { aiDecision, pimAnswer } = await import('../ai-artist.js');
test.after(() => { api.close(); api.closeAllConnections(); });

const message = (text, stop_reason = 'end_turn') => ({ json: { id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason, content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } } });
const failure = (code, type) => ({ code, json: { type: 'error', error: { type, message: 'nope' } } });
const ask = () => aiDecision(newWorld(), '/9j/AAAA', 'my-key');

test('sends the picture, the world and the key; returns the decision', async () => {
  reply = message('{"thought":"hello","commands":[]}');
  assert.equal((await ask()).thought, 'hello');
  assert.equal(seen.headers.authorization, 'Bearer my-key');
  assert.equal(seen.body.messages[0].content[0].source.data, '/9j/AAAA');
  assert.match(seen.body.messages[0].content[1].text, /not rebuilt the room yet/);
});

test('problems become clear messages, and are never retried', async () => {
  const cases = [
    [failure(401, 'authentication_error'), /API key/, true],
    [failure(400, 'invalid_request_error'), /nope/, true],
    [failure(429, 'rate_limit_error'), /busy/, false],
    [failure(500, 'api_error'), /nope/, false],
    [message('', 'refusal'), /said nothing/, false],
    [message('{"thought":', 'max_tokens'), /said nothing/, false],
    [message('{"thought":'), /unintelligible/, false],
  ];
  for (const [answer, words, fatal] of cases) {
    reply = answer;
    const before = calls;
    await assert.rejects(ask(), (e) => words.test(e.message) && e.fatal === fatal);
    assert.equal(calls, before + 1);
  }
});

test('Pim is asked with the room and the conversation, and without any picture', async () => {
  reply = message('[wave] Hello.');
  assert.equal(await pimAnswer(newWorld(), [{ role: 'user', content: 'hi' }], '', 'my-key'), '[wave] Hello.');
  assert.match(seen.body.system, /You are Pim/);
  assert.deepEqual(seen.body.messages, [{ role: 'user', content: 'hi' }]);
});

test('actions are read from what Pim says', async () => {
  const { readReply } = await import('../client/talk.js');
  assert.deepEqual(readReply('[go sofa-2] Fine.'), { action: 'go', target: 'sofa-2', words: 'Fine.' });
  assert.deepEqual(readReply('[explode] Hm.'), { action: 'none', target: undefined, words: 'Hm.' });
  assert.equal(readReply('[go so').words, '');
  assert.equal(readReply('No action.').words, 'No action.');
});
