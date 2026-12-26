// Settlement tests: Waialae Master Specification v1.0, press settlement
// revised by Magoo 22 Dec 2026. Functions are loaded from app.js.
// Run: node tests/settlement.test.js

const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
function extractFn(name) {
  const start = appSrc.indexOf(`function ${name}(`);
  if (start < 0) {
    failed++;
    console.error('FAIL missing ' + name + ' in app.js');
    return '';
  }
  let i = appSrc.indexOf('{', start);
  let depth = 0;
  for (; i < appSrc.length; i++) {
    if (appSrc[i] === '{') depth++;
    else if (appSrc[i] === '}') {
      depth--;
      if (depth === 0) return appSrc.slice(start, i + 1);
    }
  }
  return '';
}
eval(extractFn('settleClosingPresses'));
eval(extractFn('pressOutCap'));
eval(extractFn('carryFrontPresses'));
eval(extractFn('settleGame'));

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

const stake = 10;
const amounts = r => r.map(o => o.amount);

// Magoo's required examples (22 Dec 2026). Our perspective, a new nine's
// main and presses at the closing hole, no carried presses or overall.
function nine(main, close, presses) {
  const second = Math.sign(main) * stake;
  const p = amounts(settleClosingPresses(main, close, presses, stake)).reduce((a, b) => a + b, 0);
  const cap = pressOutCap(main, second, p);
  return { main: second, presses: p + cap, total: second + p + cap };
}
eq('ex1 3UP,1UP win', nine(4, 1, [2]), { main: 10, presses: 20, total: 30 });
eq('ex2 3UP,1UP tie', nine(3, 0, [1]), { main: 10, presses: 10, total: 20 });
eq('ex3 3UP,1UP lose', nine(2, -1, [0]), { main: 10, presses: 0, total: 10 });
eq('ex4 2UP,AS win', nine(3, 1, [1]), { main: 10, presses: 20, total: 30 });
eq('ex5 2UP,AS lose', nine(1, -1, [-1]), { main: 10, presses: -10, total: 0 });
eq('ex6 AS,2DN,AS win', nine(1, 1, [-1, 1]), { main: 10, presses: 10, total: 20 });
eq('ex7 1DN,1UP,1DN win', nine(0, 1, [2, 0]), { main: 0, presses: 20, total: 20 });

// Closing-hole rules
eq('win close cancels other side', amounts(settleClosingPresses(2, 1, [-1, 1], stake)), [0, 10]);
eq('two of ours, one of theirs', amounts(settleClosingPresses(2, 1, [1, -1, 2], stake)), [10, 0, 20]);
eq('lose close erases ours', amounts(settleClosingPresses(2, -1, [1], stake)), [0]);
eq('tie close, main won', amounts(settleClosingPresses(1, 0, [1], stake)), [10]);
eq('tie close, main tied', amounts(settleClosingPresses(0, 0, [1], stake)), [10]);
eq('tie close, main lost', amounts(settleClosingPresses(-1, 0, [1], stake)), [0]);
eq('tie close, both sides', amounts(settleClosingPresses(1, 0, [1, -1], stake)), [10, 0]);
eq('lost main, one unmatched doubles', amounts(settleClosingPresses(-1, 1, [2], stake)), [20]);
eq('lost main, bonus limited to one main bet', amounts(settleClosingPresses(-3, 1, [2, 1], stake)), [20, 10]);
eq('pushed press pays 0', settleClosingPresses(1, 1, [0], stake)[0].outcome, 'push');

// Carried front presses keep their survival and 18 doubling rules
eq('carried double double', carryFrontPresses([2], 2, 1, 2, 1, stake)[0].amount, 40);
eq('carried dead on lost back', carryFrontPresses([2], 2, 1, -2, 1, stake)[0].amount, 0);
eq('carried face, tied back, lost 18', carryFrontPresses([1], 3, 0, 0, -1, stake)[0].amount, 10);

// Dec 11 2026: low net $40, aggregate $30, total $70
{
  const ln = settleGame({ firstMain: 2, h9: -1, secondMain: 1, h18: 0, frontPresses: [0, -2], backPresses: [-1], stake });
  const agg = settleGame({ firstMain: 2, h9: -1, secondMain: 0, h18: 1, frontPresses: [0, -2], backPresses: [2, 0], stake });
  eq('dec11 agg fp2 doubled at 9, tied back', agg.carried[1], -20);
  eq('dec11 agg bp1 unmatched, back tied', agg.neu[0], 20);
  eq('dec11 low net', ln.total, 40);
  eq('dec11 aggregate', agg.total, 30);
  eq('dec11 total', ln.total + agg.total, 70);
}

// Latest round, Dec 2026 (A vs B): low net $20, aggregate $70, total $90
{
  const ln = settleGame({ firstMain: 5, h9: 1, secondMain: -1, h18: -1, frontPresses: [3, 1], backPresses: [1], stake });
  const lnTie18 = settleGame({ firstMain: 5, h9: 1, secondMain: -1, h18: 0, frontPresses: [3, 1], backPresses: [1], stake });
  const agg = settleGame({ firstMain: 3, h9: 0, secondMain: 1, h18: 1, frontPresses: [1], backPresses: [-1, 1], stake });
  eq('latest agg fp1 face at 9, doubled at 18', agg.carried[0], 20);
  eq('latest agg bp2 matched, face value', agg.neu, [0, 10]);
  eq('latest low net', ln.total, 20);
  eq('latest low net if 18 tied', lnTie18.total, 20);
  eq('latest aggregate', agg.total, 70);
  eq('latest total', ln.total + agg.total, 90);
}

// Earlier low net: front 1DN, winning press won 9, back 2UP, presses AS+2UP, 18 tied
{
  const r = settleGame({ firstMain: -1, h9: 1, secondMain: 2, h18: 0, frontPresses: [2], backPresses: [0, 2], stake });
  eq('earlier ln press doubled at 9 on lost front', r.carried[0], 20);
  eq('earlier ln total', r.total, 50);
}

eq('press-out cap', pressOutCap(2, 10, -20), 10);
eq('no cap when back tied', pressOutCap(0, 0, -20), 0);

eval(extractFn('parseStandingToken'));
eval(extractFn('parseStandingList'));
eval(extractFn('parseClose'));

eq('parse 2UP', parseStandingToken('2UP'), 2);
eq('parse 2dn spaced', parseStandingToken('2 dn'), -2);
eq('parse AS', parseStandingToken('AS'), 0);
eq('parse +2', parseStandingToken('+2'), 2);
eq('parse junk', parseStandingToken('up2'), null);
eq('parse list spec example front', parseStandingList('2UP, AS, 2DN'), { main: 2, presses: [0, -2] });
eq('parse list spec example back', parseStandingList('AS, 2UP, AS'), { main: 0, presses: [2, 0] });
eq('parse list main only', parseStandingList('1UP'), { main: 1, presses: [] });
eq('parse list empty', parseStandingList('').error ? true : false, true);
eq('parse list malformed', parseStandingList('2UP, no').error ? true : false, true);
eq('parse close W', parseClose('W'), 1);
eq('parse close T', parseClose('T'), 0);
eq('parse close L', parseClose('lose'), -1);

eval(extractFn('st'));
eval(extractFn('settlementLineCopy'));
eq('line 2UP keeps money', settlementLineCopy({
  name: 'Front', kind: 'main', end: 9, status: { 9: 2 }, note: '',
  final: { state: 'settled', amount: 10 }
}), { left: 'Front 2UP', right: '+$10' });
eq('line AS shows Push', settlementLineCopy({
  name: 'Back', kind: 'main', end: 18, status: { 18: 0 }, note: '',
  final: { state: 'settled', amount: 0 }
}), { left: 'Back AS', right: 'Push' });
eq('press standing plus note', settlementLineCopy({
  name: 'Front Press 1', kind: 'press', end: 9, status: { 9: -2 }, note: 'doubled at 9',
  final: { state: 'doubled at 18', amount: -20 }
}), { left: 'Front Press 1 2DN (doubled at 9)', right: '$-20' });
eq('erased press keeps state', settlementLineCopy({
  name: 'Back Press 1', kind: 'press', end: 18, status: { 18: 2 }, note: '',
  final: { state: 'erased at 18', amount: 0 }
}), { left: 'Back Press 1 2UP', right: 'erased at 18' });

{
  const front = parseStandingList('2UP, AS, 2DN');
  const back = parseStandingList('AS, 2UP, AS');
  const r = settleGame({
    firstMain: front.main, h9: parseClose('L'),
    secondMain: back.main, h18: parseClose('W'),
    frontPresses: front.presses, backPresses: back.presses, stake
  });
  eq('calculator spec example total', r.total, 30);
}

eval(extractFn('settlementWhy'));
eq('why won nine', settlementWhy({
  name: 'Front', kind: 'main', final: { state: 'settled', amount: 10 }
}), 'Won this nine');
eq('why lost nine', settlementWhy({
  name: 'Back', kind: 'main', final: { state: 'settled', amount: -10 }
}), 'Lost this nine');
eq('why tied nine', settlementWhy({
  name: 'Front', kind: 'main', final: { state: 'settled', amount: 0 }
}), 'Tied this nine');
eq('why overall won', settlementWhy({
  name: 'Overall', kind: 'main', final: { state: 'settled', amount: 20 }
}), 'Won the 18');
eq('why press dead on back', settlementWhy({
  name: 'Front Press 1', kind: 'press', final: { state: 'erased (lost back)', amount: 0 }
}), 'Lost the back. Press is dead.');
eq('why doubled at 18', settlementWhy({
  name: 'Front Press 1', kind: 'press', note: 'doubled at 9',
  final: { state: 'doubled at 18', amount: 40 }
}), 'Doubled at 9 and at 18');
eq('why paid at 18 carried', settlementWhy({
  name: 'Front Press 1', kind: 'press', note: 'carried at 9', carried: true,
  final: { state: 'paid at 18', amount: 10 }
}), 'Carried from the front. Pays as-is.');
eq('why cap', settlementWhy({
  name: 'Press-out cap', kind: 'adjustment', final: { state: 'no press-out', amount: 10 }
}), 'Back nine cannot reverse the winner');
eq('why erased at 9', settlementWhy({
  name: 'Front Press 1', kind: 'press', final: { state: 'erased at 9', amount: 0 }
}), 'Lost 9. Off the card.');

eval(extractFn('settlementLineKey'));
eq('line key', settlementLineKey(0, 'lowNet', 'Front Press 1'), '0:lowNet:Front Press 1');
eval(extractFn('markChipAmounts'));
eq('chip amounts at $10', markChipAmounts(10), [-40, -20, -10, 0, 10, 20, 40]);

eval(extractFn('setSettlementMark'));
eval(extractFn('receiptTotal'));
eval(extractFn('settlementMarksPayload'));
{
  let marks = {};
  marks = setSettlementMark(marks, '0:lowNet:Front Press 1', 0);
  eq('set mark', marks['0:lowNet:Front Press 1'].amount, 0);
  marks = setSettlementMark(marks, '0:lowNet:Front Press 1', 0);
  eq('same amount keeps the mark', Object.keys(marks).length, 1);
  marks = setSettlementMark(marks, '0:lowNet:Front Press 1', null);
  eq('null clears the mark', marks, {});
}

{
  const lines = [
    { name: 'Front', final: { amount: 10 } },
    { name: 'Front Press 1', final: { amount: 20 } },
    { name: 'Overall', final: { amount: 20 } },
  ];
  eq('app total ignores missing marks', receiptTotal(lines, {}, 0, 'lowNet'), 50);
  const marks = setSettlementMark({}, '0:lowNet:Front Press 1', 0);
  eq('marked total uses Magoo amount on that line', receiptTotal(lines, marks, 0, 'lowNet'), 30);
  eq('payload names the app and the mark', settlementMarksPayload(marks, [{
    index: 0,
    games: {
      lowNet: {
        lines: [
          { name: 'Front Press 1', kind: 'press', status: { 9: 2 }, end: 9, note: 'doubled at 9',
            final: { state: 'doubled at 18', amount: 20 } },
        ]
      }
    }
  }]), [{
    match: 0,
    game: 'lowNet',
    line: 'Front Press 1',
    app: 20,
    marked: 0,
    why: 'Doubled at 9 and at 18',
  }]);
}

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall passed');
