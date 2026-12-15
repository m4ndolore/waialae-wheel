// Traditional scorecard helpers (feature #9)
// Run: node tests/scorecard.test.js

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

eval(extractFn('holeDots'));
eval(extractFn('playerRoundTotals'));
eval(extractFn('escapeHtml'));
eval(extractFn('scorecardHoleCell'));
eval(extractFn('buildScorecardHTML'));

const si = [13,11,5,17,1,9,3,7,15,14,10,6,12,8,2,18,4,16];

eq('no strokes', holeDots(0, 1), 0);
eq('7 strokes on index 1 (hardest)', holeDots(7, 1), 1);
eq('7 strokes on index 7', holeDots(7, 7), 1);
eq('7 strokes on index 8', holeDots(7, 8), 0);
eq('two-dot hole: 19 vs index 1', holeDots(19, 1), 2);
eq('full lap every hole plus remainder', holeDots(18, 18), 1);

const scores = Array.from({length: 18}, () => [null, null]);
scores[0][0] = 4;
scores[1][0] = 5;
const dots = si.map(idx => holeDots(7, idx));
eq('partial round totals', playerRoundTotals(scores, 0, dots), { gross: 9, net: 9 - dots[0] - dots[1] });
eq('empty player totals', playerRoundTotals(scores, 1, dots), null);

const players = [
  {name: 'Magoo', hcp: 7},
  {name: 'Rich', hcp: 10}
];
const html = buildScorecardHTML(players, scores, si);
eq('no betting chrome $', html.includes('$'), false);
eq('no UP', /\bUP\b/.test(html), false);
eq('no DN', /\bDN\b/.test(html), false);
eq('no Low Net', html.includes('Low Net'), false);
eq('no Aggregate', html.includes('Aggregate'), false);
eq('no Press', /Press/i.test(html), false);
eq('player names', html.includes('Magoo') && html.includes('Rich'), true);
eq('hcp cells', html.includes('card-hcp">7<') && html.includes('card-hcp">10<'), true);
eq('gross 4 on hole 1', html.includes('card-gross">4<'), true);
eq('empty total is em dash', html.includes('—'), true);
eq('landscape layout present', html.includes('trad-card-landscape'), true);
eq('portrait layout present', html.includes('trad-card-portrait'), true);
eq('portrait players as columns', html.includes('card-player'), true);

const magooRow = html.match(/<tr><th class="card-name">Magoo[\s\S]*?<\/tr>/)[0];
eq('lowest hcp still gets full-hcp dots', (magooRow.match(/class="card-dots/g) || []).length, 7);
const scores18 = Array.from({ length: 18 }, () => [4, 5]);
const magooDots = si.map(idx => holeDots(7, idx));
eq('full 18 net is gross minus course hcp', playerRoundTotals(scores18, 0, magooDots), { gross: 72, net: 65 });
eq('course hcp 7 is seven strokes', magooDots.reduce((a, b) => a + b, 0), 7);

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall passed');
