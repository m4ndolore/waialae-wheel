// 4/5/6-player pairings and player ledger (FN-01)
// Run: node tests/matchups.test.js

const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function extractFn(name) {
  const start = appSrc.indexOf(`function ${name}(`);
  if (start < 0) return null;
  let i = appSrc.indexOf('{', start);
  let depth = 0;
  for (; i < appSrc.length; i++) {
    if (appSrc[i] === '{') depth++;
    else if (appSrc[i] === '}') {
      depth--;
      if (depth === 0) return appSrc.slice(start, i + 1);
    }
  }
  return null;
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

eval(extractFn('matchupsFor'));
eval(extractFn('playerSignedAmounts'));
eval(extractFn('nameInitials'));
eval(extractFn('matchInitials'));
eval(extractFn('matchTitle'));
const MATCH_TITLE_MAX = 30;

const names4 = ['Magoo', 'Ali', 'Gary', 'Sang'];
const m4 = matchupsFor(4, names4, 0, 1);
eq('4-player one match', m4.length, 1);
eq('4-player teams', [m4[0].teamA, m4[0].teamB], [[0, 1], [2, 3]]);

const names5 = ['Magoo', 'Ali', 'Gary', 'Sang', 'Pat'];
const m5 = matchupsFor(5, names5, 0, 1);
eq('5-player three wheel matches', m5.length, 3);
eq('5-player wheel always team A', m5.map(m => m.teamA), [[0, 1], [0, 1], [0, 1]]);
eq('5-player others rotate', m5.map(m => m.teamB), [[2, 3], [2, 4], [3, 4]]);

const names6 = ['Magoo', 'Ali', 'Gary', 'Sang', 'Pat', 'Lee'];
const m6 = matchupsFor(6, names6, 0, 1);
eq('6-player three pairings', m6.length, 3);
eq('6-player pairings', m6.map(m => m.pairing), ['A vs B', 'A vs C', 'B vs C']);
eq('6-player A vs B', [m6[0].teamA, m6[0].teamB], [[0, 1], [2, 3]]);
eq('6-player A vs C', [m6[1].teamA, m6[1].teamB], [[0, 1], [4, 5]]);
eq('6-player B vs C', [m6[2].teamA, m6[2].teamB], [[2, 3], [4, 5]]);
eq('6-player label uses names', m6[0].label, 'Magoo + Ali vs Gary + Sang');

const amounts = playerSignedAmounts([10, 20, 30], m6);
eq('6-player A gets A-B plus A-C', [amounts[0], amounts[1]], [30, 30]);
eq('6-player B gets minus A-B plus B-C', [amounts[2], amounts[3]], [20, 20]);
eq('6-player C gets minus A-C minus B-C', [amounts[4], amounts[5]], [-50, -50]);
eq('6-player ledger sums to zero', amounts.reduce((s, v) => s + v, 0), 0);

const a4 = playerSignedAmounts([40], m4);
eq('4-player team A both +match', [a4[0], a4[1]], [40, 40]);
eq('4-player team B both -match', [a4[2], a4[3]], [-40, -40]);


// Match titles: names when they fit, initials when they do not.
{
  const n6 = ['Magoo', 'Greg', 'James', 'Gerry', 'Ali', 'Sang'];
  const t6 = matchupsFor(6, n6, 0, 1);
  eq('title uses names', matchTitle(t6[0], n6), 'Magoo + Greg vs James + Gerry');
  const long = ['Magoo', 'Gregory Smith', 'James', 'Gerry Watanabe', 'Ali', 'Sang'];
  const tl = matchupsFor(6, long, 0, 1);
  eq('long names fall back to initials', matchTitle(tl[0], long), 'MGS vs JGW');
  eq('initials for pills', matchInitials(t6[2], n6), 'JG vs AS');
}

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall passed');
