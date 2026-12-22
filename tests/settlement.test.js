// Pure settlement tests for Waialae Master Specification v1.0
// Run: node tests/settlement.test.js

function qualifyPress(mainFromWinner, closeFromWinner, stake) {
  if (closeFromWinner > 0) {
    const decided = Math.abs(mainFromWinner - closeFromWinner) >= 2;
    return decided ? 2 * stake : stake;
  }
  if (closeFromWinner === 0 && mainFromWinner >= 0) return stake;
  return 0;
}

function settleFrontPress(pressStanding, firstMain, h9, secondMain, h18, stake) {
  if (pressStanding === 0) return { amount: 0, state: 'pushed at 9', carried: false, value: stake };
  const w = Math.sign(pressStanding);
  const v = qualifyPress(w * firstMain, w * h9, stake);
  if (v === 0) return { amount: 0, state: 'erased at 9', carried: false, value: stake };
  if (secondMain === undefined || secondMain === null) {
    return { amount: null, state: 'carried', carried: true, value: v, w };
  }
  if (w * secondMain < 0) return { amount: 0, state: 'erased (lost back)', carried: true, value: v, w };
  if (h18 === null || h18 === undefined) {
    return { amount: null, state: 'carried', carried: true, value: v, w };
  }
  if (w * h18 > 0) return { amount: w * (2 * v), state: 'doubled at 18', carried: true, value: 2 * v, w };
  return { amount: w * v, state: 'paid at 18', carried: true, value: v, w };
}

function settleBackPress(pressStanding, secondMain, h18, stake) {
  if (pressStanding === 0) return { amount: 0, state: 'pushed at 18' };
  const w = Math.sign(pressStanding);
  const v = qualifyPress(w * secondMain, w * h18, stake);
  if (v === 0) return { amount: 0, state: 'erased at 18', w };
  return { amount: w * v, state: v === 2 * stake ? 'doubled at 18' : 'paid at 18', w, value: v };
}

function pressOutCap(secondMain, secondPayout, backPressPayouts) {
  if (!secondMain) return 0;
  const group = secondPayout + backPressPayouts;
  if (group * secondMain < 0) return -group;
  return 0;
}

function settleGame(input) {
  const { firstMain, h9, secondMain, h18, frontPresses, backPresses, stake } = input;
  const first = Math.sign(firstMain) * stake;
  const second = Math.sign(secondMain) * stake;
  const overall = Math.sign(firstMain + secondMain) * 2 * stake;
  const carried = frontPresses.map(p => settleFrontPress(p, firstMain, h9, secondMain, h18, stake).amount);
  const neu = backPresses.map(p => settleBackPress(p, secondMain, h18, stake).amount);
  const newSum = neu.reduce((a, b) => a + b, 0);
  const cap = pressOutCap(secondMain, second, newSum);
  const total = first + carried.reduce((a, b) => a + b, 0) + second + newSum + cap + overall;
  return { first, second, overall, carried, neu, cap, total };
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

const stake = 10;

// Qualification table from press winner's perspective
eq('qualify win+lose close', qualifyPress(1, -1, stake), 0);
eq('qualify win+tie close', qualifyPress(1, 0, stake), 10);
eq('qualify win+win close, main AS entering', qualifyPress(1, 1, stake), 10);
eq('qualify tie+lose close', qualifyPress(0, -1, stake), 0);
eq('qualify tie+tie close', qualifyPress(0, 0, stake), 10);
eq('qualify tie+win close, main 1DN entering', qualifyPress(0, 1, stake), 10);
eq('qualify lose+lose close', qualifyPress(-1, -1, stake), 0);
eq('qualify lose+tie close', qualifyPress(-1, 0, stake), 0);
eq('qualify lose+win close, main 2DN entering (rescue)', qualifyPress(-1, 1, stake), 20);
eq('qualify main 1UP entering, win close', qualifyPress(2, 1, stake), 10);
eq('qualify main 2UP entering, win close', qualifyPress(3, 1, stake), 20);
eq('qualify main 3DN entering, win close', qualifyPress(-2, 1, stake), 20);

// Dec 11 2026 aggregate (section 4)
{
  const r = settleGame({
    firstMain: 2, h9: -1, secondMain: 0, h18: 1,
    frontPresses: [0, -2], backPresses: [2, 0], stake
  });
  eq('dec11 agg front main', r.first, 10);
  eq('dec11 agg fp1 push', r.carried[0], 0);
  eq('dec11 agg fp2 lost 9 back tied', r.carried[1], -20);
  eq('dec11 agg back main', r.second, 0);
  eq('dec11 agg bp1 won 18, back AS entering', r.neu[0], 10);
  eq('dec11 agg bp2 push', r.neu[1], 0);
  eq('dec11 agg overall', r.overall, 20);
  eq('dec11 agg total', r.total, 20);
}

// Dec 11 2026 low net
{
  const r = settleGame({
    firstMain: 2, h9: -1, secondMain: 1, h18: 0,
    frontPresses: [0, -2], backPresses: [-1], stake
  });
  eq('dec11 ln front main', r.first, 10);
  eq('dec11 ln fp1 push', r.carried[0], 0);
  eq('dec11 ln fp2 killed by back loss', r.carried[1], 0);
  eq('dec11 ln back main', r.second, 10);
  eq('dec11 ln bp1 opponents lost back tied 18', r.neu[0], 0);
  eq('dec11 ln overall', r.overall, 20);
  eq('dec11 ln total', r.total, 40);
}

// Earlier low net: front 1DN, winning press doubled on 9, back 2UP, presses AS+2UP, 18 tied, overall 1UP
{
  const r = settleGame({
    firstMain: -1, h9: 1, secondMain: 2, h18: 0,
    frontPresses: [2], backPresses: [0, 2], stake
  });
  eq('earlier ln front main', r.first, -10);
  eq('earlier ln rescued press doubled 9', r.carried[0], 20);
  eq('earlier ln back main', r.second, 10);
  eq('earlier ln bp push', r.neu[0], 0);
  eq('earlier ln bp 2up tied 18', r.neu[1], 10);
  eq('earlier ln overall', r.overall, 20);
  eq('earlier ln total', r.total, 50);
}

// Carried press: front 1UP entering 9, win 9 → face; win back, win 18 → double
{
  const r = settleFrontPress(2, 2, 1, 2, 1, stake);
  eq('carried face then double', r.amount, 20);
}

// Carried press: front 2DN entering 9, win 9 → double; win back, win 18 → 4x
{
  const r = settleFrontPress(2, -1, 1, 2, 1, stake);
  eq('carried double double', r.amount, 40);
}

// Magoo's round, Dec 2026 aggregate back nine (A vs B).
// Entering 18: back main AS, press 1 2DN, press 2 AS. Won 18: 1UP, 1DN, 1UP.
// Back main undecided entering 18, so press 2 pays face value.
{
  const r = settleBackPress(1, 1, 1, stake);
  eq('magoo bp2 face value, back AS entering 18', r.amount, 10);
  eq('magoo bp2 state', r.state, 'paid at 18');
  eq('magoo bp1 opponents lost 18', settleBackPress(-1, 1, 1, stake).amount, 0);
}

// Carried press: lose back → dead even if win 18
{
  const r = settleFrontPress(2, 2, 1, -2, 1, stake);
  eq('carried dead on lost back', r.amount, 0);
}

// New back press cannot press out a won nine
{
  const cap = pressOutCap(2, 10, -20);
  eq('press-out cap', cap, 10);
}
{
  const cap = pressOutCap(0, 0, -20);
  eq('no cap when back tied', cap, 0);
}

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
function strip(s) {
  return s.replace(/\s+/g, ' ').trim();
}
eq('app.js qualifyPress in sync', strip(extractFn('qualifyPress')), strip(qualifyPress.toString()));
eq('app.js pressOutCap in sync', strip(extractFn('pressOutCap')), strip(pressOutCap.toString()));
eq('app.js settleGame in sync', strip(extractFn('settleGame')), strip(settleGame.toString()));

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
  eq('calculator spec example total', r.total, 20);
}

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('\nall passed');
