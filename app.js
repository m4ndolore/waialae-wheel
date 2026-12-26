// ── Waialae Game Bet Tracker v2 ───────────────────────────────────
// All game logic preserved from original. UI rebuilt for mobile-first tabs.

const HOLES = [...Array(18)].map((_, i) => i + 1);
const WAIALAE_HCP = [13,11,5,17,1,9,3,7,15,14,10,6,12,8,2,18,4,16];
// Waialae CC par: front 36, back 34, total 70
const WAIALAE_PAR = [4,4,4,4,4,4,3,4,5,4,3,4,3,4,4,4,4,4];

const blankScores = (n) => Array.from({length:18}, () => Array.from({length:n}, () => null));

const defaultState = {
  gameType: 4,
  players: [
    {name:'Magoo', hcp:7},
    {name:'Ali', hcp:11},
    {name:'Gary', hcp:14},
    {name:'Sang', hcp:26},
    {name:'Player 5', hcp:18},
    {name:'Player 6', hcp:18}
  ],
  wheelA: 0,
  wheelB: 1,
  baseBet: 10,
  currentHole: 1,
  activeMatch: 0,
  activeGame: 'lowNet',
  activeTab: 'setup',
  maxPresses: 0,
  pressRules: {
    frontDouble: { mode: 'each', front9: false, hole9: true, back9: false, hole18: true },
    backDouble:  { mode: 'each', back9: false, hole18: true },
    frontErase:  { front9: true, hole9: true, back9: true, hole18: false },
    backErase:   { back9: true, hole18: false }
  },
  scores: blankScores(6),
  savedGroups: [],
  scorecardOpen: false,
  settlementMarks: {}
};

let state = JSON.parse(localStorage.getItem('waialaeWheelTrackerV2') || 'null') || structuredClone(defaultState);
// Ensure new fields exist on old saved state
if (!state.activeTab) state.activeTab = 'setup';
if (!state.savedGroups) state.savedGroups = [];
if (state.hcpLocked === undefined) state.hcpLocked = false;
if (state.maxPresses === undefined) state.maxPresses = 0;
if (!state.pressRules) state.pressRules = structuredClone(defaultState.pressRules);
if (state.scorecardOpen === undefined) state.scorecardOpen = false;

function ensureRoster() {
  while (state.players.length < 6) {
    state.players.push({ name: `Player ${state.players.length + 1}`, hcp: 18 });
  }
  const width = Math.max(6, state.players.length);
  if (!Array.isArray(state.scores) || state.scores.length !== 18) {
    state.scores = blankScores(width);
    return;
  }
  state.scores.forEach(row => {
    if (!Array.isArray(row)) return;
    while (row.length < width) row.push(null);
  });
}
ensureRoster();
ensureRoundFields(state);

function syncViewportHeight() {
  document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`);
}

syncViewportHeight();
window.addEventListener('resize', syncViewportHeight);
window.addEventListener('orientationchange', syncViewportHeight);
window.addEventListener('pageshow', syncViewportHeight);

// ── Persistence: localStorage + IndexedDB backup ─────────────────

const DB_NAME = 'waialaeWheel';
const DB_STORE = 'state';
const DB_KEY = 'current';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function saveToIDB(data) {
  openDB().then(db => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(data, DB_KEY);
  }).catch(() => {}); // silent fallback
}

function loadFromIDB() {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(DB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }).catch(() => null);
}

function save() {
  const json = JSON.stringify(state);
  localStorage.setItem('waialaeWheelTrackerV2', json);
  saveToIDB(json);
}

// On load: if localStorage was wiped but IDB survived, restore from IDB
(async function restoreIfNeeded() {
  const lsData = localStorage.getItem('waialaeWheelTrackerV2');
  if (!lsData || lsData === 'null') {
    const idbData = await loadFromIDB();
    if (idbData) {
      localStorage.setItem('waialaeWheelTrackerV2', idbData);
      state = JSON.parse(idbData);
      if (!state.activeTab) state.activeTab = 'setup';
      if (!state.savedGroups) state.savedGroups = [];
      if (!state.pressRules) state.pressRules = structuredClone(defaultState.pressRules);
      if (state.scorecardOpen === undefined) state.scorecardOpen = false;
      ensureRoster();
      ensureRoundFields(state);
      switchTab(state.activeTab);
    }
  }
})();

function exportState() {
  const blob = new Blob([JSON.stringify(state, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `waialae-backup-${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Replaces everything on this phone. A round file opens read-only instead.
function importState(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      const found = roundFromFile(imported);
      if (found?.kind === 'round') { openRoundFile(file); return; }
      if (found?.kind !== 'backup') { alert('That file is not a backup.'); return; }
      if (!confirm('Replace every round and setting on this phone with this backup?')) return;
      state = imported;
      state.players.forEach((p, i) => { p.name = cleanText(p.name, 24) || `Player ${i + 1}`; });
      if (!state.activeTab) state.activeTab = 'setup';
      if (!state.savedGroups) state.savedGroups = [];
      if (state.scorecardOpen === undefined) state.scorecardOpen = false;
      ensureRoster();
      ensureRoundFields(state);
      save();
      switchTab(state.activeTab);
    } catch (_) { alert('Invalid backup file.'); }
  };
  reader.readAsText(file);
}
function activePlayers() { return state.players.slice(0, +state.gameType); }
function pname(i) { return state.players[i]?.name || `Player ${i+1}`; }

// ── Golfer Database (localStorage) ───────────────────────────────

const GOLFER_DB_KEY = 'waialaeGolferDB';

function loadGolferDB() {
  try { return JSON.parse(localStorage.getItem(GOLFER_DB_KEY)) || {}; }
  catch { return {}; }
}

function saveGolfer(name, hcp) {
  if (!name || name.startsWith('Player ')) return;
  const db = loadGolferDB();
  db[name.toLowerCase()] = { name, hcp };
  localStorage.setItem(GOLFER_DB_KEY, JSON.stringify(db));
}

function lookupGolfer(name) {
  if (!name) return null;
  const db = loadGolferDB();
  return db[name.toLowerCase()] || null;
}

// ── Game Logic (unchanged) ────────────────────────────────────────

function holeDots(diff, holeHcp) {
  const d = Math.max(0, +diff || 0);
  const full = Math.floor(d / 18);
  const rem = d % 18;
  return full + (rem >= holeHcp ? 1 : 0);
}

function dotOnHole(playerIndex, hole) {
  const players = activePlayers();
  const low = Math.min(...players.map(p => +p.hcp || 0));
  const diff = Math.max(0, (+state.players[playerIndex].hcp || 0) - low);
  return holeDots(diff, WAIALAE_HCP[hole - 1]);
}

function playerRoundTotals(scores, playerIndex, dotsByHole) {
  let gross = 0, netSum = 0, any = false;
  for (let h = 0; h < 18; h++) {
    const g = scores[h]?.[playerIndex];
    if (g === null || g === '' || g === undefined) continue;
    any = true;
    const gv = +g;
    gross += gv;
    netSum += gv - (dotsByHole[h] || 0);
  }
  return any ? { gross, net: netSum } : null;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function scorecardHoleCell(g, d) {
  const has = !(g === null || g === '' || g === undefined);
  const dotCls = d === 0 ? '' : d >= 2 ? ' card-dots-2' : ' card-dots-1';
  const dotsHtml = d > 0 ? `<span class="card-dots${dotCls}" aria-label="${d} stroke${d === 1 ? '' : 's'}"></span>` : '';
  const grossHtml = has ? `<span class="card-gross">${+g}</span>` : '';
  return `<td class="card-hole">${grossHtml}${dotsHtml}</td>`;
}

function buildScorecardHTML(players, scores, si) {
  const n = players.length;
  const hcps = players.map(p => +p.hcp || 0);
  const allDots = hcps.map(h => si.map(idx => holeDots(h, idx)));

  let holeHeads = '';
  for (let h = 1; h <= 18; h++) {
    holeHeads += `<th class="card-col-hole"><span class="card-hole-n">${h}</span><span class="card-si">${si[h - 1]}</span></th>`;
  }

  let landRows = '';
  for (let i = 0; i < n; i++) {
    const dotsByHole = allDots[i];
    const tot = playerRoundTotals(scores, i, dotsByHole);
    let cells = '';
    for (let h = 0; h < 18; h++) cells += scorecardHoleCell(scores[h]?.[i], dotsByHole[h]);
    const total = tot ? `${tot.gross}/${tot.net}` : '—';
    landRows += `<tr><th class="card-name">${escapeHtml(players[i].name)}</th><th class="card-hcp">${hcps[i]}</th>${cells}<td class="card-total">${total}</td></tr>`;
  }

  const land = `<table class="trad-card"><thead><tr><th class="card-name">Player</th><th class="card-hcp">HCP</th>${holeHeads}<th class="card-total">Total</th></tr></thead><tbody>${landRows}</tbody></table>`;

  let portHeads = '<th class="card-corner">Hole</th><th class="card-si-head">SI</th>';
  for (let i = 0; i < n; i++) {
    portHeads += `<th class="card-player">${escapeHtml(players[i].name)}<span class="card-hcp">${hcps[i]}</span></th>`;
  }
  let portRows = '';
  for (let h = 0; h < 18; h++) {
    let cells = '';
    for (let i = 0; i < n; i++) cells += scorecardHoleCell(scores[h]?.[i], allDots[i][h]);
    portRows += `<tr><th class="card-hole-n" scope="row">${h + 1}</th><th class="card-si-cell">${si[h]}</th>${cells}</tr>`;
  }
  let totCells = '';
  for (let i = 0; i < n; i++) {
    const tot = playerRoundTotals(scores, i, allDots[i]);
    totCells += `<td class="card-total">${tot ? `${tot.gross}/${tot.net}` : '—'}</td>`;
  }
  portRows += `<tr class="card-total-row"><th class="card-corner" colspan="2">Total</th>${totCells}</tr>`;
  const port = `<table class="trad-card trad-card-p"><thead><tr>${portHeads}</tr></thead><tbody>${portRows}</tbody></table>`;

  return `<div class="trad-card-landscape">${land}</div><div class="trad-card-portrait">${port}</div>`;
}

function net(playerIndex, hidx) {
  const g = state.scores[hidx]?.[playerIndex];
  if (g === null || g === '' || g === undefined) return null;
  return +g - dotOnHole(playerIndex, hidx + 1);
}

function matchupsFor(n, names, wheelA, wheelB) {
  const name = i => names[i] || `Player ${i + 1}`;
  if (n === 4) {
    return [{
      pairing: 'A vs B',
      label: `${name(0)} + ${name(1)} vs ${name(2)} + ${name(3)}`,
      teamA: [0, 1], teamB: [2, 3]
    }];
  }
  if (n === 6) {
    return [
      { pairing: 'A vs B', teamA: [0, 1], teamB: [2, 3] },
      { pairing: 'A vs C', teamA: [0, 1], teamB: [4, 5] },
      { pairing: 'B vs C', teamA: [2, 3], teamB: [4, 5] }
    ].map(m => ({
      ...m,
      label: `${name(m.teamA[0])} + ${name(m.teamA[1])} vs ${name(m.teamB[0])} + ${name(m.teamB[1])}`
    }));
  }
  const wa = +wheelA, wb = +wheelB;
  const others = [0, 1, 2, 3, 4].filter(i => i !== wa && i !== wb);
  const pairs = [[others[0], others[1]], [others[0], others[2]], [others[1], others[2]]];
  return pairs.map(pair => ({
    pairing: 'Wheel',
    label: `${name(wa)} + ${name(wb)} vs ${name(pair[0])} + ${name(pair[1])}`,
    teamA: [wa, wb], teamB: pair
  }));
}

// Match titles use player names; initials when the names are too long for one line.
const MATCH_TITLE_MAX = 30;
function nameInitials(name) {
  return String(name).trim().split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('');
}
function matchInitials(m, names) {
  const team = t => t.map(i => nameInitials(names[i] || `P${i + 1}`)).join('');
  return `${team(m.teamA)} vs ${team(m.teamB)}`;
}
function matchTitle(m, names) {
  return m.label.length <= MATCH_TITLE_MAX ? m.label : matchInitials(m, names);
}

function getMatchups() {
  return matchupsFor(+state.gameType, state.players.map(p => p.name), state.wheelA, state.wheelB);
}

function playerSignedAmounts(matchTotals, matchups) {
  const idx = matchups.flatMap(m => [...m.teamA, ...m.teamB]);
  const n = idx.length ? Math.max(...idx) + 1 : 0;
  const out = Array(n).fill(0);
  matchups.forEach((m, i) => {
    const t = +matchTotals[i] || 0;
    m.teamA.forEach(p => { out[p] += t; });
    m.teamB.forEach(p => { out[p] -= t; });
  });
  return out;
}

function matchSettledTotal(matchIndex) {
  let t = 0;
  ['lowNet', 'aggregate'].forEach(game => {
    t += buildLines(game, matchIndex).filter(l => l.final).reduce((s, l) => s + (l.final.amount || 0), 0);
  });
  return t;
}

function resultForHole(hidx, game, matchIndex) {
  const m = getMatchups()[matchIndex];
  if (!m) return null;
  const an = m.teamA.map(i => net(i, hidx));
  const bn = m.teamB.map(i => net(i, hidx));
  if ([...an, ...bn].some(v => v === null)) return null;
  if (game === 'lowNet') {
    const a = Math.min(...an), b = Math.min(...bn);
    return a < b ? 1 : b < a ? -1 : 0;
  }
  const aa = an[0] + an[1], bb = bn[0] + bn[1];
  return aa < bb ? 1 : bb < aa ? -1 : 0;
}

function st(v) { return v === 0 ? 'AS' : v > 0 ? `${v}UP` : `${Math.abs(v)}DN`; }

function settlementLineCopy(line) {
  const endVal = line.kind !== 'adjustment' && line.status && line.end != null
    ? line.status[line.end]
    : undefined;
  const standing = endVal === undefined ? '' : st(endVal);
  const note = line.note ? ` (${line.note})` : '';
  const left = `${line.name}${standing ? ' ' + standing : ''}${note}`;
  const amt = line.final ? line.final.amount : 0;
  let right;
  if (amt) right = (amt > 0 ? '+' : '') + '$' + amt;
  else if (line.kind === 'adjustment') right = line.final ? line.final.state : '';
  else if (!line.final || line.final.state === 'settled' || line.final.state === 'pushed at 18' || line.final.state === 'pushed at 9') right = 'Push';
  else right = line.final.state;
  return { left, right };
}

function settlementWhy(line) {
  if (!line || !line.final) return '';
  const name = line.name || '';
  const amount = line.final.amount || 0;
  if (line.kind === 'adjustment') return 'Back nine cannot reverse the winner';
  if (name === 'Overall') {
    if (amount > 0) return 'Won the 18';
    if (amount < 0) return 'Lost the 18';
    return 'Tied the 18';
  }
  if (line.kind === 'main') {
    if (amount > 0) return 'Won this nine';
    if (amount < 0) return 'Lost this nine';
    return 'Tied this nine';
  }
  const s = line.final.state;
  if (s === 'pushed at 9') return 'Tied at 9. Closed.';
  if (s === 'pushed at 18') return 'Tied at 18. Closed.';
  if (s === 'erased at 9') return 'Lost 9. Off the card.';
  if (s === 'erased at 18') return 'Lost 18. Off the card.';
  if (s === 'erased (lost back)') return 'Lost the back. Press is dead.';
  if (s === 'doubled at 18') {
    return (line.note || '').includes('doubled at 9') ? 'Doubled at 9 and at 18' : 'Doubled at 18';
  }
  if (s === 'paid at 18') {
    return line.carried || (line.note || '').includes('carried')
      ? 'Carried from the front. Pays as-is.'
      : 'Pays at face';
  }
  if (s === 'doubled at 9') return 'Doubled at 9';
  return '';
}

function settlementLineKey(matchIndex, game, lineName) {
  return `${matchIndex}:${game}:${lineName}`;
}

function setSettlementMark(marks, key, amount) {
  const next = { ...(marks || {}) };
  if (amount === null || amount === undefined) {
    delete next[key];
    return next;
  }
  next[key] = { amount };
  return next;
}

function receiptTotal(lines, marks, matchIndex, game) {
  return (lines || []).reduce((sum, line) => {
    const app = line.final ? (line.final.amount || 0) : 0;
    const mark = marks && marks[settlementLineKey(matchIndex, game, line.name)];
    return sum + (mark ? mark.amount : app);
  }, 0);
}

function settlementMarksPayload(marks, matchData) {
  const out = [];
  (matchData || []).forEach(md => {
    ['lowNet', 'aggregate'].forEach(game => {
      const lines = md.games?.[game]?.lines || [];
      lines.forEach(line => {
        const key = settlementLineKey(md.index, game, line.name);
        const mark = marks && marks[key];
        if (!mark) return;
        out.push({
          match: md.index,
          game,
          line: line.name,
          app: line.final ? (line.final.amount || 0) : 0,
          marked: mark.amount,
          why: settlementWhy(line),
        });
      });
    });
  });
  return out;
}

function runSegment(game, matchIndex, name, start, end, value, pressable) {
  const lines = [], active = [];
  let pending = [], count = 0;
  const maxPresses = state.maxPresses ?? 0; // 0 = unlimited
  const main = {name, kind:'main', start, end, value, status:{}, final:null, hasPressed:false};
  lines.push(main); active.push(main);
  for (let h = start; h <= end; h++) {
    pending.filter(x => x.h === h).forEach(() => {
      if (maxPresses > 0 && count >= maxPresses) return; // cap reached
      count++;
      const pr = {name:`${name} Press ${count}`, kind:'press', start:h, end, value:state.baseBet, status:{}, final:null, note:'', hasPressed:false};
      lines.push(pr); active.push(pr);
    });
    const r = resultForHole(h-1, game, matchIndex);
    if (r === null) continue;
    active.forEach(line => {
      if (h < line.start || h > line.end) return;
      let prev = 0;
      if (h > line.start) {
        // Walk back to find the most recent hole with a stored status,
        // in case intermediate holes were skipped (no scores entered).
        for (let p = h - 1; p >= line.start; p--) {
          if (line.status[p] !== undefined) { prev = line.status[p]; break; }
        }
      }
      line.status[h] = prev + r;
    });
    if (pressable) {
      active.forEach(line => {
        // Each line can spawn at most one child press, ever.
        // Either team going 2 down triggers it (status <= -2 or >= 2).
        if (!line.hasPressed && line.status[h] !== undefined && (line.status[h] <= -2 || line.status[h] >= 2) && h < end) {
          line.hasPressed = true;
          pending.push({h: h+1, from: line.name});
        }
      });
    }
  }
  return lines;
}

// Master spec v1.0 (12 Dec 2026), press settlement revised by Magoo 22 Dec 2026.
// Keep in sync with tests/settlement.test.js.
// Newly originated presses at a closing hole (9 or 18). Standings use one fixed
// perspective (+ = team A). Winning the closing hole cancels the other team's
// winning presses; the winner's presses matched against them pay face value and
// the unmatched ones double. If the winner lost the main, the doubling bonus is
// limited to one main bet. A tied closing hole pays face value when the press
// winner won or tied the main.
function settleClosingPresses(main, close, presses, stake) {
  const out = presses.map(p => ({ w: Math.sign(p), amount: 0, value: stake, outcome: p === 0 ? 'push' : 'erased' }));
  if (close === 0) {
    out.forEach(o => {
      if (o.w !== 0 && o.w * main >= 0) Object.assign(o, { amount: o.w * stake, outcome: 'paid' });
    });
    return out;
  }
  const w = Math.sign(close);
  const cancelled = out.filter(o => o.w === -w).length;
  let matched = 0;
  let bonus = w * main < 0 ? stake : Infinity;
  out.forEach(o => {
    if (o.w !== w) return;
    if (matched < cancelled) {
      matched++;
      Object.assign(o, { amount: w * stake, outcome: 'paid' });
    } else if (bonus >= stake) {
      bonus -= stake;
      Object.assign(o, { amount: w * 2 * stake, value: 2 * stake, outcome: 'doubled' });
    } else {
      Object.assign(o, { amount: w * stake, outcome: 'paid' });
    }
  });
  return out;
}

function pressOutCap(secondMain, secondPayout, backPressPayouts) {
  if (!secondMain) return 0;
  const group = secondPayout + backPressPayouts;
  if (group * secondMain < 0) return -group;
  return 0;
}

// Carried front presses: lose the back main → dead. Win or tie the back,
// then win 18 → double the carried value; otherwise retain.
function carryFrontPresses(presses, firstMain, h9, secondMain, h18, stake) {
  return settleClosingPresses(firstMain, h9, presses, stake).map(q => {
    if (q.outcome === 'push' || q.outcome === 'erased') return { amount: 0, carried: false };
    if (secondMain === undefined || secondMain === null) return { amount: null, carried: true };
    if (q.w * secondMain < 0) return { amount: 0, carried: true };
    if (h18 === undefined || h18 === null) return { amount: null, carried: true };
    return { amount: q.w * (q.w * h18 > 0 ? 2 * q.value : q.value), carried: true };
  });
}

function settleGame(input) {
  const { firstMain, h9, secondMain, h18, frontPresses, backPresses, stake } = input;
  const first = Math.sign(firstMain) * stake;
  const second = Math.sign(secondMain) * stake;
  const overall = Math.sign(firstMain + secondMain) * 2 * stake;
  const carried = carryFrontPresses(frontPresses, firstMain, h9, secondMain, h18, stake).map(p => p.amount);
  const neu = settleClosingPresses(secondMain, h18, backPresses, stake).map(p => p.amount);
  const newSum = neu.reduce((a, b) => a + b, 0);
  const cap = pressOutCap(secondMain, second, newSum);
  const total = first + carried.reduce((a, b) => a + b, 0) + second + newSum + cap + overall;
  return { first, second, overall, carried, neu, cap, total };
}

function parseStandingToken(tok) {
  const t = String(tok || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!t) return null;
  if (t === 'AS' || t === 'EVEN' || t === '0' || t === 'E') return 0;
  let m = t.match(/^(\d+)(UP|DN)$/);
  if (m) return m[2] === 'UP' ? +m[1] : -m[1];
  m = t.match(/^([+-]\d+)$/);
  if (m) return +m[1];
  return null;
}

function parseStandingList(s) {
  const raw = String(s || '').trim();
  if (!raw) return { error: 'Enter how the nine stands (2UP, AS, 2DN).' };
  const parts = raw.split(/[,/;]+/).map(x => x.trim()).filter(Boolean);
  const vals = parts.map(parseStandingToken);
  if (!vals.length || vals.some(v => v === null)) {
    return { error: 'Use 2UP, AS, or 2DN.' };
  }
  return { main: vals[0], presses: vals.slice(1) };
}

function parseClose(s) {
  const t = String(s || '').trim().toUpperCase();
  if (t === 'W' || t === 'WIN') return 1;
  if (t === 'T' || t === 'TIE' || t === 'AS' || t === 'P' || t === 'PUSH') return 0;
  if (t === 'L' || t === 'LOSS' || t === 'LOSE') return -1;
  return null;
}

function buildLines(game, matchIndex) {
  const stake = state.baseBet;
  const front = runSegment(game, matchIndex, 'Front', 1, 9, stake, true);
  const back = runSegment(game, matchIndex, 'Back', 10, 18, stake, true);
  const overall = runSegment(game, matchIndex, 'Overall', 1, 18, stake * 2, false);

  const frontMain = front.find(l => l.kind === 'main');
  const backMain = back.find(l => l.kind === 'main');
  const firstMain = frontMain?.status[9];
  const secondMain = backMain?.status[18];
  const h9 = resultForHole(8, game, matchIndex);
  const h18 = resultForHole(17, game, matchIndex);

  // First-nine presses settle together at hole 9, then the survivors carry.
  const frontPressLines = front.filter(l => l.kind === 'press');
  if (h9 !== null) {
    const q = settleClosingPresses(firstMain ?? 0, h9, frontPressLines.map(l => l.status[9] ?? 0), stake);
    frontPressLines.forEach((line, i) => {
      const o = q[i];
      if (o.outcome === 'push') { line.final = {state: 'pushed at 9', amount: 0}; return; }
      if (o.outcome === 'erased') { line.final = {state: 'erased at 9', amount: 0}; return; }
      line.carried = true;
      line.pressWinnerSign = o.w;
      line.carriedValue = o.value;
      line.value = o.value;
      line.note = o.outcome === 'doubled' ? 'doubled at 9' : 'carried at 9';
    });
  }

  // Carried first-nine presses: lose the back main → dead.
  // Win or tie the back, then win 18 → double, else retain. Lose 18 still pays.
  front.forEach(line => {
    if (line.kind !== 'press' || line.final || !line.carried) return;
    if (secondMain === undefined) return;

    const w = line.pressWinnerSign;
    if (w * secondMain < 0) {
      line.final = {state: 'erased (lost back)', amount: 0};
      return;
    }
    if (h18 === null) return;

    if (w * h18 > 0) {
      line.value = 2 * line.carriedValue;
      line.note = (line.note ? line.note + ', ' : '') + 'doubled at 18';
      line.final = {state: 'doubled at 18', amount: w * line.value};
    } else {
      line.final = {state: 'paid at 18', amount: w * line.carriedValue};
    }
  });

  // New second-nine presses settle together at hole 18.
  const backPressLines = back.filter(l => l.kind === 'press' && !l.final);
  if (secondMain !== undefined && h18 !== null) {
    const q = settleClosingPresses(secondMain, h18, backPressLines.map(l => l.status[18] ?? 0), stake);
    backPressLines.forEach((line, i) => {
      const o = q[i];
      if (o.outcome === 'push') { line.final = {state: 'pushed at 18', amount: 0}; return; }
      if (o.outcome === 'erased') { line.final = {state: 'erased at 18', amount: 0}; return; }
      line.value = o.value;
      line.note = o.outcome === 'doubled' ? 'doubled at 18' : 'paid at 18';
      line.final = {state: line.note, amount: o.amount};
    });
  }

  [...front, ...back, ...overall].forEach(line => {
    if (line.kind !== 'main') return;
    const fs = line.status[line.end];
    if (fs === undefined) return;
    line.final = {state:'settled', amount: fs > 0 ? line.value : fs < 0 ? -line.value : 0};
  });

  const lines = [...front, ...back, ...overall];

  // No press-out: second main + new back presses cannot reverse the main winner.
  // Cap is a visible adjustment; carried front presses and overall are uncapped.
  const unsettledBackPress = back.some(l => l.kind === 'press' && !l.final);
  if (backMain?.final && secondMain !== undefined && !unsettledBackPress) {
    const secondPayout = backMain.final.amount || 0;
    const backPressPayouts = back
      .filter(l => l.kind === 'press' && l.final)
      .reduce((s, l) => s + (l.final.amount || 0), 0);
    const cap = pressOutCap(secondMain, secondPayout, backPressPayouts);
    if (cap) {
      lines.push({
        name: 'Press-out cap',
        kind: 'adjustment',
        start: 18,
        end: 18,
        value: 0,
        status: {},
        final: {state: 'no press-out', amount: cap},
        note: 'second nine cannot reverse the main'
      });
    }
  }

  return lines;
}

// ── Tab Navigation ────────────────────────────────────────────────

function switchTab(tab) {
  if (typeof closeNumpad === 'function') closeNumpad();
  if (typeof closeScorecard === 'function') closeScorecard();
  state.activeTab = tab;
  save();
  document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
  document.getElementById(`tab-${tab}`).classList.remove('hidden');
  document.querySelectorAll('.nav-tab').forEach(el => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });
  // Render the active tab
  if (tab === 'setup') renderSetup();
  else if (tab === 'scorecard') renderScorecard();
  else if (tab === 'matches') renderMatches();
  else if (tab === 'detail') renderDetail();
  else if (tab === 'settlement') renderSettlement();
}

document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ── Setup Tab ─────────────────────────────────────────────────────

function renderSetup() {
  renderSavedGroups();
  renderGameTypePills();
  renderPlayerCards();
  renderBetStepper();
  renderPressLimit();
  renderPastRounds();
}

function renderSavedGroups() {
  const container = document.getElementById('savedGroups');
  let html = '';
  state.savedGroups.forEach((g, i) => {
    const names = g.players.slice(0, g.gameType).map(p => p.name.slice(0,3)).join(' / ');
    html += `<button class="group-chip" data-index="${i}">${names}</button>`;
  });
  html += `<button class="group-chip group-chip-add" id="saveGroup">+ Save</button>`;
  container.innerHTML = html;

  container.querySelectorAll('.group-chip[data-index]').forEach(chip => {
    chip.addEventListener('click', () => {
      const g = state.savedGroups[+chip.dataset.index];
      state.gameType = g.gameType;
      state.players = structuredClone(g.players);
      state.wheelA = g.wheelA;
      state.wheelB = g.wheelB;
      state.baseBet = g.baseBet;
      save(); renderSetup();
    });
    let holdTimer;
    chip.addEventListener('touchstart', (e) => {
      holdTimer = setTimeout(() => {
        if (confirm('Delete this saved group?')) {
          state.savedGroups.splice(+chip.dataset.index, 1);
          save(); renderSavedGroups();
        }
      }, 600);
    }, {passive: true});
    chip.addEventListener('touchend', () => clearTimeout(holdTimer));
    chip.addEventListener('touchmove', () => clearTimeout(holdTimer));
  });

  document.getElementById('saveGroup')?.addEventListener('click', () => {
    state.savedGroups.push({
      players: structuredClone(state.players),
      gameType: state.gameType,
      wheelA: state.wheelA,
      wheelB: state.wheelB,
      baseBet: state.baseBet
    });
    save(); renderSavedGroups();
  });
}

function renderGameTypePills() {
  const pills = document.querySelectorAll('#gameTypePills .pill');
  pills.forEach(p => {
    p.classList.toggle('active', +p.dataset.value === +state.gameType);
    p.onclick = () => {
      state.gameType = +p.dataset.value;
      if (state.gameType === 4) { state.activeMatch = 0; }
      if (state.gameType === 5 && state.wheelB === state.wheelA) { state.wheelB = (state.wheelA + 1) % 5; }
      if (state.activeMatch >= getMatchups().length) state.activeMatch = 0;
      ensureRoster();
      save(); renderSetup();
    };
  });
}

function renderHcpLock() {
  const btn = document.getElementById('hcpLockBtn');
  btn.textContent = state.hcpLocked ? '\u{1F512}' : '\u{1F513}';
  btn.classList.toggle('locked', state.hcpLocked);
  btn.onclick = () => { state.hcpLocked = !state.hcpLocked; save(); renderHcpLock(); renderPlayerCards(); };
}

function renderPlayerCards() {
  renderHcpLock();
  const container = document.getElementById('playerCards');
  const n = +state.gameType;
  let html = '';
  for (let i = 0; i < n; i++) {
    if ((n === 4 || n === 6) && i === 0) html += `<div class="team-divider">Team A</div>`;
    if ((n === 4 || n === 6) && i === 2) html += `<div class="team-divider">Team B</div>`;
    if (n === 6 && i === 4) html += `<div class="team-divider">Team C</div>`;
    const isWheel = (n === 5) && (i === +state.wheelA || i === +state.wheelB);
    html += `
      <div class="player-card">
        ${n === 5 ? `<div class="player-crown ${isWheel ? 'active' : ''}" data-player="${i}" title="Wheel player">&#9813;</div>` : ''}
        <input class="player-name" type="text" value="${state.players[i].name}" data-player="${i}" autocomplete="off" autocorrect="off">
        <div class="hcp-input-wrap ${state.hcpLocked ? 'disabled' : ''}">
          <input class="hcp-input" type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="54" value="${state.players[i].hcp}" data-player="${i}" ${state.hcpLocked ? 'disabled' : ''}>
        </div>
      </div>`;
  }
  container.innerHTML = html;

  container.querySelectorAll('.player-name').forEach(input => {
    let debounceTimer;
    input.addEventListener('input', (e) => {
      const pi = +e.target.dataset.player;
      state.players[pi].name = e.target.value;
      save();
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const golfer = lookupGolfer(e.target.value);
        if (golfer && !state.hcpLocked) {
          state.players[pi].hcp = golfer.hcp;
          save();
          const hcpInput = container.querySelector(`.hcp-input[data-player="${pi}"]`);
          if (hcpInput) hcpInput.value = golfer.hcp;
        }
      }, 400);
    });
  });

  container.querySelectorAll('.hcp-input').forEach(input => {
    input.addEventListener('focus', (e) => e.target.select());
    input.addEventListener('change', (e) => {
      const pi = +e.target.dataset.player;
      const val = Math.max(0, Math.min(54, parseInt(e.target.value, 10) || 0));
      e.target.value = val;
      state.players[pi].hcp = val;
      saveGolfer(state.players[pi].name, val);
      save();
    });
    input.addEventListener('blur', (e) => {
      const pi = +e.target.dataset.player;
      const val = Math.max(0, Math.min(54, parseInt(e.target.value, 10) || 0));
      e.target.value = val;
      state.players[pi].hcp = val;
      saveGolfer(state.players[pi].name, val);
      save();
    });
  });

  container.querySelectorAll('.player-crown').forEach(crown => {
    crown.addEventListener('click', () => {
      const pi = +crown.dataset.player;
      if (pi === +state.wheelA) {
        state.wheelA = state.wheelB;
        state.wheelB = pi;
      } else if (pi === +state.wheelB) {
        // already wheel, do nothing
      } else {
        state.wheelA = state.wheelB;
        state.wheelB = pi;
      }
      save(); renderPlayerCards();
    });
  });
}

function renderBetStepper() {
  document.getElementById('betValue').textContent = `$${state.baseBet}`;
  document.querySelectorAll('.preset').forEach(p => {
    p.classList.toggle('active', +p.dataset.value === state.baseBet);
  });
}

document.getElementById('betMinus').addEventListener('click', () => {
  state.baseBet = Math.max(1, state.baseBet - 5);
  save(); renderBetStepper();
});
document.getElementById('betPlus').addEventListener('click', () => {
  state.baseBet += 5;
  save(); renderBetStepper();
});
document.querySelectorAll('.preset').forEach(p => {
  p.addEventListener('click', () => {
    state.baseBet = +p.dataset.value;
    save(); renderBetStepper();
  });
});

function renderPressLimit() {
  const hint = document.getElementById('pressLimitHint');
  hint.textContent = state.maxPresses === 0
    ? 'Presses spawn unlimited — can get wild'
    : `Max ${state.maxPresses} presses per line (front, back, overall)`;
  document.querySelectorAll('#pressLimitOptions .preset').forEach(p => {
    p.classList.toggle('active', +p.dataset.value === state.maxPresses);
  });
}

document.querySelectorAll('#pressLimitOptions .preset').forEach(p => {
  p.addEventListener('click', () => {
    state.maxPresses = +p.dataset.value;
    save(); renderPressLimit();
  });
});

document.getElementById('startRound').addEventListener('click', () => {
  activePlayers().forEach(p => saveGolfer(p.name, p.hcp));
  switchTab('scorecard');
});
document.getElementById('exportData').addEventListener('click', exportState);
document.getElementById('importData').addEventListener('change', (e) => {
  if (e.target.files[0]) importState(e.target.files[0]);
  e.target.value = '';
});
document.getElementById('resetRound').addEventListener('click', () => {
  if (confirm('Reset the entire round? All scores will be lost.')) {
    closeShare();
    archiveCurrentRound();
    const saved = state.savedGroups;
    const archived = state.archivedRounds || [];
    const shared = state.sharedRounds || [];
    state = structuredClone(defaultState);
    state.savedGroups = saved;
    state.archivedRounds = archived;
    state.sharedRounds = shared;
    ensureRoundFields(state);
    clearTimeout(syncTimer);
    syncStatus = 'idle';
    renderShareIndicators();
    hideScorecardUI();
    save(); switchTab('setup');
  }
});

// ── Scorecard Tab ─────────────────────────────────────────────────

let numpadTarget = null;
let autoAdvanceTimer = null;

function renderScorecard() {
  renderHoleProgress();
  renderHoleDisplay();
  renderScoreRows();
  renderResultsBanner();
}

function renderHoleProgress() {
  const container = document.getElementById('holeProgress');
  let html = '';
  for (let h = 1; h <= 18; h++) {
    const idx = h - 1;
    const filled = activePlayers().every((_, pi) => state.scores[idx][pi] !== null);
    const current = h === state.currentHole;
    html += `<button class="hole-dot ${filled ? 'filled' : ''} ${current ? 'current' : ''}" data-hole="${h}"></button>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('.hole-dot').forEach(dot => {
    dot.addEventListener('click', () => {
      if (viewerState) return;
      state.currentHole = +dot.dataset.hole;
      save(); renderScorecard();
    });
  });
}

function renderHoleDisplay() {
  const h = state.currentHole;
  document.getElementById('holeNum').textContent = h;
  document.getElementById('holeMeta').textContent = `Hdcp ${WAIALAE_HCP[h-1]} \u00b7 Par ${WAIALAE_PAR[h-1]}`;
}

function renderScoreRows() {
  const container = document.getElementById('scoreRows');
  const h = state.currentHole, idx = h - 1;
  const n = +state.gameType;
  let html = '';
  for (let i = 0; i < n; i++) {
    const gross = state.scores[idx][i];
    const hasScore = gross !== null;
    const dots = dotOnHole(i, h);
    const netVal = net(i, idx);
    const dotCls = dots === 0 ? 'no-dot' : dots >= 2 ? 'double-dot' : '';
    html += `
      <div class="score-row ${hasScore ? 'has-score' : ''}" data-player="${i}">
        <span class="score-player">${pname(i)}</span>
        <span class="score-dot ${dotCls}"></span>
        <span class="score-gross ${hasScore ? '' : 'empty'}">${hasScore ? gross : 'tap'}</span>
        <span class="score-net">${netVal !== null ? 'net ' + netVal : ''}</span>
      </div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('.score-row').forEach(row => {
    row.addEventListener('click', () => openNumpad(+row.dataset.player));
  });
}

function openNumpad(playerIndex) {
  numpadTarget = playerIndex;
  const overlay = document.getElementById('numpadOverlay');
  overlay.classList.remove('numpad-hidden');
  document.getElementById('numpadBackdrop').classList.remove('numpad-hidden');
  document.getElementById('numpadPlayer').textContent = pname(playerIndex);
  const idx = state.currentHole - 1;
  const val = state.scores[idx][playerIndex];
  document.getElementById('numpadValue').textContent = val !== null ? val : '';
}

function closeNumpad() {
  document.getElementById('numpadOverlay').classList.add('numpad-hidden');
  document.getElementById('numpadBackdrop').classList.add('numpad-hidden');
  numpadTarget = null;
}

document.querySelectorAll('.numpad-key').forEach(key => {
  key.addEventListener('click', () => {
    if (numpadTarget === null) return;
    const k = key.dataset.key;
    const idx = state.currentHole - 1;

    if (k === 'clear') {
      state.scores[idx][numpadTarget] = null;
      document.getElementById('numpadValue').textContent = '';
      save(); renderScoreRows();
      return;
    }

    if (k === 'next') {
      const n = +state.gameType;
      if (numpadTarget < n - 1) {
        openNumpad(numpadTarget + 1);
      } else {
        closeNumpad();
        save();
        renderScorecard();
        checkAutoAdvance();
      }
      return;
    }

    // Number key
    const current = state.scores[idx][numpadTarget];
    const str = (current !== null ? String(current) : '') + k;
    const num = parseInt(str, 10);
    if (num <= 20) {
      state.scores[idx][numpadTarget] = num;
      document.getElementById('numpadValue').textContent = num;
      save(); renderScoreRows(); renderResultsBanner();
    }
  });
});

// Enter key advances like the arrow button
document.addEventListener('keydown', (e) => {
  if (numpadTarget === null) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    const n = +state.gameType;
    if (numpadTarget < n - 1) {
      openNumpad(numpadTarget + 1);
    } else {
      closeNumpad();
      save();
      renderScorecard();
      checkAutoAdvance();
    }
  }
});

// Close numpad on tap outside (backdrop)
document.getElementById('numpadBackdrop').addEventListener('click', () => closeNumpad());

function checkAutoAdvance() {
  const idx = state.currentHole - 1;
  const allFilled = activePlayers().every((_, pi) => state.scores[idx][pi] !== null);
  if (!allFilled) return;
  renderResultsBanner();
  if (state.currentHole >= 18) return;
  clearTimeout(autoAdvanceTimer);
  autoAdvanceTimer = setTimeout(() => {
    state.currentHole++;
    save(); renderScorecard();
  }, 2000);
}

function getLineStatuses(game, matchIndex, throughHole) {
  const lines = buildLines(game, matchIndex);
  const onFront = throughHole <= 9;
  const segments = {};
  lines.forEach(line => {
    if (line.kind === 'adjustment') return;
    if (line.name.startsWith('Overall')) return;
    if (throughHole < line.start) return;
    if (onFront && !line.name.startsWith('Front')) return;
    if (!onFront && !line.name.startsWith('Back')) return;
    const lastH = Math.max(...Object.keys(line.status).filter(h => +h <= throughHole).map(Number), 0);
    if (!lastH) return;
    const val = line.status[lastH] ?? 0;
    const seg = line.name.startsWith('Front') ? 'F' : 'B';
    if (!segments[seg]) segments[seg] = [];
    segments[seg].push(st(val));
  });
  return segments;
}

function renderResultsBanner() {
  const banner = document.getElementById('resultsBanner');
  const idx = state.currentHole - 1;
  const allFilled = activePlayers().every((_, pi) => state.scores[idx][pi] !== null);

  if (!allFilled) {
    banner.classList.add('hidden');
    return;
  }

  banner.classList.remove('hidden');
  const matches = getMatchups();
  const throughHole = state.currentHole;
  let html = `<div class="banner-through">As of hole ${throughHole}</div>`;

  matches.forEach((m, mi) => {
    const teamANames = m.teamA.map(i => pname(i).split(' ')[0]).join(' + ');
    const teamBNames = m.teamB.map(i => pname(i).split(' ')[0]).join(' + ');

    const lnSegs = getLineStatuses('lowNet', mi, throughHole);
    const agSegs = getLineStatuses('aggregate', mi, throughHole);

    html += `
      <div class="banner-match-group">
        <div class="banner-team-label">${teamANames} vs ${teamBNames}</div>`;

    const segLabels = {F:'Front', B:'Back'};
    ['lowNet','aggregate'].forEach(game => {
      const segs = game === 'lowNet' ? lnSegs : agSegs;
      const gameLabel = game === 'lowNet' ? 'Low' : 'Agg';
      ['F','B'].forEach(seg => {
        if (!segs[seg]) return;
        const display = segs[seg].map(v => {
          const cls = v.includes('UP') ? 'win' : v.includes('DN') ? 'loss' : 'push';
          return `<span class="${cls}">${v}</span>`;
        }).join(', ');
        html += `
          <div class="banner-match">
            <span class="banner-label">${gameLabel} ${segLabels[seg]}</span>
            <span class="banner-result">${display}</span>
          </div>`;
      });
    });

    html += `</div>`;
  });

  if (state.currentHole < 18) {
    html += `<div class="banner-advance"><button class="btn-stay" id="btnStay">Stay on hole</button></div>`;
  }
  banner.innerHTML = html;
  document.getElementById('btnStay')?.addEventListener('click', () => {
    clearTimeout(autoAdvanceTimer);
  });
}

// Hole navigation
document.getElementById('holePrev').addEventListener('click', () => {
  if (viewerState) return;
  state.currentHole = Math.max(1, state.currentHole - 1);
  save(); renderScorecard();
});
document.getElementById('holeNext').addEventListener('click', () => {
  if (viewerState) return;
  state.currentHole = Math.min(18, state.currentHole + 1);
  save(); renderScorecard();
});

// Swipe support for hole navigation
(function() {
  const el = document.getElementById('tab-scorecard');
  let startX = 0, startY = 0;
  el.addEventListener('touchstart', (e) => {
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, {passive: true});
  el.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && state.currentHole < 18) { state.currentHole++; save(); renderScorecard(); }
      else if (dx > 0 && state.currentHole > 1) { state.currentHole--; save(); renderScorecard(); }
    }
  }, {passive: true});
})();

// ── Matches Tab ───────────────────────────────────────────────────

function renderMatches() {
  renderAtRiskBanner();
  renderGrandTotal();
  renderMatchCards();
}

function renderAtRiskBanner() {
  const banner = document.getElementById('atRiskBanner');
  const h = state.currentHole;
  const matches = getMatchups();

  if (h >= 8 && h <= 9) {
    let pressCount = 0;
    matches.forEach((_, mi) => {
      ['lowNet','aggregate'].forEach(game => {
        const lines = buildLines(game, mi);
        pressCount += lines.filter(l => l.kind === 'press' && l.end <= 9 && !l.final).length;
      });
    });
    if (pressCount > 0) {
      banner.classList.remove('hidden');
      banner.innerHTML = `<strong>Hole 9 approaching</strong> &mdash; ${pressCount} front press${pressCount > 1 ? 'es' : ''} at risk.<br>Win 9 = the other side's presses are cancelled; yours matched against them carry at face, extra presses double. Lose 9 = erased. Tied press = closed. Tied 9 carries at face if the press winner won or tied the front.`;
      return;
    }
  }

  if (h >= 17 && h <= 18) {
    let pressCount = 0;
    matches.forEach((_, mi) => {
      ['lowNet','aggregate'].forEach(game => {
        const lines = buildLines(game, mi);
        pressCount += lines.filter(l =>
          l.kind === 'press' && !l.final && (l.name.startsWith('Back') || l.carried)
        ).length;
      });
    });
    if (pressCount > 0) {
      banner.classList.remove('hidden');
      banner.innerHTML = `<strong>Hole 18 approaching</strong> &mdash; ${pressCount} press${pressCount > 1 ? 'es' : ''} at risk.<br>New back press: win 18 = the other side's presses are cancelled, yours matched against them pay face, extra presses double; lose 18 = erased; tie 18 pays face if they won or tied the back. Carried front press: lose the back = dead; win 18 = double, else pay.`;
      return;
    }
  }

  banner.classList.add('hidden');
}

function renderGrandTotal() {
  const container = document.getElementById('grandTotal');
  let grand = 0;
  const matches = getMatchups();
  matches.forEach((_, mi) => {
    ['lowNet','aggregate'].forEach(game => {
      const lines = buildLines(game, mi).filter(l => l.final);
      grand += lines.reduce((s, l) => s + (l.final.amount || 0), 0);
    });
  });

  const lastScoredHole = findLastScoredHole();
  const through = `Through ${lastScoredHole} hole${lastScoredHole !== 1 ? 's' : ''}`;
  if (+state.gameType === 6) {
    renderPlayerLedger(container, through);
    return;
  }
  const sideLabel = +state.gameType === 4
    ? `${pname(0)} + ${pname(1)}`
    : 'Wheel side';
  const cls = grand > 0 ? 'positive' : grand < 0 ? 'negative' : 'zero';
  container.innerHTML = `
    <div class="grand-amount ${cls}">${grand >= 0 ? '+' : ''}$${grand}</div>
    <div class="grand-subtitle">${sideLabel} &middot; ${through}</div>`;
}

function renderPlayerLedger(container, subtitle) {
  const matches = getMatchups();
  const totals = matches.map((_, mi) => matchSettledTotal(mi));
  const amounts = playerSignedAmounts(totals, matches);
  const rows = activePlayers().map((p, i) => {
    const a = amounts[i] || 0;
    const cls = a > 0 ? 'positive' : a < 0 ? 'negative' : 'zero';
    const sign = a >= 0 ? '+' : '';
    return `<div class="ledger-row"><span class="ledger-name">${escapeHtml(p.name)}</span><span class="ledger-amt ${cls}">${sign}$${a}</span></div>`;
  }).join('');
  container.innerHTML = `<div class="ledger">${rows}</div><div class="grand-subtitle">${subtitle}</div>`;
}

function findLastScoredHole() {
  const n = +state.gameType;
  for (let h = 17; h >= 0; h--) {
    if (activePlayers().every((_, pi) => state.scores[h][pi] !== null)) return h + 1;
  }
  return 0;
}

function renderMatchCards() {
  const container = document.getElementById('matchCards');
  const matches = getMatchups();
  let html = '';

  matches.forEach((m, mi) => {
    let matchTotal = 0;
    let lnTotal = 0, agTotal = 0;
    let activeLinesList = [];

    ['lowNet','aggregate'].forEach(game => {
      const lines = buildLines(game, mi);
      const settled = lines.filter(l => l.final);
      const total = settled.reduce((s, l) => s + (l.final.amount || 0), 0);
      if (game === 'lowNet') lnTotal = total; else agTotal = total;
      matchTotal += total;

      // Collect active (unsettled) lines
      lines.filter(l => !l.final).forEach(l => {
        const lastHole = Math.max(...Object.keys(l.status).map(Number), 0);
        const val = lastHole ? l.status[lastHole] : 0;
        activeLinesList.push({
          name: (game === 'lowNet' ? 'LN' : 'AG') + ' ' + l.name,
          status: val !== undefined ? st(val) : 'AS',
          value: l.value,
          kind: l.kind
        });
      });
    });

    const amtCls = matchTotal > 0 ? 'positive' : matchTotal < 0 ? 'negative' : 'zero';
    const lnCls = lnTotal > 0 ? 'positive' : lnTotal < 0 ? 'negative' : '';
    const agCls = agTotal > 0 ? 'positive' : agTotal < 0 ? 'negative' : '';

    html += `
      <div class="match-card" data-match="${mi}">
        <div class="match-card-header">
          <span class="match-card-title">${escapeHtml(matchTitle(m, state.players.map(p => p.name)))}</span>
          <span class="match-card-amount ${amtCls}">${matchTotal >= 0 ? '+' : ''}$${matchTotal}</span>
        </div>
        ${matchTitle(m, state.players.map(p => p.name)) === m.label ? '' : `<div class="match-card-teams">${escapeHtml(m.label)}</div>`}
        <div class="match-card-games">
          <div class="game-badge">
            <span class="game-badge-label">Low Net</span>
            <span class="game-badge-value ${lnCls}">${lnTotal >= 0 ? '+' : ''}$${lnTotal}</span>
          </div>
          <div class="game-badge">
            <span class="game-badge-label">Aggregate</span>
            <span class="game-badge-value ${agCls}">${agTotal >= 0 ? '+' : ''}$${agTotal}</span>
          </div>
        </div>`;

    if (activeLinesList.length) {
      html += `<div class="active-lines">`;
      activeLinesList.forEach(al => {
        const sCls = al.status.includes('UP') ? 'up' : al.status.includes('DN') ? 'down' : 'as';
        html += `
          <div class="active-line">
            <span class="line-name">${al.name}${al.kind === 'press' ? ` ($${al.value})` : ''}</span>
            <span class="line-status ${sCls}">${al.status}</span>
          </div>`;
      });
      html += `</div>`;
    }
    html += `</div>`;
  });

  container.innerHTML = html;
  container.querySelectorAll('.match-card').forEach(card => {
    card.addEventListener('click', () => {
      state.activeMatch = +card.dataset.match;
      save(); switchTab('detail');
    });
  });
}

// ── Detail Tab ────────────────────────────────────────────────────

function renderDetail() {
  renderMatchPills();
  renderGamePills();
  renderDetailLines();
  if (state.scorecardOpen) renderTraditionalScorecard();
}

function renderTraditionalScorecard() {
  const el = document.getElementById('scorecardSheetBody');
  if (!el) return;
  el.innerHTML = buildScorecardHTML(activePlayers(), state.scores, WAIALAE_HCP);
}

function showScorecardUI() {
  const sheet = document.getElementById('scorecardSheet');
  sheet.classList.remove('scorecard-sheet-hidden');
  sheet.removeAttribute('inert');
  sheet.setAttribute('aria-hidden', 'false');
  document.body.classList.add('scorecard-open');
}

function hideScorecardUI() {
  const sheet = document.getElementById('scorecardSheet');
  if (!sheet) return;
  sheet.classList.add('scorecard-sheet-hidden');
  sheet.setAttribute('inert', '');
  sheet.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('scorecard-open');
}

function openScorecard() {
  if (typeof closeNumpad === 'function') closeNumpad();
  state.scorecardOpen = true;
  save();
  showScorecardUI();
  renderTraditionalScorecard();
  document.getElementById('scorecardClose')?.focus();
}

function closeScorecard() {
  if (state.scorecardOpen) {
    state.scorecardOpen = false;
    save();
  }
  hideScorecardUI();
}

function renderMatchPills() {
  const container = document.getElementById('matchPills');
  const matches = getMatchups();
  let html = '';
  matches.forEach((m, i) => {
    const pill = matches.length > 1 ? matchInitials(m, state.players.map(p => p.name)) : 'Match';
    html += `<button class="pill ${i === +state.activeMatch ? 'active' : ''}" data-value="${i}" title="${escapeHtml(m.label)}">${escapeHtml(pill)}</button>`;
  });
  container.innerHTML = html;
  container.querySelectorAll('.pill').forEach(p => {
    p.addEventListener('click', () => {
      state.activeMatch = +p.dataset.value;
      save(); renderDetail();
    });
  });
}

function renderGamePills() {
  document.querySelectorAll('#gamePills .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.value === state.activeGame);
    p.onclick = () => { state.activeGame = p.dataset.value; save(); renderDetail(); };
  });
}

function renderDetailLines() {
  const container = document.getElementById('detailLines');
  const lines = buildLines(state.activeGame, +state.activeMatch);

  let html = '';
  let pressDepth = 0;
  lines.forEach((line, li) => {
    if (line.kind === 'adjustment') {
      const amt = line.final?.amount || 0;
      const fCls = amt > 0 ? 'positive' : amt < 0 ? 'negative' : '';
      html += `
        <div class="detail-line-card adjustment" data-line="${li}">
          <div class="detail-line-header">
            <div class="detail-line-info">
              <div class="detail-line-name">${line.name}</div>
              <div class="detail-line-meta">${line.note || line.final?.state || ''}</div>
            </div>
            <span class="detail-line-status ${fCls}">${amt >= 0 ? '+' : ''}$${amt}</span>
          </div>
        </div>`;
      return;
    }
    if (line.kind === 'press') pressDepth = Math.min(pressDepth + 1, 2);
    else pressDepth = 0;

    const depthCls = pressDepth === 1 ? 'press' : pressDepth >= 2 ? 'press-deep' : '';
    const lastHole = Math.max(...Object.keys(line.status).map(Number), 0);
    const currentVal = lastHole ? (line.status[lastHole] ?? 0) : 0;
    const statusStr = st(currentVal);
    const statusCls = statusStr.includes('UP') ? 'positive' : statusStr.includes('DN') ? 'negative' : 'zero';

    // Build sparkline data
    let sparkHtml = '<div class="sparkline">';
    for (let h = line.start; h <= Math.min(line.end, findLastScoredHole()); h++) {
      const v = line.status[h];
      if (v === undefined) continue;
      const barH = Math.min(Math.abs(v) * 4 + 2, 18);
      const barCls = v > 0 ? 'up' : v < 0 ? 'down' : 'even';
      sparkHtml += `<div class="spark-bar ${barCls}" style="height:${barH}px"></div>`;
    }
    sparkHtml += '</div>';

    // Settlement line
    let settlementHtml = '';
    if (line.final) {
      const amt = line.final.amount;
      const fCls = amt > 0 ? 'positive' : amt < 0 ? 'negative' : '';
      settlementHtml = `<div class="detail-settlement ${fCls}">${line.final.state}: ${amt !== 0 ? (amt > 0 ? '+' : '') + '$' + amt : 'even'}</div>`;
    }

    // Expanded hole-by-hole score table
    const m = getMatchups()[+state.activeMatch];
    const isLowNet = state.activeGame === 'lowNet';
    let holesHtml = '<div class="detail-table">';
    holesHtml += `<div class="detail-table-header">
      <span class="dt-hole">#</span>
      <span class="dt-score">${pname(m.teamA[0]).slice(0,4)}</span>
      <span class="dt-score">${pname(m.teamA[1]).slice(0,4)}</span>
      <span class="dt-score">${pname(m.teamB[0]).slice(0,4)}</span>
      <span class="dt-score">${pname(m.teamB[1]).slice(0,4)}</span>
      <span class="dt-running"></span>
    </div>`;
    for (let h = line.start; h <= Math.min(line.end, findLastScoredHole()); h++) {
      const running = line.status[h];
      if (running === undefined) continue;
      const r = resultForHole(h-1, state.activeGame, +state.activeMatch);

      // Individual net scores
      const a0 = net(m.teamA[0], h-1);
      const a1 = net(m.teamA[1], h-1);
      const b0 = net(m.teamB[0], h-1);
      const b1 = net(m.teamB[1], h-1);

      // Determine which scores decided this hole and color them
      // green = winning side's deciding score, red = losing side's deciding score
      // For low net: the best (lowest) score on each team decides
      // For aggregate: both scores on each team decide (sum)
      let a0Cls = '', a1Cls = '', b0Cls = '', b1Cls = '';
      const aCls = r > 0 ? 'dt-green' : r < 0 ? 'dt-red' : 'dt-push';
      const bCls = r < 0 ? 'dt-green' : r > 0 ? 'dt-red' : 'dt-push';

      if (isLowNet && a0 !== null && a1 !== null && b0 !== null && b1 !== null) {
        // Only the best score on each team is the deciding score
        a0Cls = a0 <= a1 ? aCls : '';
        a1Cls = a1 <= a0 ? aCls : '';
        b0Cls = b0 <= b1 ? bCls : '';
        b1Cls = b1 <= b0 ? bCls : '';
      } else if (!isLowNet && a0 !== null && a1 !== null && b0 !== null && b1 !== null) {
        // Aggregate: both scores count
        a0Cls = aCls; a1Cls = aCls;
        b0Cls = bCls; b1Cls = bCls;
      }

      const runCls = running > 0 ? 'positive' : running < 0 ? 'negative' : '';

      holesHtml += `
        <div class="detail-table-row">
          <span class="dt-hole">${h}</span>
          <span class="dt-score ${a0Cls}">${a0 ?? ''}</span>
          <span class="dt-score ${a1Cls}">${a1 ?? ''}</span>
          <span class="dt-score ${b0Cls}">${b0 ?? ''}</span>
          <span class="dt-score ${b1Cls}">${b1 ?? ''}</span>
          <span class="dt-running ${runCls}">${st(running)}</span>
        </div>`;
    }
    holesHtml += '</div>';

    // Annotation for hole 9/18 rules
    let annotationHtml = '';
    if (line.note) {
      annotationHtml = `<div class="detail-annotation">${line.note.charAt(0).toUpperCase() + line.note.slice(1)}</div>`;
    }

    html += `
      <div class="detail-line-card ${depthCls}" data-line="${li}">
        <div class="detail-line-header">
          <div class="detail-line-info">
            <div class="detail-line-name">${line.name}</div>
            <div class="detail-line-meta">${line.kind} &middot; $${line.value}${line.note ? ' &middot; ' + line.note : ''}</div>
            ${sparkHtml}
          </div>
          <span class="detail-line-status ${statusCls}">${statusStr}</span>
        </div>
        <div class="detail-line-body">
          ${holesHtml}
          ${annotationHtml}
          ${settlementHtml}
        </div>
      </div>`;
  });

  container.innerHTML = html;

  container.querySelectorAll('.detail-line-header').forEach(header => {
    header.addEventListener('click', () => {
      header.closest('.detail-line-card').classList.toggle('expanded');
    });
  });
}

// ── Settlement Tab ────────────────────────────────────────────────

let lastSettleMatchData = [];
let settleExpanded = new Set();
let markTarget = null;
let markOtherAmount = 0;

function settlementLineHeading(line) {
  const endVal = line.kind !== 'adjustment' && line.status && line.end != null
    ? line.status[line.end]
    : undefined;
  const standing = endVal === undefined ? '' : ' ' + st(endVal);
  return line.name + standing;
}

function renderSettlement() {
  const matches = getMatchups();
  let grand = 0;
  const matchData = [];
  const marks = state.settlementMarks || {};
  const canMark = !viewerSnap;

  matches.forEach((m, mi) => {
    let matchTotal = 0;
    const games = {};
    ['lowNet','aggregate'].forEach(game => {
      const lines = buildLines(game, mi);
      const settled = lines.filter(l => l.final);
      const total = settled.reduce((s, l) => s + (l.final.amount || 0), 0);
      matchTotal += total;
      games[game] = { lines: settled, total };
    });
    grand += matchTotal;
    matchData.push({ match: m, index: mi, total: matchTotal, games });
  });
  lastSettleMatchData = matchData;

  Object.keys(marks).forEach(k => {
    const mi = parseInt(k, 10);
    if (!Number.isNaN(mi)) settleExpanded.add(mi);
  });
  if (settleExpanded.size === 0 && matchData.length === 1) settleExpanded.add(0);

  const markCount = Object.keys(marks).length;
  let youGrand = 0;
  matchData.forEach(md => {
    youGrand += receiptTotal(md.games.lowNet.lines, marks, md.index, 'lowNet');
    youGrand += receiptTotal(md.games.aggregate.lines, marks, md.index, 'aggregate');
  });

  const gtContainer = document.getElementById('settlementGrandTotal');
  const sideLabel = +state.gameType === 4
    ? `${pname(0)} + ${pname(1)}`
    : +state.gameType === 6 ? 'Players' : 'Wheel side';
  if (+state.gameType === 6) {
    renderPlayerLedger(gtContainer, 'By player');
  } else {
    const cls = grand > 0 ? 'positive' : grand < 0 ? 'negative' : 'zero';
    const youCls = youGrand > 0 ? 'positive' : youGrand < 0 ? 'negative' : 'zero';
    gtContainer.innerHTML = `
    <div class="grand-amount ${cls}">${grand >= 0 ? '+' : ''}$${grand}</div>
    <div class="grand-subtitle">${sideLabel} total</div>
    ${markCount ? `<div class="settle-you-said ${youCls}">You said ${moneySigned(youGrand)}</div>` : ''}`;
  }

  const hint = document.getElementById('settleWalkHint');
  if (hint) {
    if (!canMark) hint.textContent = '';
    else if (markCount) hint.textContent = `You marked ${markCount} line${markCount === 1 ? '' : 's'}. Send with Feedback. The app total stays the same.`;
    else hint.textContent = 'Open a match. Tap a dollar if the app has it wrong.';
  }

  const container = document.getElementById('settlementMatches');
  let html = '';
  matchData.forEach((md) => {
    const amtCls = md.total > 0 ? 'positive' : md.total < 0 ? 'negative' : '';
    const expanded = settleExpanded.has(md.index) ? ' expanded' : '';
    html += `
      <div class="settlement-match${expanded}" data-match="${md.index}">
        <div class="settlement-match-header">
          <span class="settlement-match-title">${escapeHtml(matchTitle(md.match, state.players.map(p => p.name)))}</span>
          <span class="settlement-match-amount ${amtCls}">${md.total >= 0 ? '+' : ''}$${md.total}</span>
        </div>
        <div class="settlement-match-body">
          ${matchTitle(md.match, state.players.map(p => p.name)) === md.match.label ? '' : `<div class="settlement-match-teams">${escapeHtml(md.match.label)}</div>`}`;

    ['lowNet','aggregate'].forEach(game => {
      const gd = md.games[game];
      const gCls = gd.total > 0 ? 'positive' : gd.total < 0 ? 'negative' : '';
      const gameName = game === 'lowNet' ? 'Low Net' : 'Aggregate';
      const youGame = receiptTotal(gd.lines, marks, md.index, game);
      const youDiffers = youGame !== gd.total;
      html += `
        <div class="settlement-game-section">
          <div class="settlement-game-title">${gameName}</div>`;
      gd.lines.forEach(l => {
        const key = settlementLineKey(md.index, game, l.name);
        const mark = marks[key];
        const why = settlementWhy(l);
        const heading = settlementLineHeading(l);
        const doubled = l.note && l.note.includes('doubled');
        const lCls = [
          l.kind === 'adjustment' ? 'adjustment' : '',
          doubled ? 'doubled' : '',
          mark ? 'marked' : '',
          canMark ? 'tappable' : '',
        ].filter(Boolean).join(' ');
        const aCls = l.final.amount > 0 ? 'positive' : l.final.amount < 0 ? 'negative' : '';
        const tag = canMark ? 'button' : 'div';
        const tap = canMark ? ` type="button" data-mark-match="${md.index}" data-mark-game="${game}" data-mark-line="${escapeHtml(l.name)}"` : '';
        html += `
          <${tag} class="settlement-line ${lCls}"${tap}>
            <span class="settlement-line-text">
              <span class="settlement-line-name">${escapeHtml(heading)}</span>
              ${why ? `<span class="settlement-line-why">${escapeHtml(why)}</span>` : ''}
              ${mark ? `<span class="settle-you-said">You said ${moneySigned(mark.amount)}</span>` : ''}
            </span>
            <span class="settlement-line-amt ${aCls}">${moneySigned(l.final.amount || 0)}</span>
          </${tag}>`;
      });
      html += `
          <div class="settlement-subtotal">
            <span>${gameName} total</span>
            <span class="${gCls}">${moneySigned(gd.total)}</span>
          </div>
          ${youDiffers ? `<div class="settlement-subtotal settle-you-row"><span>You said</span><span>${moneySigned(youGame)}</span></div>` : ''}
        </div>`;
    });

    const aNames = md.match.teamA.map(pname).join(' + ');
    const owedText = +state.gameType === 6
      ? (md.total > 0 ? `${aNames} collect $${md.total}` : md.total < 0 ? `${aNames} owe $${Math.abs(md.total)}` : 'Push')
      : (md.total > 0 ? `Opponents owe $${md.total}` : md.total < 0 ? `${sideLabel} ${+state.gameType === 4 ? 'owe' : 'owes'} $${Math.abs(md.total)}` : 'Push');
    html += `
          <div class="settlement-owed ${md.total > 0 ? 'positive' : md.total < 0 ? 'negative' : ''}">${owedText}</div>
        </div>
      </div>`;
  });

  container.innerHTML = html;

  container.querySelectorAll('.settlement-match-header').forEach(header => {
    header.addEventListener('click', () => {
      const card = header.closest('.settlement-match');
      card.classList.toggle('expanded');
      const idx = +card.dataset.match;
      if (card.classList.contains('expanded')) settleExpanded.add(idx);
      else settleExpanded.delete(idx);
    });
  });
  container.querySelectorAll('[data-mark-line]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openMarkSheet(+btn.dataset.markMatch, btn.dataset.markGame, btn.dataset.markLine);
    });
  });

  bindShareSummary(matchData, grand, sideLabel);
}

function bindShareSummary(matchData, grand, sideLabel) {
  document.getElementById('shareBtn').onclick = () => {
    const lines = [`Waialae Game — ${new Date().toLocaleDateString()}`];
    if (+state.gameType === 6) {
      const amounts = playerSignedAmounts(matchData.map(md => md.total), matchData.map(md => md.match));
      activePlayers().forEach((p, i) => {
        const a = amounts[i] || 0;
        lines.push(`${p.name}: ${a >= 0 ? '+' : ''}$${a}`);
      });
    } else {
      lines.push(`${sideLabel}: ${grand >= 0 ? '+' : ''}$${grand}`);
    }
    matchData.forEach(md => {
      const title = matchTitle(md.match, state.players.map(p => p.name));
      const who = title === md.match.label ? title : `${title} (${md.match.label})`;
      lines.push(`${who}: ${md.total >= 0 ? '+' : ''}$${md.total}`);
    });
    const text = lines.join('\n');
    if (navigator.share) {
      navigator.share({ text });
    } else {
      navigator.clipboard.writeText(text).then(() => {
        const btn = document.getElementById('shareBtn');
        btn.textContent = 'Copied!';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = 'Copy Summary'; btn.classList.remove('copied'); }, 1500);
      });
    }
  };
}

function findSettledLine(matchIndex, game, lineName) {
  const md = lastSettleMatchData.find(m => m.index === matchIndex);
  return (md && md.games[game] && md.games[game].lines.find(l => l.name === lineName)) || null;
}

function markChipAmounts(stake) {
  const s = stake || 10;
  return [0, -s, s, -2 * s, 2 * s, -4 * s, 4 * s]
    .filter((n, i, a) => a.indexOf(n) === i)
    .sort((a, b) => a - b);
}

function renderMarkChips(current) {
  const chips = document.getElementById('markChips');
  chips.innerHTML = markChipAmounts(state.baseBet || 10).map(n => {
    const active = n === current ? ' active' : '';
    return `<button type="button" class="pill${active}" data-mark-amt="${n}">${moneySigned(n)}</button>`;
  }).join('');
  document.getElementById('markOtherValue').textContent = moneySigned(markOtherAmount);
}

function openMarkSheet(matchIndex, game, lineName) {
  if (viewerSnap) return;
  const line = findSettledLine(matchIndex, game, lineName);
  if (!line || !line.final) return;
  markTarget = { matchIndex, game, lineName };
  const app = line.final.amount || 0;
  const key = settlementLineKey(matchIndex, game, lineName);
  const mark = (state.settlementMarks || {})[key];
  markOtherAmount = mark ? mark.amount : app;
  document.getElementById('markTitle').textContent = settlementLineHeading(line);
  document.getElementById('markApp').textContent = 'App has ' + moneySigned(app);
  document.getElementById('markWhy').textContent = settlementWhy(line);
  renderMarkChips(markOtherAmount);
  syncViewportHeight();
  document.body.classList.add('feedback-open');
  const panel = document.getElementById('markSheet');
  panel.classList.remove('feedback-hidden');
  panel.removeAttribute('inert');
  panel.setAttribute('aria-hidden', 'false');
  document.getElementById('markBackdrop').classList.remove('feedback-hidden');
}

function closeMarkSheet() {
  const panel = document.getElementById('markSheet');
  panel.classList.add('feedback-hidden');
  panel.setAttribute('inert', '');
  panel.setAttribute('aria-hidden', 'true');
  document.getElementById('markBackdrop').classList.add('feedback-hidden');
  markTarget = null;
  if (document.getElementById('feedbackPanel').classList.contains('feedback-hidden')) {
    document.body.classList.remove('feedback-open');
  }
}

function applySettlementMark(amountOrNull) {
  if (!markTarget || viewerSnap) return;
  const line = findSettledLine(markTarget.matchIndex, markTarget.game, markTarget.lineName);
  const app = line && line.final ? (line.final.amount || 0) : 0;
  const stored = amountOrNull === null || amountOrNull === app ? null : amountOrNull;
  const key = settlementLineKey(markTarget.matchIndex, markTarget.game, markTarget.lineName);
  state.settlementMarks = setSettlementMark(state.settlementMarks, key, stored);
  save();
  closeMarkSheet();
  renderSettlement();
}

function currentMarksPayload() {
  if (viewerSnap) return [];
  return settlementMarksPayload(state.settlementMarks, lastSettleMatchData);
}

// ── QR Code Rendering ────────────────────────────────────────────

function renderQRCode(text, container, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  container.innerHTML = '';
  container.appendChild(canvas);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#faf7f2';
    ctx.fillRect(0, 0, size, size);
    const pad = 8;
    ctx.drawImage(img, pad, pad, size - pad*2, size - pad*2);
  };
  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(text)}&bgcolor=faf7f2&color=1a3a2a&margin=0`;
}

// ── Round Links ──────────────────────────────────────────────────
// Each round has a random public id (the link) and an edit key that stays on the
// scorekeeper's phone. Design: docs/plans/2026-12-21-round-links-design.md

const WORKER_URL = 'https://waialae-wheel-feedback.defensebuilders.workers.dev';
const SITE_URL = 'https://wheel.defensebuilders.com';
// Settlement rules the running app applies. Change it whenever settlement rules change.
const RULES_VERSION = '2026-12-22';
const SYNC_DEBOUNCE_MS = 10000;
const SYNC_RETRY_MS = 30000;
const VIEWER_POLL_MS = 10000;
const SHARED_ROUNDS_MAX = 50;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function randomToken(length) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, b => alphabet[b & 31]).join('');
}

function newRoundIdentity(now) {
  return { id: randomToken(8), editKey: randomToken(32), startedAt: now.toISOString() };
}

function localDateString(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function roundHasScores(scores, n) {
  return scores.some(row => (row || []).slice(0, n).some(v => v !== null && v !== undefined));
}

function roundIsFinal(scores, n) {
  return scores.length === 18 && scores.every(row => (row || []).slice(0, n).length === n &&
    (row || []).slice(0, n).every(v => v !== null && v !== undefined));
}

// The round only: never saved groups, other rounds or screen state.
function buildRoundSnapshot(s, totals, now) {
  const n = +s.gameType;
  const scores = s.scores.map(row => row.slice(0, n));
  const started = s.round?.startedAt ? new Date(s.round.startedAt) : now;
  return {
    v: 1,
    rulesVersion: RULES_VERSION,
    id: s.round?.id || null,
    date: localDateString(started),
    startedAt: s.round?.startedAt || null,
    updatedAt: now.toISOString(),
    owner: s.players[0]?.name || 'Player 1',
    gameType: n,
    wheelA: +s.wheelA,
    wheelB: +s.wheelB,
    baseBet: s.baseBet,
    maxPresses: s.maxPresses || 0,
    players: s.players.slice(0, n).map(p => ({ name: p.name, hcp: p.hcp })),
    scores,
    final: roundIsFinal(scores, n),
    totals: totals || null,
  };
}

// What changes the round's content; timestamps and computed totals are left out.
function roundFingerprint(snap) {
  const { updatedAt, totals, rulesVersion, ...rest } = snap;
  return JSON.stringify(rest);
}

// Drops what must never leave this phone.
function publicSnapshot(entry) {
  const { editKey, mine, needsUpload, ...rest } = entry;
  return rest;
}

function parseRoundInput(text) {
  let candidate = String(text || '').trim();
  if (!candidate) return null;
  if (/^https?:\/\//i.test(candidate)) {
    let url;
    try { url = new URL(candidate); } catch (_) { return null; }
    const legacy = url.searchParams.get('r');
    candidate = url.searchParams.get('round') || '';
    if (!candidate && legacy) return { kind: 'legacy', code: legacy.toUpperCase() };
  }
  if (/^[a-z2-7]{8}$/i.test(candidate)) return { kind: 'link', id: candidate.toLowerCase() };
  if (/^[A-Za-z0-9_]+-[A-Za-z0-9_-]+$/.test(candidate)) return { kind: 'legacy', code: candidate.toUpperCase() };
  return null;
}

function roundShareUrl(id, origin) {
  return `${origin}/?round=${id}`;
}

function cleanText(value, max) {
  return String(value ?? '').replace(/[<>"`\\]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

// Rounds from links, files and other phones are untrusted: keep known fields, in range, without markup.
function sanitizeSnapshot(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const intIn = (v, lo, hi, dflt) => {
    const n = typeof v === 'number' || (typeof v === 'string' && /^-?\d+$/.test(v.trim())) ? Number(v) : NaN;
    return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt;
  };
  const clamp = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
  const iso = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) ? v : null);
  const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

  const gameType = [4, 5, 6].includes(Number(r.gameType)) ? Number(r.gameType) : 4;
  const srcPlayers = Array.isArray(r.players) ? r.players : [];
  const players = Array.from({ length: gameType }, (_, i) => {
    const p = srcPlayers[i] && typeof srcPlayers[i] === 'object' ? srcPlayers[i] : {};
    return { name: cleanText(typeof p.name === 'string' ? p.name : '', 24) || `Player ${i + 1}`, hcp: clamp(p.hcp, 0, 54) };
  });
  const rows = Array.isArray(r.scores) ? r.scores : [];
  const scores = Array.from({ length: 18 }, (_, h) => Array.from({ length: gameType }, (_, i) => {
    const row = Array.isArray(rows[h]) ? rows[h] : [];
    return intIn(row[i], 0, 20, null);
  }));
  const wheelA = intIn(r.wheelA, 0, gameType - 1, 0);
  let wheelB = intIn(r.wheelB, 0, gameType - 1, 1);
  if (wheelB === wheelA) wheelB = wheelA === 1 ? 0 : 1;
  const totals = r.totals && typeof r.totals === 'object' ? {
    grand: clamp(r.totals.grand, -1e9, 1e9),
    matches: (Array.isArray(r.totals.matches) ? r.totals.matches : []).slice(0, 3).map(m => ({
      label: cleanText(m?.label, 80), total: clamp(m?.total, -1e9, 1e9),
    })),
  } : null;
  const out = {
    v: 1,
    rulesVersion: day(r.rulesVersion) || null,
    id: typeof r.id === 'string' && /^[a-z2-7]{8}$/.test(r.id) ? r.id : null,
    date: day(r.date),
    startedAt: iso(r.startedAt),
    updatedAt: iso(r.updatedAt),
    owner: cleanText(r.owner, 24) || players[0].name,
    gameType,
    wheelA,
    wheelB,
    baseBet: intIn(r.baseBet, 1, 1000, 10),
    maxPresses: intIn(r.maxPresses, 0, 10, 0),
    players,
    scores,
    final: roundIsFinal(scores, gameType),
    totals,
  };
  if (typeof r.legacyCode === 'string' && /^[A-Z0-9_-]{1,40}$/.test(r.legacyCode)) out.legacyCode = r.legacyCode;
  return out;
}

// A read-only state the existing renderers can draw.
function snapshotToViewerState(snap, defaults) {
  const players = snap.players.map(p => ({ name: p.name, hcp: p.hcp }));
  while (players.length < 6) players.push({ name: `Player ${players.length + 1}`, hcp: 18 });
  const scores = Array.from({ length: 18 }, (_, h) => {
    const row = (snap.scores[h] || []).slice();
    while (row.length < 6) row.push(null);
    return row;
  });
  let lastHole = 1;
  scores.forEach((row, h) => { if (row.some(v => v !== null)) lastHole = h + 1; });
  return {
    ...structuredClone(defaults),
    players,
    scores,
    gameType: snap.gameType,
    wheelA: snap.wheelA,
    wheelB: snap.wheelB,
    baseBet: snap.baseBet,
    maxPresses: snap.maxPresses || 0,
    currentHole: lastHole,
    activeTab: 'settlement',
    savedGroups: [],
    archivedRounds: [],
    sharedRounds: [],
    round: snap.id ? { id: snap.id } : null,
  };
}

// Archive entries written before round links (Apr–Dec 2026) become snapshots without a link.
function migrateArchiveEntry(r) {
  if (r && r.v === 1) return r;
  const n = +r.gameType;
  const scores = r.scores.map(row => row.slice(0, n));
  return {
    v: 1,
    rulesVersion: null,
    id: null,
    editKey: null,
    mine: true,
    date: r.date,
    startedAt: null,
    updatedAt: null,
    owner: r.players[0]?.name || 'Player 1',
    gameType: n,
    wheelA: +r.wheelA,
    wheelB: +r.wheelB,
    baseBet: r.baseBet,
    maxPresses: r.maxPresses || 0,
    players: r.players.slice(0, n).map(p => ({ name: p.name, hcp: p.hcp })),
    scores,
    final: roundIsFinal(scores, n),
    totals: r.summary || null,
    legacyCode: r.code || null,
  };
}

// A round file, a whole-phone backup, or neither.
function roundFromFile(data) {
  if (data && data.kind === 'waialae-round' && data.round && Array.isArray(data.round.scores)) {
    return { kind: 'round', round: data.round };
  }
  if (data && Array.isArray(data.players) && Array.isArray(data.scores)) return { kind: 'backup' };
  return null;
}

function formatRoundDate(isoDate) {
  const [y, m, d] = String(isoDate || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${MONTHS[m - 1]} ${d}`;
}

function timeAgo(iso, now) {
  const mins = Math.floor((now - new Date(iso)) / 60000);
  if (!(mins >= 0)) return 'just now';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return formatRoundDate(iso.slice(0, 10));
}

function viewerBannerText(snap, now, rulesVersion) {
  const who = `${snap.owner || 'Shared'}'s round`;
  let status;
  if (snap.final) status = `Final · ${formatRoundDate(snap.date)}`;
  else if (snap.updatedAt) status = `Live · updated ${timeAgo(snap.updatedAt, now)}`;
  else status = formatRoundDate(snap.date);
  const older = snap.rulesVersion && snap.rulesVersion !== rulesVersion ? ' · older rules' : '';
  return `${who} · ${status}${older}`;
}

function shareText(snap) {
  const names = snap.players.map(p => p.name).join(', ');
  if (!snap.final) return `Waialae round, live: ${names}`;
  const only = snap.totals?.matches?.length === 1 ? snap.totals.matches[0] : null;
  if (!only) return `Waialae round, final: ${names}`;
  const side = only.label.split(' vs ')[0];
  if (only.total > 0) return `Waialae round, final: ${side} collect $${only.total}`;
  if (only.total < 0) return `Waialae round, final: ${side} owe $${Math.abs(only.total)}`;
  return `Waialae round, final: ${only.label} push`;
}

// ── Round links: this phone's round ──

function ensureRoundFields(s) {
  if (!s.round || !s.round.id || !s.round.editKey) s.round = newRoundIdentity(new Date());
  s.sharedRounds = Array.isArray(s.sharedRounds) ? s.sharedRounds.map(sanitizeSnapshot) : [];
  // This phone's own rounds; renderers escape names, so nothing is stripped here.
  s.archivedRounds = (Array.isArray(s.archivedRounds) ? s.archivedRounds : []).map(migrateArchiveEntry);
  if (!s.settlementMarks || typeof s.settlementMarks !== 'object' || Array.isArray(s.settlementMarks)) {
    s.settlementMarks = {};
  }
  delete s.liveCode;
}

function computeTotals(s) {
  const saved = state;
  state = s;
  try {
    let grand = 0;
    const matches = [];
    getMatchups().forEach((m, mi) => {
      let total = 0;
      ['lowNet', 'aggregate'].forEach(game => {
        total += buildLines(game, mi).filter(l => l.final).reduce((sum, l) => sum + (l.final.amount || 0), 0);
      });
      grand += total;
      matches.push({ label: m.label, total });
    });
    return { grand, matches };
  } catch (_) {
    return null;
  } finally {
    state = saved;
  }
}

function currentSnapshot() {
  return buildRoundSnapshot(state, computeTotals(state), new Date());
}

function shareOrigin() {
  return /^https?:$/.test(location.protocol) ? location.origin : SITE_URL;
}

let viewerState = null;
let viewerSnap = null;
let viewerSource = null;
let viewerPollTimer = null;
let viewerFailCount = 0;

let syncTimer = null;
let syncStatus = 'idle'; // idle | pending | syncing | ok | error | conflict

async function uploadSnapshot(snap, editKey) {
  try {
    const res = await fetch(`${WORKER_URL}/r/${snap.id}`, {
      method: 'PUT',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Edit-Key': editKey },
      body: JSON.stringify(publicSnapshot(snap)),
    });
    if (res.status === 403) return 'conflict';
    return res.ok ? 'ok' : 'error';
  } catch (_) {
    return 'error';
  }
}

function setSyncStatus(next) {
  syncStatus = next;
  renderShareIndicators();
  if (shareTarget?.kind === 'current') renderShareSheet();
}

function renderShareIndicators() {
  const unsynced = !viewerState && ['pending', 'syncing', 'error', 'conflict'].includes(syncStatus);
  document.querySelectorAll('.open-share').forEach(b => b.classList.toggle('needs-sync', unsynced));
}

function scheduleSync() {
  if (syncStatus === 'conflict') return;
  if (!roundHasScores(state.scores, +state.gameType)) return;
  const fp = roundFingerprint(buildRoundSnapshot(state, null, new Date()));
  if (fp === state.round.syncedFingerprint) return;
  clearTimeout(syncTimer);
  const finishing = roundIsFinal(state.scores, +state.gameType);
  syncTimer = setTimeout(flushSync, finishing ? 0 : SYNC_DEBOUNCE_MS);
  if (syncStatus !== 'syncing') setSyncStatus('pending');
}

async function flushSync() {
  clearTimeout(syncTimer);
  if (syncStatus === 'conflict') return 'conflict';
  if (!roundHasScores(state.scores, +state.gameType)) return 'empty';
  const snap = currentSnapshot();
  const fp = roundFingerprint(snap);
  if (fp === state.round.syncedFingerprint) { setSyncStatus('ok'); return 'ok'; }
  setSyncStatus('syncing');
  const round = state.round;
  const result = await uploadSnapshot(snap, round.editKey);
  if (state.round !== round) return result; // Reset or a new copy happened while uploading
  if (result === 'ok') {
    state.round.syncedFingerprint = fp;
    persistState();
  } else if (result === 'error') {
    syncTimer = setTimeout(flushSync, SYNC_RETRY_MS);
  }
  setSyncStatus(result);
  return result;
}

// Every save may change the round; only content changes reach the server.
const persistState = save;
save = function() {
  persistState();
  if (!viewerState) scheduleSync();
retryArchiveUploads();
};

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && syncStatus === 'pending') flushSync();
});
window.addEventListener('online', () => {
  if (syncStatus === 'pending' || syncStatus === 'error') flushSync();
  retryArchiveUploads();
});

// ── Share sheet ──

let shareTarget = null; // { kind: 'current' | 'archive' | 'viewer', entry?, status? }

function shareTargetSnapshot() {
  if (!shareTarget) return null;
  if (shareTarget.kind === 'current') return currentSnapshot();
  return shareTarget.entry;
}

async function openShare(target) {
  shareTarget = target;
  const panel = document.getElementById('sharePanel');
  panel.classList.remove('feedback-hidden');
  panel.removeAttribute('inert');
  panel.setAttribute('aria-hidden', 'false');
  document.getElementById('shareBackdrop').classList.remove('feedback-hidden');
  document.body.classList.add('feedback-open');
  renderShareSheet();

  if (target.kind === 'current') {
    await flushSync();
  } else if (target.kind === 'archive' && target.entry.mine) {
    if (!target.entry.id || !target.entry.editKey) {
      Object.assign(target.entry, newRoundIdentity(new Date()), { startedAt: target.entry.startedAt });
      persistState();
    }
    target.status = 'syncing';
    renderShareSheet();
    target.status = await uploadSnapshot(target.entry, target.entry.editKey);
  }
  renderShareSheet();
}

function closeShare() {
  shareTarget = null;
  const panel = document.getElementById('sharePanel');
  panel.classList.add('feedback-hidden');
  panel.setAttribute('inert', '');
  panel.setAttribute('aria-hidden', 'true');
  document.getElementById('shareBackdrop').classList.add('feedback-hidden');
  document.body.classList.remove('feedback-open');
}

function shareStatusText(status, snap) {
  if (status === 'syncing' || status === 'pending') return 'Uploading…';
  if (status === 'error') return 'Not synced yet. The link updates once this phone is online.';
  if (status === 'conflict') return 'This round is owned by another phone. Share a copy to get your own link.';
  if (status === 'empty') return 'Enter a score and the link goes live.';
  return snap.final ? 'Final. Everyone with the link sees the payout.' : 'Live. The link updates as scores go in.';
}

function renderShareSheet() {
  if (!shareTarget) return;
  const snap = shareTargetSnapshot();
  const isCurrent = shareTarget.kind === 'current';
  const status = isCurrent
    ? (roundHasScores(state.scores, +state.gameType) ? syncStatus : 'empty')
    : (shareTarget.status || 'ok');
  const id = snap.id;
  const url = id ? roundShareUrl(id, shareOrigin()) : '';

  document.getElementById('shareRoundTitle').textContent =
    `${formatRoundDate(snap.date)} · ${snap.players.map(p => p.name).join(', ')}`;
  document.getElementById('shareStatus').textContent = id
    ? shareStatusText(status, snap)
    : 'This round has no link. Use Save file on its card to send it.';
  const live = id && status !== 'empty';
  document.getElementById('shareLink').textContent = live ? url : '';
  document.getElementById('shareNative').disabled = !live;
  document.getElementById('shareCopy').disabled = !live;
  const canCopy = status === 'conflict' && (isCurrent || shareTarget.entry?.mine);
  document.getElementById('shareAsCopy').classList.toggle('hidden', !canCopy);
  const qr = document.getElementById('shareQR');
  if (live && qr.dataset.url !== url) { renderQRCode(url, qr, 132); qr.dataset.url = url; }
  if (!live) { qr.innerHTML = ''; qr.dataset.url = ''; }
}

document.getElementById('shareNative').addEventListener('click', () => {
  const snap = shareTargetSnapshot();
  if (!snap?.id) return;
  const url = roundShareUrl(snap.id, shareOrigin());
  if (navigator.share) {
    navigator.share({ title: 'Waialae round', text: shareText(snap), url }).catch(() => {});
  } else {
    copyShareLink(url);
  }
});

function copyShareLink(url) {
  const btn = document.getElementById('shareCopy');
  navigator.clipboard?.writeText(url).then(() => {
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = 'Copy link'; }, 1500);
  });
}

document.getElementById('shareCopy').addEventListener('click', () => {
  const snap = shareTargetSnapshot();
  if (snap?.id) copyShareLink(roundShareUrl(snap.id, shareOrigin()));
});

document.getElementById('shareAsCopy').addEventListener('click', async () => {
  if (!shareTarget) return;
  if (shareTarget.kind === 'current') {
    state.round = { ...newRoundIdentity(new Date()), startedAt: state.round.startedAt };
    persistState();
    syncStatus = 'idle';
    await flushSync();
  } else {
    Object.assign(shareTarget.entry, newRoundIdentity(new Date()), { startedAt: shareTarget.entry.startedAt });
    persistState();
    shareTarget.status = 'syncing';
    renderShareSheet();
    shareTarget.status = await uploadSnapshot(shareTarget.entry, shareTarget.entry.editKey);
  }
  renderShareSheet();
  if (state.activeTab === 'setup') renderPastRounds();
});

document.getElementById('shareClose').addEventListener('click', closeShare);
document.getElementById('shareBackdrop').addEventListener('click', closeShare);

document.querySelectorAll('.open-share').forEach(btn => {
  btn.addEventListener('click', () => {
    if (viewerSnap) openShare({ kind: 'viewer', entry: viewerSnap });
    else openShare({ kind: 'current' });
  });
});

// ── Viewer: someone else's round, a past round, or a round file ──

function isMyRoundId(id) {
  if (!id) return false;
  return state.round?.id === id || (state.archivedRounds || []).some(r => r.id === id);
}

function rememberSharedRound(snap) {
  if (isMyRoundId(snap.id)) return;
  const list = (state.sharedRounds || []).filter(r => !(snap.id && r.id === snap.id));
  list.unshift(publicSnapshot(snap));
  state.sharedRounds = list.slice(0, SHARED_ROUNDS_MAX);
  persistState();
}

function updateViewerBanner() {
  if (!viewerSnap) return;
  const banner = document.getElementById('viewerBanner');
  banner.classList.remove('stale', 'offline');
  document.getElementById('viewerBannerText').textContent = viewerBannerText(viewerSnap, new Date(), RULES_VERSION);
}

function enterRoundViewer(snap, source) {
  viewerSnap = snap;
  viewerSource = source;
  viewerState = snapshotToViewerState(snap, defaultState);
  viewerFailCount = 0;
  document.body.classList.add('viewer-mode');
  document.getElementById('viewerBanner').classList.remove('hidden');
  updateViewerBanner();
  clearInterval(viewerPollTimer);
  if ((source === 'link' || source === 'legacy') && !snap.final) {
    viewerPollTimer = setInterval(pollViewer, VIEWER_POLL_MS);
  }
  renderShareIndicators();
  switchTab('settlement');
}

function exitViewerMode() {
  viewerState = null;
  viewerSnap = null;
  viewerSource = null;
  clearInterval(viewerPollTimer);
  document.body.classList.remove('viewer-mode');
  document.getElementById('viewerBanner').classList.add('hidden');
  if (window.history.replaceState) window.history.replaceState({}, '', window.location.pathname);
  renderShareIndicators();
  switchTab('setup');
}

function rerenderActiveTab() {
  const tab = document.querySelector('.nav-tab.active')?.dataset.tab;
  if (tab === 'matches') renderMatches();
  else if (tab === 'detail') renderDetail();
  else if (tab === 'settlement') renderSettlement();
  else if (tab === 'scorecard') renderScorecard();
  if (state.scorecardOpen) renderTraditionalScorecard();
}

// A whole app state (old Go Live upload or a backup file) as a link-less snapshot.
function snapshotFromFullState(data) {
  const base = { ...structuredClone(defaultState), ...data, round: data.round?.startedAt ? { startedAt: data.round.startedAt } : null };
  const plain = buildRoundSnapshot(base, null, new Date());
  return { ...plain, totals: computeTotals(snapshotToViewerState(plain, defaultState)), updatedAt: null };
}

async function fetchLegacyRound(code) {
  const res = await fetch(`${WORKER_URL}/round/${encodeURIComponent(code)}`);
  if (!res.ok) return { status: res.status };
  const snap = sanitizeSnapshot({ ...snapshotFromFullState(await res.json()), legacyCode: code });
  return { status: 200, snap };
}

async function pollViewer() {
  const polled = viewerSnap;
  if (!polled) return;
  try {
    let next = null;
    if (polled.legacyCode) {
      const r = await fetchLegacyRound(polled.legacyCode);
      if (r.status === 200) next = r.snap;
      else if (r.status === 404) throw Object.assign(new Error('gone'), { gone: true });
    } else {
      const res = await fetch(`${WORKER_URL}/r/${polled.id}`);
      if (res.ok) next = sanitizeSnapshot(await res.json());
      else if (res.status === 404) throw Object.assign(new Error('gone'), { gone: true });
    }
    if (viewerSnap !== polled) return; // exited or switched rounds while waiting
    if (!next) throw new Error('failed');
    viewerFailCount = 0;
    viewerSnap = next;
    viewerState = snapshotToViewerState(next, defaultState);
    if (next.id) rememberSharedRound(next);
    updateViewerBanner();
    if (next.final) clearInterval(viewerPollTimer);
    rerenderActiveTab();
  } catch (e) {
    if (viewerSnap !== polled) return;
    viewerFailCount++;
    const banner = document.getElementById('viewerBanner');
    const text = document.getElementById('viewerBannerText');
    if (e.gone) {
      clearInterval(viewerPollTimer);
      banner.classList.add('offline');
      text.textContent = `${viewerSnap.owner}'s round · no longer available`;
    } else if (viewerFailCount >= 3) {
      banner.classList.add('stale');
      text.textContent = `${viewerBannerText(viewerSnap, new Date(), RULES_VERSION)} · connection lost`;
    }
  }
}

function showOpenStatus(message, isError) {
  const status = document.getElementById('joinStatus');
  status.textContent = message;
  status.className = `join-status${isError ? ' error' : ''}`;
}

async function openRoundLink(id, opts = {}) {
  if (state.round?.id === id) { switchTab('settlement'); return true; }
  const mineEntry = (state.archivedRounds || []).find(r => r.id === id);
  if (mineEntry) { enterRoundViewer(mineEntry, 'archive'); return true; }
  const cached = (state.sharedRounds || []).find(r => r.id === id);
  let message = 'Connection failed. Try again.';
  try {
    const res = await fetch(`${WORKER_URL}/r/${id}`);
    if (res.ok) {
      const snap = sanitizeSnapshot(await res.json());
      rememberSharedRound(snap);
      enterRoundViewer(snap, 'link');
      return true;
    }
    message = res.status === 404
      ? "This round isn't available. Ask the scorekeeper to share it again."
      : 'Could not load the round. Try again.';
  } catch (_) {}
  if (cached) { enterRoundViewer(cached, 'cache'); return true; }
  if (opts.fromUrl) switchTab('setup');
  showOpenStatus(message, true);
  return false;
}

async function openLegacyCode(code, opts = {}) {
  try {
    const r = await fetchLegacyRound(code);
    if (r.status === 200) { enterRoundViewer(r.snap, 'legacy'); return true; }
    if (opts.fromUrl) switchTab('setup');
    showOpenStatus(r.status === 404 ? 'Round not found. Old codes expire after 7 days.' : 'Could not load the round. Try again.', true);
  } catch (_) {
    if (opts.fromUrl) switchTab('setup');
    showOpenStatus('Connection failed. Try again.', true);
  }
  return false;
}

document.getElementById('viewerExit').addEventListener('click', exitViewerMode);

document.getElementById('joinBtn').addEventListener('click', async () => {
  const parsed = parseRoundInput(document.getElementById('joinCode').value);
  if (!parsed) { showOpenStatus("That doesn't look like a round link.", true); return; }
  showOpenStatus('Loading…', false);
  const ok = parsed.kind === 'link' ? await openRoundLink(parsed.id) : await openLegacyCode(parsed.code);
  if (ok) { showOpenStatus('', false); document.getElementById('joinCode').value = ''; }
});

// ── Round files ──

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function saveRoundFile(entry) {
  const owner = String(entry.owner || 'round').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'round';
  downloadJson({ kind: 'waialae-round', v: 1, round: publicSnapshot(entry) }, `waialae-round-${entry.date}-${owner}.json`);
}

function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => { try { resolve(JSON.parse(e.target.result)); } catch (err) { reject(err); } };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

// Opens a round file or a whole-phone backup read-only. Never replaces this phone's data.
async function openRoundFile(file) {
  let data;
  try { data = await readJsonFile(file); } catch (_) { alert('That file is not a round or a backup.'); return; }
  const found = roundFromFile(data);
  if (!found) { alert('That file is not a round or a backup.'); return; }
  let snap;
  if (found.kind === 'round') {
    snap = found.round;
  } else {
    snap = snapshotFromFullState(data);
    snap.id = data.round?.id || null;
    // Backups made before round links carry no start date; the file's date is the best guess.
    if (!data.round?.startedAt && file.lastModified) snap.date = localDateString(new Date(file.lastModified));
  }
  snap = sanitizeSnapshot(snap);
  rememberSharedRound(snap);
  enterRoundViewer(snap, 'file');
}

// ── Round history ──

function archiveCurrentRound() {
  if (!roundHasScores(state.scores, +state.gameType)) return;
  const snap = currentSnapshot();
  const entry = { ...snap, editKey: state.round.editKey, mine: true, needsUpload: syncStatus !== 'conflict' };
  state.archivedRounds.push(entry);
  retryArchiveUploads();
}

// Final uploads of past rounds that did not reach the server (offline at Reset).
async function retryArchiveUploads() {
  for (const entry of state.archivedRounds || []) {
    if (!entry.needsUpload || !entry.id || !entry.editKey) continue;
    const result = await uploadSnapshot(entry, entry.editKey);
    if (result !== 'error') { entry.needsUpload = false; persistState(); }
  }
}

function pastRoundCard(r, kind, index) {
  const total = r.totals && +r.gameType !== 6 ? r.totals.grand : null;
  const cls = total > 0 ? 'positive' : total < 0 ? 'negative' : '';
  const totalHtml = total === null ? '' : `<span class="past-round-total ${cls}">${total >= 0 ? '+' : ''}$${total}</span>`;
  const who = kind === 'shared' ? `${escapeHtml(r.owner || 'Shared')}'s round · ` : '';
  const status = r.final ? '' : ' · unfinished';
  return `
    <div class="past-round-card" data-kind="${kind}" data-index="${index}">
      <button type="button" class="past-round-open" data-act="open">
        <span class="past-round-header">
          <span class="past-round-date">${who}${formatRoundDate(r.date)}${status}</span>
          ${totalHtml}
        </span>
        <span class="past-round-players">${escapeHtml(r.players.map(p => p.name).join(', '))}</span>
      </button>
      <div class="past-round-actions">
        <button type="button" class="past-round-btn" data-act="share">Share</button>
        <button type="button" class="past-round-btn" data-act="file">Save file</button>
      </div>
    </div>`;
}

function renderPastRounds() {
  const container = document.getElementById('pastRoundsSection');
  const mine = state.archivedRounds || [];
  const shared = state.sharedRounds || [];
  if (!mine.length && !shared.length) { container.innerHTML = ''; return; }

  let html = '';
  if (mine.length) {
    html += '<div class="past-rounds-title">My rounds</div>';
    for (let i = mine.length - 1; i >= 0; i--) html += pastRoundCard(mine[i], 'mine', i);
  }
  if (shared.length) {
    html += '<div class="past-rounds-title">Shared with me</div>';
    shared.forEach((r, i) => { html += pastRoundCard(r, 'shared', i); });
  }
  container.innerHTML = html;

  container.querySelectorAll('.past-round-card').forEach(card => {
    const list = card.dataset.kind === 'mine' ? state.archivedRounds : state.sharedRounds;
    const entry = list[+card.dataset.index];
    card.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'file') saveRoundFile(entry);
        else if (act === 'share') openShare({ kind: card.dataset.kind === 'mine' ? 'archive' : 'viewer', entry });
        else if (card.dataset.kind === 'mine') enterRoundViewer(entry, 'archive');
        else if (entry.id) openRoundLink(entry.id);
        else enterRoundViewer(entry, 'file');
      });
    });
  });
}

document.getElementById('openRoundFile').addEventListener('change', (e) => {
  if (e.target.files[0]) openRoundFile(e.target.files[0]);
  e.target.value = '';
});

// Viewer-mode renderer wrappers: draw the viewed round without touching this phone's state.
function withViewerState(draw) {
  if (!viewerState) return draw();
  const own = state;
  viewerState.activeGame = own.activeGame;
  viewerState.activeMatch = own.activeMatch;
  state = viewerState;
  try {
    if (+state.activeMatch >= getMatchups().length) state.activeMatch = 0;
    draw();
  } finally {
    state = own;
  }
}

const _renderMatches = renderMatches;
const _renderDetail = renderDetail;
const _renderSettlement = renderSettlement;
const _renderScorecard = renderScorecard;
const _renderTraditionalScorecard = renderTraditionalScorecard;

renderMatches = () => withViewerState(_renderMatches);
renderDetail = () => withViewerState(_renderDetail);
renderSettlement = () => withViewerState(_renderSettlement);
renderTraditionalScorecard = () => withViewerState(_renderTraditionalScorecard);
renderScorecard = () => withViewerState(() => {
  _renderScorecard();
  if (!viewerState) return;
  document.querySelectorAll('.score-row').forEach(row => {
    row.style.pointerEvents = 'none';
    row.style.cursor = 'default';
  });
});

// ── Feedback ──────────────────────────────────────────────────────

const FEEDBACK_URL = `${WORKER_URL}/feedback`;
let feedbackType = 'feature';

function openFeedback() {
  syncViewportHeight();
  document.body.classList.add('feedback-open');
  const panel = document.getElementById('feedbackPanel');
  panel.classList.remove('feedback-hidden');
  panel.removeAttribute('inert');
  panel.setAttribute('aria-hidden', 'false');
  document.getElementById('feedbackBackdrop').classList.remove('feedback-hidden');
  document.getElementById('feedbackFab').classList.add('fb-open');
  document.getElementById('feedbackMessage').value = '';
  document.getElementById('feedbackStatus').textContent = '';
  document.getElementById('feedbackStatus').className = 'feedback-status';
  document.getElementById('feedbackSubmit').disabled = false;
  const hasRound = !!viewerSnap || roundHasScores(state.scores, +state.gameType);
  document.getElementById('feedbackAttachRow').classList.toggle('hidden', !hasRound);
  document.getElementById('feedbackAttach').checked = hasRound;
  feedbackType = 'feature';
  renderFeedbackPills();
}

function closeFeedback() {
  document.body.classList.remove('feedback-open');
  const panel = document.getElementById('feedbackPanel');
  panel.classList.add('feedback-hidden');
  panel.setAttribute('inert', '');
  panel.setAttribute('aria-hidden', 'true');
  document.getElementById('feedbackBackdrop').classList.add('feedback-hidden');
  document.getElementById('feedbackFab').classList.remove('fb-open');
}

function renderFeedbackPills() {
  document.querySelectorAll('#feedbackTypePills .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.value === feedbackType);
  });
}

document.getElementById('feedbackFab').addEventListener('click', openFeedback);
document.getElementById('feedbackBackdrop').addEventListener('click', closeFeedback);

document.querySelectorAll('#feedbackTypePills .pill').forEach(p => {
  p.addEventListener('click', () => {
    feedbackType = p.dataset.value;
    renderFeedbackPills();
  });
});

document.getElementById('markBackdrop').addEventListener('click', closeMarkSheet);
document.getElementById('markDone').addEventListener('click', () => applySettlementMark(markOtherAmount));
document.getElementById('markClear').addEventListener('click', () => applySettlementMark(null));
document.getElementById('markChips').addEventListener('click', e => {
  const btn = e.target.closest('[data-mark-amt]');
  if (!btn) return;
  applySettlementMark(+btn.dataset.markAmt);
});
document.getElementById('markMinus').addEventListener('click', () => {
  markOtherAmount -= (state.baseBet || 10);
  renderMarkChips(markOtherAmount);
});
document.getElementById('markPlus').addEventListener('click', () => {
  markOtherAmount += (state.baseBet || 10);
  renderMarkChips(markOtherAmount);
});

document.getElementById('feedbackSubmit').addEventListener('click', async () => {
  const marks = currentMarksPayload();
  let message = document.getElementById('feedbackMessage').value.trim();
  if (!message && marks.length) message = 'Settlement marks: ' + marks.length + ' line' + (marks.length === 1 ? '' : 's') + '.';
  if (!message) return;

  const btn = document.getElementById('feedbackSubmit');
  const status = document.getElementById('feedbackStatus');
  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    let roundId = null;
    let round = null;
    const attach = document.getElementById('feedbackAttach').checked || marks.length > 0;
    if (attach) {
      if (viewerSnap) {
        round = publicSnapshot(viewerSnap);
        roundId = viewerSnap.id || null;
      } else if (roundHasScores(state.scores, +state.gameType)) {
        const synced = await flushSync();
        round = currentSnapshot();
        roundId = synced === 'ok' ? round.id : null;
      }
    }
    const res = await fetch(FEEDBACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: feedbackType, message, roundId, round, marks: marks.length ? marks : undefined }),
    });
    if (!res.ok) throw new Error('Failed');
    status.textContent = 'Sent! Thanks for the feedback.';
    status.className = 'feedback-status success';
    btn.textContent = 'Send';
    setTimeout(closeFeedback, 1200);
  } catch (e) {
    status.textContent = 'Failed to send. Try again.';
    status.className = 'feedback-status error';
    btn.textContent = 'Send';
    btn.disabled = false;
  }
});

const calc = { front: '', back: '', h9: null, h18: null, stake: 10 };

function moneySigned(n) {
  if (n === 0 || n === null || n === undefined) return '$0';
  return (n > 0 ? '+' : '') + '$' + n;
}

function renderQuickCalc() {
  document.getElementById('calcFront').value = calc.front;
  document.getElementById('calcBack').value = calc.back;
  document.getElementById('calcStakeValue').textContent = `$${calc.stake}`;
  document.querySelectorAll('#calcH9 .pill').forEach(p => {
    p.classList.toggle('active', calc.h9 !== null && +p.dataset.value === calc.h9);
  });
  document.querySelectorAll('#calcH18 .pill').forEach(p => {
    p.classList.toggle('active', calc.h18 !== null && +p.dataset.value === calc.h18);
  });
  runQuickCalc();
}

function runQuickCalc() {
  const errEl = document.getElementById('calcError');
  const outEl = document.getElementById('calcResult');
  const hasAny = calc.front.trim() || calc.back.trim() || calc.h9 !== null || calc.h18 !== null;
  if (!hasAny) {
    errEl.hidden = true;
    errEl.textContent = '';
    outEl.innerHTML = '';
    return;
  }
  const front = parseStandingList(calc.front);
  const back = parseStandingList(calc.back);
  if (front.error) {
    errEl.hidden = false;
    errEl.textContent = 'Front 9: ' + front.error;
    outEl.innerHTML = '';
    return;
  }
  if (calc.h9 === null) {
    errEl.hidden = false;
    errEl.textContent = 'Pick hole 9: W, T, or L.';
    outEl.innerHTML = '';
    return;
  }
  if (back.error) {
    errEl.hidden = false;
    errEl.textContent = 'Back 9: ' + back.error;
    outEl.innerHTML = '';
    return;
  }
  if (calc.h18 === null) {
    errEl.hidden = false;
    errEl.textContent = 'Pick hole 18: W, T, or L.';
    outEl.innerHTML = '';
    return;
  }
  errEl.hidden = true;
  errEl.textContent = '';
  const r = settleGame({
    firstMain: front.main,
    h9: calc.h9,
    secondMain: back.main,
    h18: calc.h18,
    frontPresses: front.presses,
    backPresses: back.presses,
    stake: calc.stake
  });
  const rows = [['Front', r.first]];
  r.carried.forEach((a, i) => rows.push([`Front Press ${i + 1}`, a]));
  rows.push(['Back', r.second]);
  r.neu.forEach((a, i) => rows.push([`Back Press ${i + 1}`, a]));
  if (r.cap) rows.push(['Press-out cap', r.cap]);
  rows.push(['Overall', r.overall]);
  outEl.innerHTML = rows.map(([name, amt]) => {
    const cls = amt > 0 ? 'positive' : amt < 0 ? 'negative' : 'zero';
    return `<div class="calc-row"><span>${name}</span><span class="${cls}">${moneySigned(amt)}</span></div>`;
  }).join('') + `<div class="calc-row calc-total"><span>Total</span><span class="${r.total > 0 ? 'positive' : r.total < 0 ? 'negative' : 'zero'}">${moneySigned(r.total)}</span></div>`;
}

function bindQuickCalc() {
  const front = document.getElementById('calcFront');
  const back = document.getElementById('calcBack');
  front.addEventListener('input', () => { calc.front = front.value; runQuickCalc(); });
  back.addEventListener('input', () => { calc.back = back.value; runQuickCalc(); });
  document.querySelectorAll('#calcH9 .pill').forEach(p => {
    p.addEventListener('click', () => { calc.h9 = +p.dataset.value; renderQuickCalc(); });
  });
  document.querySelectorAll('#calcH18 .pill').forEach(p => {
    p.addEventListener('click', () => { calc.h18 = +p.dataset.value; renderQuickCalc(); });
  });
  document.getElementById('calcStakeMinus').addEventListener('click', () => {
    calc.stake = Math.max(1, calc.stake - 5);
    renderQuickCalc();
  });
  document.getElementById('calcStakePlus').addEventListener('click', () => {
    calc.stake += 5;
    renderQuickCalc();
  });
  document.getElementById('calcReset').addEventListener('click', () => {
    calc.front = '';
    calc.back = '';
    calc.h9 = null;
    calc.h18 = null;
    calc.stake = 10;
    renderQuickCalc();
  });
}

document.querySelectorAll('.open-scorecard').forEach(btn => {
  btn.addEventListener('click', openScorecard);
});
document.getElementById('scorecardClose').addEventListener('click', closeScorecard);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.scorecardOpen) {
    e.preventDefault();
    closeScorecard();
  }
});

// ── Init ──────────────────────────────────────────────────────────

bindQuickCalc();
const reopenScorecard = !!state.scorecardOpen;
switchTab(state.activeTab);
if (reopenScorecard) openScorecard();

// Open a round link (?round=<id>) or an old Go Live code (?r=CODE).
(function openFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('round');
  const code = params.get('r');
  const parsed = id ? parseRoundInput(id) : null;
  if (parsed?.kind === 'link') openRoundLink(parsed.id, { fromUrl: true });
  else if (code) openLegacyCode(code.toUpperCase(), { fromUrl: true });
})();

scheduleSync();
