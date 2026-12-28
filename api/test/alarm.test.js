import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { alarm, alarmText } from '../src/lib/alarm.js';

test('l’alerte ne contient jamais le message d’erreur', () => {
  const e = Object.assign(new Error('chambre 101, M. Smith'), { statusCode: 503 });
  const text = alarmText('chat-send', e);
  assert.ok(text.includes('chat-send') && text.includes('503'));
  assert.ok(!text.includes('Smith') && !text.includes('101'));
});

test('une seule alerte par route toutes les 10 minutes', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let s = '';
    req.on('data', (d) => (s += d)).on('end', () => (got.push(JSON.parse(s)), res.end()));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const now = Date.now();
  assert.equal(await alarm('a', new Error('x'), { url, now }), true);
  assert.equal(await alarm('a', new Error('x'), { url, now: now + 1000 }), false);
  assert.equal(await alarm('b', new Error('x'), { url, now }), true);
  assert.equal(await alarm('a', new Error('x'), { url, now: now + 11 * 60000 }), true);
  server.close();
  assert.equal(got.length, 3);
  assert.equal(await alarm('c', new Error('x'), { url, now }), false); // webhook en panne : pas d'exception
});
