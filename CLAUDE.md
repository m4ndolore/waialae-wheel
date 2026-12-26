# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Waialae Wheel Bet Tracker v2 — a golf betting calculator for simultaneous wheel matches at Waialae Country Club. Vanilla JavaScript SPA with no dependencies, no build system, no package manager.

## Running

Open `index.html` in a browser. No server, build step, or install required.

## Deployment

`./deploy.sh` deploys the site to Cloudflare Pages and the worker in `worker/` (round links and feedback). Deploy the worker first when its routes change. `GET /feedback` needs the `ADMIN_TOKEN` worker secret.

## Architecture

Three files, flat structure:

- `index.html` — markup and layout
- `app.js` — all logic: state management, game calculations, DOM rendering
- `styles.css` — styling

**State model:** Single `state` object persisted to `localStorage` under key `'waialaeWheelTrackerV2'`. All mutations call `save()` then re-render affected sections.

**Rendering:** Imperative DOM manipulation via `render()` and sub-renderers (`renderPlayers`, `renderHole`, `renderHoleResults`, `renderTracker`, `renderSettlement`). No virtual DOM or templating.

**Game logic flow:**
1. `dotOnHole(playerIndex, hole)` — handicap stroke allocation using Waialae's hole difficulty index
2. `net(playerIndex, holeIndex)` — gross score minus dots
3. `getMatchups()` — generates team pairings (2v2 for 4-player, 3 wheel matches for 5-player, A vs B / A vs C / B vs C for 6-player)
4. `resultForHole(hidx, game, matchIndex)` — determines hole winner (+1/-1/0) for low net or aggregate
5. `runSegment(game, matchIndex, name, start, end, value)` — tracks a betting line across holes, auto-pressing at 2-down
6. `buildLines(game, matchIndex)` — assembles front/back/overall lines with press rules for holes 9 and 18

## Domain Rules

- **Wheel format:** One or two "wheel" players rotate as partners against all other pair combinations
- **4-player:** Straight 2v2 (players 1+2 vs players 3+4), no wheel
- **5-player:** 2 wheel players create 3 matches against the 3 combinations of the other 3 players
- **6-player:** Three fixed teams of two (A=1+2, B=3+4, C=5+6). Three simultaneous matches: A vs B, A vs C, B vs C. Each pairing has independent low net and aggregate. Player ledger is the signed sum of the two matches that player is in.
- **Dots:** Lowest handicap gets zero; others receive strokes on holes where their handicap difference ≥ hole's difficulty index
- **Auto-press:** Each line (main or press) can spawn at most one child press, triggered when either team goes 2 down. Once a line has spawned its press, it never spawns another regardless of subsequent status changes. Only FRONT_9 and BACK_9 lines create presses. No OVERALL presses.
- **Press perspective:** Each press determines its `pressWinningTeam` from its own running status. Qualification and carry evaluate from that team's perspective.
- **Closing-hole settlement (new presses on a nine):** `settleClosingPresses`, used by both the scoring engine and the calculator. Use final main and press standings. Count each team's winning presses. The team that wins the closing hole cancels the other team's winning presses; its presses matched one-for-one against them pay face value; its unmatched presses double. If that team lost the main, the doubling bonus is limited to one main bet. Tie the closing hole → a press pays face value if its winner won or tied the main, else 0. Pushed presses pay 0 and do not carry. Magoo, 22 Dec 2026; amends spec v1.0. Required results: Dec 11 low net $40 + aggregate $30; latest round low net $20 + aggregate $70.
- **Carried front press:** Qualifying first-nine presses carry; they do not settle at the turn. Lose the back main → dead. Win or tie the back, then win 18 → double the carried value; otherwise retain. Losing 18 does not kill a surviving carried press.
- **No press-out:** Second-nine main + new back presses cannot produce a net loss for the main winner. If they would reverse the main, clamp that group to 0 with a visible "Press-out cap" adjustment. Do not cap carried front presses, overall, or the front main. Tied back main: no cap.
- **Base bets:** Front $baseBet, Back $baseBet, Overall $baseBet×2; settle flat (win/lose/push, not by margin). Overall is the signed sum of the two mains; no overall presses.
- **Live score banner:** Current nine only (front on 1–9, back on 10–18). No overall rows. Standings as of the viewed hole, including after the nine has settled. Closing-hole 9/18 keep raw main and press standings visible.
- **Traditional scorecard:** Scorecard in each tab header opens a read-only 18-hole grid (gross, gold dots, gross/net total) above the bottom nav. Landscape: players as rows, holes as columns. Portrait: holes as rows, players as columns. Dots and net use each player's full course handicap (`holeDots(hcp, SI)`), not the game's low-man relative strokes. No betting chrome. Does not change settlement.
- **Settlement tab:** This round is the payout from entered scores. Each line is a receipt: standing after the name (`Front 2UP`, `Back AS`), one-sentence why, money on the right. AS shows `Push` instead of `settled`. Scorekeeper taps a dollar to mark what the line should pay; marks stay on the phone and ride along with Feedback. They do not change payouts or public snapshots. Viewer is read-only. Optional calculator is a collapsed scratch pad (`#quickCalc`); it does not read or write round state. Front/back standing lists (first token = main, rest = presses), hole 9/18 W/T/L, stake. Uses `settleGame`.
- **Round links:** Each round has a random 8-character `id` (public link `/?round=<id>`) and a 32-character `editKey` that never leaves the scorekeeper's phone; the worker keeps only its SHA-256. Uploads send a snapshot of the round only (no saved groups or other rounds), debounced 10 s, immediately when the round becomes final. Share lives on the Score and Settle headers and on Past Rounds cards. Links open read-only on Settle. Opened links go to Shared with me. Round files and old whole-phone exports open read-only and never replace data; only Restore backup replaces it. Bump `RULES_VERSION` in `app.js` whenever settlement rules change. Design: `docs/plans/2026-12-21-round-links-design.md`. Run `node tests/sharing.test.js` and `node tests/worker.test.mjs` after sharing or worker changes.
- **Source of truth:** `docs/Waialae_Master_Specification_v1.0.pdf`. Run `node tests/settlement.test.js` after settlement changes. Run `node tests/scorecard.test.js` after scorecard helper changes. Run `node tests/matchups.test.js` after pairing changes.
