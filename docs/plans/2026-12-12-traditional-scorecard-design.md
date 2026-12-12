# Traditional Scorecard (Feature #9)

**Date:** 2026-12-12  
**Spec:** Waialae Master Specification v1.1, revised feature #9  
**Status:** Design locked. Not implemented.

## Objective

Show everyone’s entire round at a glance, the way a physical golf scorecard does. Review only. No betting, no extra statistics, no new handicap math, no change to the settlement engine.

## Where it lives

- **Score** stays hole-by-hole entry (numpad, live banner, hole dots).
- **Matches, Detail lines, Settle** stay the betting surfaces.
- Open from **Detail → Scorecard**. A Scorecard control on the Detail header opens a full-viewport sheet.
- This does **not** replace the Score tab, Settlement, or Detail line list.

Supersedes the overlay-on-Score-tab direction (stacked Stroke/Game overlays, hole-zoom as Score home, OUT/IN standing). Do not follow `docs/plans/2026-05-23-scorecard-view-design.md` for press rules, line overrides, or replacing Settle.

## Full-screen sheet

- `position: fixed; inset: 0` overlay above the tab bar.
- Bottom nav, Detail chrome, and numpad are hidden while open.
- Thin top bar: **Close** (top-left) and title “Scorecard”. No match names, dollars, or LN/Agg.
- Close: Close control, hardware back, `Escape` on desktop.
- Opening does not change `activeTab`. Switching tabs closes the sheet.
- Viewer mode may open the sheet. Exit viewer still exits the round.

## Grid

Illustrative landscape row:

```
Player  HCP  1  2  …  18  Total
Magoo     7  4  5  …   5  74/67
```

- Sticky **Player | HCP** on the left.
- Holes **1–18** across. No OUT or IN columns.
- Hole **stroke index** under each hole number (Waialae SI, `WAIALAE_HCP`). On by default.
- Each hole cell: **gross** plus existing gold handicap dots from `dotOnHole` (• or •• as applicable). Dots show even when the gross is empty.
- Far right **Total**: round gross/net, slash form (`74/67`). Stack the two numbers if the column is too narrow.
- Totals use entered holes only. No scores: Total is `—`.
- Up to **six** player rows. Today the app is 4- or 5-player; the grid must not assume a max of five.
- Read-only. Tapping a cell does not open the numpad.
- Landscape uses the full width. Portrait: same sheet, sticky names, horizontal scroll for holes + Total. No orientation lock.

## Data

Derived on render from existing helpers. No new scoring rules.

| Cell | Source |
|------|--------|
| Name, HCP | `activePlayers()` |
| SI | `WAIALAE_HCP` |
| Gross | `state.scores[h][i]` |
| Dots | `dotOnHole(i, hole)` |
| Hole net (for total only) | `net(i, hidx)` |
| Round gross | sum of entered gross |
| Round net | sum of per-hole net for entered holes |

`pressRules` stays unused. `buildLines` / `qualifyPress` / `pressOutCap` are not called from this view.

## State

```js
state.scorecardOpen // boolean, default false
```

Migrate old saves: missing field → `false`. Persist with the existing `waialaeWheelTrackerV2` key.

## Empty and edge cases

- No scores: names, HCP, hole headers, blank cells, Total `—`. Dots still render.
- Partial round: blank cells for missing holes; totals skip them.
- 4-player: four rows. 5-player: five. Six rows when `gameType` is 6 (format still deferred).
- Tab switch or reset round closes the sheet.

## Tests

Keep `tests/settlement.test.js` as the money lock (no settlement diffs in this feature).

Add helpers tests:

1. Card dots equal `dotOnHole` for each player/hole (including two-dot holes).
2. Round gross/net match sums of existing `net` / gross helpers.
3. Scorecard markup contains no line names, `$`, UP/DN, or match labels.
4. Opening the sheet does not change `activeTab`; close restores Detail.

Browser QA (when implemented): Detail → Scorecard → full screen, no tab bar; landscape 18 holes + totals; Close returns to Detail lines; portrait scrolls; viewer can open it.

## Out of scope

- Stroke overlay (birdie circles, bogey squares, vs-par)
- Game overlay (tints, press marks, nine standing)
- Hole-zoom as Score home
- Configurable press rules, line overrides
- Replacing Settlement
- 6-player match play (grid capacity only)
- Yardage, putts, FIR, GIR
- Score entry on the card
- Back-nine start, quick calculator
