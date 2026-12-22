# Round Links Design

Replaces Go Live codes and JSON export as the way to share a round.
Approved 2026-12-21.

## Why

After the Dec 20 round, Magoo could not share his scores:

- Go Live had to be switched on before play, on the Setup tab. Settle had no Share button.
- Export Backup writes the whole phone's data. Import Backup replaces the recipient's data.
- Codes were name plus date. Two phones both used `MAGOO-1221`, and either could overwrite the other.
- Shared rounds expired in 7 days. Past Rounds could not be shared.
- Feedback carried no round, so a dispute arrived as a photo.

Goals: settle up after the round, follow live, report a problem with the exact round, keep a history.

## Round identity

- Every round in progress has `state.round = { id, editKey, startedAt }`.
  `id` is 8 lowercase base32 characters. `editKey` is 32 characters. Both are random.
- Reset Round archives the round with its `id` and `editKey` and starts a new identity.
- Link: `<origin>/?round=<id>`. A query string keeps the relative asset paths and `file://` use working.
  `?r=CODE` links still open old Go Live rounds until those codes expire.

## Snapshot

Only the round, never saved groups or other rounds:

```
{ v: 1, rulesVersion, id, date, startedAt, updatedAt, owner,
  gameType, wheelA, wheelB, baseBet, maxPresses,
  players: [{name, hcp}], scores: [[...]] (active players only),
  final: bool (all 18 holes scored), totals: { grand, matches: [{label, total}] } }
```

`totals` records what the app paid when the snapshot was taken. A viewer recomputes from scores,
and shows a note when `rulesVersion` differs from the running app.

## Worker

Same worker, new routes.

- `PUT /r/:id` with `X-Edit-Key`. The first PUT claims the id and stores the SHA-256 of the key.
  Later PUTs need the same key or get 403. Body limit 64 KB.
- `GET /r/:id` returns the snapshot with `updatedAt`.
- Stored 365 days; each update resets the clock.
- `POST /feedback` accepts an optional `roundId`.
- `GET /feedback` requires `Authorization: Bearer <ADMIN_TOKEN>` (worker secret). Without the secret set, it is closed.
- `PUT /round/:code` is removed; `GET /round/:code` stays until old codes expire.

## Sync

- Upload starts once a score exists. Debounced to 10 seconds (Cloudflare KV free tier: 1,000 writes a day).
- Immediate upload when the round becomes final, when Share is tapped, and when feedback attaches the round.
- Failures retry on the next save or Share. The Share button shows a dot while not synced.
- 403: the round belongs to another phone. The share sheet offers Share as a copy, which makes a new identity.

## Screens

- Share button in the Score and Settle headers and on every Past Round card.
- Share sheet: round title, status (Live, Final, Not synced), link, Share (phone share sheet), Copy link, QR code.
- Setup loses the Go Live card. "Open a round" accepts a link, an id or an old code.
- A link opens read-only on Settle. Banner: "Magoo's round · Live · updated 2 min ago" or "Final · Dec 20".
  Live rounds poll every 10 seconds; final rounds do not.
- Past Rounds splits into My rounds and Shared with me. Opening a link saves it to Shared with me (latest 50).
- Feedback has "Attach this round", on by default when the round has scores.
- Backup section (collapsed): Save backup (whole phone), Restore backup (replaces, with a confirm),
  Open round file (read-only; accepts a round file or a whole-phone backup, never replaces data).
- Each Past Round card has Save file, which writes that one round.

## Migration

- A round in progress gets an identity on first load.
- Old archive entries get an identity the first time they are shared.
- `liveCode` is dropped.

## Testing

- `node tests/sharing.test.js`: ids, snapshot, final detection, link parsing, archive migration, viewer state.
- `node tests/worker.test.mjs`: claim, update, wrong key 403, not found 404, feedback roundId, locked feedback list.
- Browser: scorekeeper and viewer sessions; live update, final view, Shared with me, feedback attach.

## Rollout

Deploy the worker, set `ADMIN_TOKEN`, then deploy the site.
