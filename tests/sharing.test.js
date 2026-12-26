// Round links: ids, snapshots, link parsing, archive migration, viewer text.
// Run: node tests/sharing.test.js

const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function extractFn(name) {
  const start = appSrc.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  let i = appSrc.indexOf('{', start);
  let depth = 0;
  for (; i < appSrc.length; i++) {
    if (appSrc[i] === '{') depth++;
    else if (appSrc[i] === '}') {
      depth--;
      if (depth === 0) return appSrc.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

function extractConst(name) {
  const m = appSrc.match(new RegExp(`^const ${name} = .*;$`, 'm'));
  if (!m) throw new Error(`missing const ${name}`);
  return m[0];
}

let failed = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    failed++;
    console.error('FAIL', name, '\n  got ', got, '\n  want', want);
  } else {
    console.log('ok  ', name);
  }
}

eval([
  extractConst('RULES_VERSION'), extractConst('MONTHS'),
  ...['randomToken', 'newRoundIdentity', 'localDateString', 'roundHasScores', 'roundIsFinal',
    'buildRoundSnapshot', 'roundFingerprint', 'publicSnapshot', 'parseRoundInput', 'roundShareUrl',
    'snapshotToViewerState', 'migrateArchiveEntry', 'roundFromFile', 'formatRoundDate', 'timeAgo',
    'viewerBannerText', 'shareText', 'cleanText', 'sanitizeSnapshot'].map(extractFn),
].join('\n') + `
Object.assign(globalThis, { RULES_VERSION, randomToken, newRoundIdentity, localDateString, roundHasScores,
  roundIsFinal, buildRoundSnapshot, roundFingerprint, publicSnapshot, parseRoundInput, roundShareUrl,
  snapshotToViewerState, migrateArchiveEntry, roundFromFile, formatRoundDate, timeAgo, viewerBannerText, shareText,
  cleanText, sanitizeSnapshot });`);

const blank = (w) => Array.from({ length: 18 }, () => Array.from({ length: w }, () => null));
const players6 = ['Magoo', 'Greg', 'James', 'Gerry', 'Ali', 'Sang'].map((name, i) => ({ name, hcp: [7, 12, 10, 15, 11, 26][i] }));
const now = new Date(2026, 11, 20, 14, 31);

// ids
{
  const ids = new Set(Array.from({ length: 2000 }, () => randomToken(8)));
  eq('ids are unique', ids.size, 2000);
  eq('id alphabet matches worker', [...ids].every(id => /^[a-z2-7]{8}$/.test(id)), true);
  const ident = newRoundIdentity(now);
  eq('identity shape', [ident.id.length, ident.editKey.length, ident.startedAt], [8, 32, now.toISOString()]);
}

// scores
{
  const s = blank(6);
  eq('no scores', roundHasScores(s, 4), false);
  s[0][5] = 4;
  eq('scores outside active players ignored', roundHasScores(s, 4), false);
  s[0][0] = 5;
  eq('has scores', roundHasScores(s, 4), true);
  const full = blank(6).map(row => row.map((_, i) => (i < 4 ? 4 : null)));
  eq('final when every active player has 18', roundIsFinal(full, 4), true);
  full[17][3] = null;
  eq('not final with a missing score', roundIsFinal(full, 4), false);
}

// snapshot
{
  const scores = blank(6);
  scores[0] = [4, 5, 4, 6, null, null];
  const s = {
    gameType: 4, wheelA: '0', wheelB: '1', baseBet: 10, maxPresses: 0, players: players6, scores,
    round: { id: 'abcd2345', editKey: 'secret-key-secret-key-secret-key', startedAt: now.toISOString() },
    savedGroups: [{ players: players6 }], archivedRounds: [{ x: 1 }], activeTab: 'scorecard',
  };
  const snap = buildRoundSnapshot(s, { grand: 0, matches: [] }, now);
  eq('snapshot keeps active players only', snap.players.map(p => p.name), ['Magoo', 'Greg', 'James', 'Gerry']);
  eq('snapshot trims score rows', snap.scores[0], [4, 5, 4, 6]);
  eq('snapshot never carries the edit key', JSON.stringify(snap).includes('secret-key'), false);
  eq('snapshot leaves out saved groups and history', ['savedGroups', 'archivedRounds', 'activeTab'].some(k => k in snap), false);
  s.settlementMarks = { '0:lowNet:Front': { amount: 0 } };
  eq('snapshot leaves out settlement marks', 'settlementMarks' in buildRoundSnapshot(s, null, now), false);
  eq('snapshot ids and flags', [snap.id, snap.v, snap.final, snap.rulesVersion, snap.owner], ['abcd2345', 1, false, RULES_VERSION, 'Magoo']);
  eq('snapshot date is local', snap.date, '2026-12-20');
  const later = buildRoundSnapshot(s, { grand: 50, matches: [] }, new Date(now.getTime() + 60000));
  eq('fingerprint ignores time and totals', roundFingerprint(later), roundFingerprint(snap));
  s.scores[1][0] = 3;
  eq('fingerprint sees score changes', roundFingerprint(buildRoundSnapshot(s, null, now)) === roundFingerprint(snap), false);
  eq('public snapshot drops private fields', Object.keys(publicSnapshot({ a: 1, editKey: 'k', mine: true, needsUpload: true })), ['a']);
}

// links
{
  eq('full link', parseRoundInput('https://wheel.defensebuilders.com/?round=k7m2qx4p'), { kind: 'link', id: 'k7m2qx4p' });
  eq('other host link', parseRoundInput('https://waialae.defensebuilders.com/?round=K7M2QX4P'), { kind: 'link', id: 'k7m2qx4p' });
  eq('bare id', parseRoundInput('  k7m2qx4p '), { kind: 'link', id: 'k7m2qx4p' });
  eq('old code', parseRoundInput('magoo-1221'), { kind: 'legacy', code: 'MAGOO-1221' });
  eq('old link', parseRoundInput('https://wheel.defensebuilders.com?r=MAGOO-1221'), { kind: 'legacy', code: 'MAGOO-1221' });
  eq('uuid path is not a round', parseRoundInput('https://waialae.defensebuilders.com/0e6614ca-9260-4f15-8440-1e3f5659e2c2'), null);
  eq('junk', parseRoundInput('hello there'), null);
  eq('empty', parseRoundInput(''), null);
  eq('id with letters outside the alphabet', parseRoundInput('k7m2qx41'), null);
  eq('share url', roundShareUrl('k7m2qx4p', 'https://wheel.defensebuilders.com'), 'https://wheel.defensebuilders.com/?round=k7m2qx4p');
}

// viewer state
{
  const defaults = { gameType: 4, players: [], scores: [], activeMatch: 0, activeGame: 'lowNet', savedGroups: [{ a: 1 }] };
  const snap = {
    id: 'abcd2345', gameType: 6, wheelA: 0, wheelB: 1, baseBet: 10, maxPresses: 0,
    players: players6, scores: blank(6).map((row, h) => (h < 3 ? [4, 4, 4, 4, 4, 4] : row.slice())),
  };
  const v = snapshotToViewerState(snap, defaults);
  eq('viewer pads to six players', v.players.length, 6);
  eq('viewer rows are six wide', v.scores.every(r => r.length === 6), true);
  eq('viewer opens on last scored hole', v.currentHole, 3);
  eq('viewer has no history of its own', [v.savedGroups.length, v.archivedRounds.length, v.sharedRounds.length], [0, 0, 0]);
  const four = snapshotToViewerState({ ...snap, gameType: 4, players: players6.slice(0, 4), scores: blank(4) }, defaults);
  eq('viewer pads a 4-player round', [four.players[4].name, four.scores[0].length], ['Player 5', 6]);
}

// archive migration
{
  const old = {
    code: 'MAGOO-1221', date: '2026-12-20', players: players6.slice(0, 4), gameType: 4, wheelA: 0, wheelB: 1,
    baseBet: 10, maxPresses: 0, scores: blank(6), summary: { grand: 100, matches: [{ label: 'x', total: 100 }] },
  };
  const m = migrateArchiveEntry(old);
  eq('old archive becomes a snapshot', [m.v, m.id, m.mine, m.totals.grand, m.legacyCode, m.scores[0].length], [1, null, true, 100, 'MAGOO-1221', 4]);
  eq('migration is idempotent', migrateArchiveEntry(m), m);
}

// files
{
  eq('round file', roundFromFile({ kind: 'waialae-round', v: 1, round: { scores: [] } }).kind, 'round');
  eq('whole-phone backup', roundFromFile({ players: [], scores: [] }).kind, 'backup');
  eq('not a round', roundFromFile({ hello: 1 }), null);
}

// banner and share text
{
  const at = new Date('2026-12-20T14:40:00Z');
  eq('date label', formatRoundDate('2026-12-20'), 'Dec 20');
  eq('minutes ago', timeAgo('2026-12-20T14:38:00Z', at), '2 min ago');
  eq('just now', timeAgo('2026-12-20T14:39:40Z', at), 'just now');
  eq('hours ago', timeAgo('2026-12-20T11:40:00Z', at), '3 hr ago');
  const live = { owner: 'Magoo', final: false, updatedAt: '2026-12-20T14:38:00Z', date: '2026-12-20', rulesVersion: RULES_VERSION };
  eq('live banner', viewerBannerText(live, at, RULES_VERSION), "Magoo's round · Live · updated 2 min ago");
  eq('final banner', viewerBannerText({ ...live, final: true }, at, RULES_VERSION), "Magoo's round · Final · Dec 20");
  eq('older rules note', viewerBannerText({ ...live, final: true, rulesVersion: '2026-01-01' }, at, RULES_VERSION), "Magoo's round · Final · Dec 20 · older rules");

  const base = { players: players6.slice(0, 4), final: true };
  eq('share text live', shareText({ ...base, final: false }), 'Waialae round, live: Magoo, Greg, James, Gerry');
  eq('share text final win', shareText({ ...base, totals: { matches: [{ label: 'Magoo + Greg vs James + Gerry', total: 100 }] } }),
    'Waialae round, final: Magoo + Greg collect $100');
  eq('share text final loss', shareText({ ...base, totals: { matches: [{ label: 'Magoo + Greg vs James + Gerry', total: -30 }] } }),
    'Waialae round, final: Magoo + Greg owe $30');
  eq('share text several matches', shareText({ ...base, totals: { matches: [{}, {}, {}] } }), 'Waialae round, final: Magoo, Greg, James, Gerry');
}

// Rounds from links and files are untrusted.
{
  const evil = {
    v: 1, id: 'abcd2345', owner: '<img src=x onerror=alert(1)>', date: '2026-12-20"><script>',
    gameType: 9, wheelA: '7', wheelB: 'x', baseBet: '10; drop', maxPresses: -3, final: 'yes', updatedAt: '<b>',
    rulesVersion: '<x>', extra: '<script>',
    players: [{ name: 'Mag<script>oo', hcp: '7' }, { name: 'A'.repeat(200), hcp: 999 }, { name: 5, hcp: null }, { name: 'Gerry', hcp: 12 }],
    scores: Array.from({ length: 20 }, () => ['4', '<b>', 99, 5, 6]),
    totals: { grand: '1e9', matches: [{ label: '<img>', total: '50' }] },
  };
  const s = sanitizeSnapshot(evil);
  const text = JSON.stringify(s);
  const strings = [];
  (function walk(v) { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(s);
  eq('no markup characters survive', strings.some(x => /[<>"`]/.test(x)), false);
  eq('apostrophes and ampersands kept', sanitizeSnapshot({ players: [{ name: "O'Brien & Son" }] }).players[0].name, "O'Brien & Son");
  eq('unknown game type falls back to 4', s.gameType, 4);
  eq('players capped to game type', s.players.length, 4);
  eq('names cleaned and capped', [s.players[0].name, s.players[1].name.length, s.players[2].name], ['Magscriptoo', 24, 'Player 3']);
  eq('handicaps are numbers in range', s.players.map(p => p.hcp), [7, 54, 0, 12]);
  eq('18 holes, numeric scores only', [s.scores.length, s.scores[0]], [18, [4, null, null, 5]]);
  eq('a numpad zero survives', sanitizeSnapshot({ scores: [[0, 4, 4, 4]] }).scores[0][0], 0);
  eq('wheel players in range', [s.wheelA, s.wheelB], [0, 1]);
  eq('stake and press limit sane', [s.baseBet, s.maxPresses], [10, 0]);
  eq('bad date dropped', s.date, '');
  eq('unknown fields dropped', 'extra' in s, false);
  eq('id must look like an id', sanitizeSnapshot({ ...evil, id: '../x' }).id, null);
  eq('totals numeric', [s.totals.grand, s.totals.matches[0].total, s.totals.matches[0].label], [1000000000, 50, 'img']);
  eq('final comes from the scores, not the sender', s.final, false);
  const good = sanitizeSnapshot({ id: 'abcd2345', gameType: 6, wheelA: 0, wheelB: 1, baseBet: 20, maxPresses: 2, date: '2026-12-20',
    owner: 'Magoo', players: players6, scores: blank(6), updatedAt: '2026-12-20T14:38:00.000Z', final: false });
  eq('clean round passes unchanged', [good.players.map(p => p.name).join(), good.baseBet, good.maxPresses, good.date, good.updatedAt],
    ['Magoo,Greg,James,Gerry,Ali,Sang', 20, 2, '2026-12-20', '2026-12-20T14:38:00.000Z']);
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
