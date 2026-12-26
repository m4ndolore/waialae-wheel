// Round-link and feedback routes of the Cloudflare worker, against an in-memory KV.
// Run: node tests/worker.test.mjs

import worker from '../worker/index.js';

function memoryKV() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? m.get(k).value : null; },
    async put(k, value, opts) { m.set(k, { value, opts }); },
    async list() { return { keys: [...m.keys()].map(name => ({ name })) }; },
  };
}

const env = () => ({ ROUNDS: memoryKV(), FEEDBACK: memoryKV(), ADMIN_TOKEN: 'admin-secret-token' });
const base = 'https://w.example';
const call = (e, method, path, { body, headers } = {}) =>
  worker.fetch(new Request(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  }), e);

let failed = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failed++; console.error('FAIL', name, '\n  got ', got, '\n  want', want); }
  else console.log('ok  ', name);
}

const KEY = 'k'.repeat(32);
const OTHER = 'x'.repeat(32);
const snap = (extra = {}) => ({ v: 1, id: 'abcd2345', players: [{ name: 'Magoo', hcp: 7 }], scores: [[4]], ...extra });

{
  const e = env();
  let r = await call(e, 'PUT', '/r/abcd2345', { body: snap(), headers: { 'X-Edit-Key': KEY } });
  eq('claim new round', r.status, 200);
  const stored = JSON.parse(e.ROUNDS.m.get('r:abcd2345').value);
  eq('stores key hash, not key', [typeof stored.keyHash, JSON.stringify(stored).includes(KEY)], ['string', false]);
  eq('one-year ttl', e.ROUNDS.m.get('r:abcd2345').opts.expirationTtl, 365 * 24 * 60 * 60);

  r = await call(e, 'PUT', '/r/abcd2345', { body: snap({ scores: [[5]] }), headers: { 'X-Edit-Key': KEY } });
  eq('update with same key', r.status, 200);

  r = await call(e, 'PUT', '/r/abcd2345', { body: snap({ scores: [[9]] }), headers: { 'X-Edit-Key': OTHER } });
  eq('wrong key rejected', r.status, 403);

  r = await call(e, 'PUT', '/r/abcd2345', { body: snap() });
  eq('missing key rejected', r.status, 400);

  r = await call(e, 'GET', '/r/abcd2345');
  const got = await r.json();
  eq('get returns latest scores', got.scores, [[5]]);
  eq('get has updatedAt', typeof got.updatedAt, 'string');
  eq('get hides key hash', got.keyHash, undefined);

  r = await call(e, 'GET', '/r/zzzz2345');
  eq('unknown round 404', r.status, 404);
}

{
  const e = env();
  let r = await call(e, 'PUT', '/r/BAD!', { body: snap(), headers: { 'X-Edit-Key': KEY } });
  eq('bad id 404', r.status, 404);
  r = await call(e, 'PUT', '/r/abcd2345', { body: { v: 1 }, headers: { 'X-Edit-Key': KEY } });
  eq('missing players/scores 400', r.status, 400);
  r = await call(e, 'PUT', '/r/abcd2345', { body: 'x'.repeat(70000), headers: { 'X-Edit-Key': KEY } });
  eq('oversize body 413', r.status, 413);
  r = await call(e, 'PUT', '/r/abcd2345', { body: snap({ id: 'other234' }), headers: { 'X-Edit-Key': KEY } });
  eq('body id must match path', r.status, 400);
}

{
  const e = env();
  let r = await call(e, 'POST', '/feedback', { body: { type: 'bug', message: 'Back press wrong', roundId: 'abcd2345' } });
  eq('feedback with round', r.status, 200);
  const entry = JSON.parse([...e.FEEDBACK.m.values()][0].value);
  eq('feedback keeps roundId', entry.roundId, 'abcd2345');

  r = await call(e, 'POST', '/feedback', { body: { type: 'bug', message: 'with snapshot', round: snap() } });
  eq('feedback with round snapshot', r.status, 200);
  const withRound = [...e.FEEDBACK.m.values()].map(v => JSON.parse(v.value)).find(x => x.message === 'with snapshot');
  eq('feedback keeps round snapshot', withRound.round.scores, [[4]]);

  r = await call(e, 'POST', '/feedback', { body: {
    type: 'bug', message: 'press should be $0', roundId: 'abcd2345',
    marks: [{ match: 0, game: 'lowNet', line: 'Front Press 1', app: 20, marked: 0 }],
  } });
  eq('feedback with marks', r.status, 200);
  const withMarks = [...e.FEEDBACK.m.values()].map(v => JSON.parse(v.value)).find(x => x.message === 'press should be $0');
  eq('feedback keeps marks', withMarks.marks, [{ match: 0, game: 'lowNet', line: 'Front Press 1', app: 20, marked: 0 }]);

  r = await call(e, 'POST', '/feedback', { body: { type: 'bug', message: 'big', round: { players: [], scores: ['x'.repeat(70000)] } } });
  eq('oversize round 413', r.status, 413);

  r = await call(e, 'POST', '/feedback', { body: { type: 'bug', message: 'x', roundId: '../../etc' } });
  eq('bad roundId 400', r.status, 400);

  r = await call(e, 'GET', '/feedback');
  eq('feedback list locked', r.status, 401);
  r = await call(e, 'GET', '/feedback', { headers: { Authorization: 'Bearer wrong' } });
  eq('feedback list wrong token', r.status, 401);
  r = await call(e, 'GET', '/feedback', { headers: { Authorization: 'Bearer admin-secret-token' } });
  eq('feedback list with token', [r.status, (await r.json()).length], [200, 3]);

  const noToken = { ...env(), ADMIN_TOKEN: undefined };
  r = await call(noToken, 'GET', '/feedback', { headers: { Authorization: 'Bearer undefined' } });
  eq('feedback list closed without secret', r.status, 401);
}

{
  const e = env();
  e.ROUNDS.m.set('MAGOO-1221', { value: JSON.stringify({ players: [], scores: [] }) });
  let r = await call(e, 'GET', '/round/MAGOO-1221');
  eq('old code still readable', r.status, 200);
  r = await call(e, 'PUT', '/round/MAGOO-1221', { body: { players: [], scores: [] } });
  eq('old code no longer writable', r.status, 404);
}

if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
