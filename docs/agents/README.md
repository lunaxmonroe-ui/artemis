# The offer checker loop

Luna said yes to this on 30 Dec 2026. The nightly and weekly runs are the **Manager**. There are no extra scheduled runs: each agent below is a job sheet the Manager works through itself.

Her shift → Scorer → Manager → one agent → Judge → live on her button → Notebook → next night.

## Each run
1. **Check the last change first.** If the Notebook says something went live since her last shift, look at the function's logs and the new `offers` rows. If there are new errors ("answer", "offer", "reads"), or offers it should read come back as "check" more often, undo it (below) before anything else.
2. **Score.** Since the last run, from `offers` and `offer_log` (`source='scan'`): offers that weren't read or were read wrong; `real_min` against `pred_min`; waits by restaurant and time of day; speed (`answer.ms`). Taps on screens that aren't offers aren't mistakes.
3. **Pick the one biggest problem**, by how many of her offers it touched. Run the active agent whose job it is. No agent for it? Write one (below). Nothing worth fixing, or no shift since the last run: say so and stop. Don't invent work.
4. **Make one change**, with a test in `tools/test-next.mjs` or `tools/test-offer.mjs` that fails on the old code.
5. **Judge.** All of them must pass (start the slow ones side by side): `test-next`, `test-router`, `test-learn`, `test-offer`, `test-judge`, `node --check` on the inline script of `next/index.html`, then the Judge.
6. **Put it live** only if the Judge says PASS.
7. **Write one line in the Notebook**, whatever happened, and the usual run log entry in `docs/AUTOPILOT.md`.

## The Judge
Run this in Supabase (`execute_sql`, project `sztyavvfpilmhemvbdhk`). The answer is long, so it's saved to a file: give that file to the Judge. If it isn't saved to a file, save it in the scratch folder. **Never put it in the repo: the repo is public.**

```sql
select json_build_object('rules',(select rules from offer_setup limit 1),'waits',(select waits from offer_setup limit 1),
'timed',(select json_agg(json_build_object('at',at,'uber',uber_min,'mi',miles,'orders',orders,'extra',extra,'pred',pred,'real',real_min) order by at) from offer_log where source='scan' and coalesce(vehicle,'bicycle')='bicycle' and taken and pred is not null and real_min>0 and coalesce(sure,true)),
'cards',(select json_agg(json_build_object('at',at,'card',card)) from (select distinct on (card) created_at at, card from offers where card is not null and coalesce(answer->>'code','')<>'stops' order by card, created_at) q)) as judge
```

`node tools/judge-offer.mjs <file>`: PASS (exit 0) or HOLD. It answers every saved offer with the live version and the new one. It doesn't know her saved doors or where she stood, so it can't check those. A HOLD isn't argued with: leave the change off her button, undo it in `next/` too if it made things worse, and note why.

## Put it live (at most once a run, never within 30 minutes of a new row in `offers`)
1. Push the change to `main`.
2. `node tools/pin-offer.mjs "<your sign-off lines, if you use them>"` makes two commits. Push those.
3. Check with `get_edge_function` that the live `index.ts` still loads the version the Judge called "Live now" (through its `server.ts`). If someone else changed it, stop.
4. Deploy `supabase/functions/offer/index.ts`, and only that file: name `offer`, entrypoint `index.ts`, `verify_jwt` false.
5. Open `https://sztyavvfpilmhemvbdhk.supabase.co/functions/v1/offer?warm=1`. It must answer `"ready":true`. If it doesn't after three tries, undo.

**Undo:** deploy `index.ts` with the previous version in it (`pin-offer` prints it, and the Notebook keeps it). Commit that `index.ts` too, and add a Notebook line. Undoing never needs her yes.

## Only with Luna's yes
- Her pay rules, her zone, and what makes an Accept, a Skip or a "Your call".
- Anything in `server.ts` except the version it loads, the database layout, or her Shortcut.
- The main app at the top level.
- Deleting or rewriting her data.
- More runs, or more agents in one run.
- `tools/judge-offer.mjs`, `tools/pin-offer.mjs`, `tools/test-judge.mjs`, and the rules on this page. An agent never loosens its own limits.

Write these under "For Luna" with the evidence, and carry on with something else.

## Agents
| Agent | Its job | State | Misses in a row |
|---|---|---|---|
| [Reader](reader.md) | Offers it can't read, or reads wrong | active | 0 |
| [Timer](timer.md) | Closer job times | waiting for 40 timed jobs | 0 |
| [Waiter](waiter.md) | Which restaurants are slow, and when | active | 0 |

**A new agent:** only for a problem seen in at least 3 of her offers that no agent covers. Copy the shape of `reader.md`: its one job, what it looks at, what it may change, how it knows it helped, when it stops. At most 5 active.
**A miss** is a turn whose change the Judge held, was undone, or made no difference on her next shift. Three in a row: set it to retired and say why. Never delete its sheet. A turn with nothing to do isn't a miss.

## For Luna
- Nothing waiting.

## Notebook
Newest last. No pay, names, addresses or door codes. What was tried, what the Judge said, what's live, what to undo to.

| Date | Agent | What was tried | Judge | Live |
|---|---|---|---|---|
| 30 Dec 2026 | Reader (by hand, first run of the loop) | A double's shop name that wraps onto two lines stays one shop | PASS: 228 saved offers, 1 worded differently, 0 answers changed | Yes: `9f42f8e`. Undo to `ebfe68ed6da8de12ae8601a5f15abaa2bdf4b2b0` |
| 31 Dec 2026 | none (nightly) | No shift since 30 Dec: 8 taps that day, all before the change went live and none an offer (weather, Uber home, an order page, a media player). No errors since it went live. Nothing changed | not run | Unchanged: `9f42f8e` |
| 31 Dec 2026 | by hand (Luna's yes) | Soho to the City from £5, Stroud Green, and £4 or more is never a skip only for a long ride | HOLD for changed rules, which she approved: 24 offers from skip to Your call, nothing else | Yes: `706803d`. Undo to `9f42f8e43c0fb1ffd2625c73d5f4694ea7e003d0` |
| 31 Dec 2026 | by hand (Luna's yes) | Uber's screen at the customer's door counts by "Meet at door", "Leave at door" or "PIN required"; the end of a postcode is never a house number; the earnings tap finds shop orders offered up to 90 minutes late | PASS: 251 saved offers, 0 answers changed | Yes: `66e9ecf`. Undo to `706803dc4f1c034c942d35a18cb2f02057fdf938` |
| 1 Jan 2027 | Reader (nightly) | Uber's ID check under the shop, read by the iPhone as "Must verity ID" or "Customer verification", was said as part of the shop's name, so the shop wasn't found on the map (10 of 253 saved offers, 2 on 31 Dec). Now skipped like "Must verify ID" | PASS: 251 saved offers, 2 worded differently, 2 changed answer (the shop now found, so from the farther start point the ride to it counts: Accept to Your call for a low-pay job) | Yes: `ea7fc51`, function 74, warm check ready in 1.3 s. Undo to `66e9ecfa6cc5303e05fe5266d6338f31d22d6132` |
| 1 Jan 2027 | by hand (Luna's yes) | Boost+: one tap on Uber's Boost+ screen saves its times (an `offers` row, code `boost`); while it's on (from 30 minutes before), an offer ending outside the traced boost area says "Leaves boost area" and an Accept becomes Your call; within 150 m of the edge only "Near the boost edge". Replay with a boost on: 2 of 118 Accepts become Your call | HOLD only because `server.ts` changed, which she asked for; 0 answers changed with no boost saved | Yes: `edc120d`, function 75, warm check ready in 1.5 s. Undo to `eadc118d757a29e7103b43c6b0e1eb2d4521bc12` |
| 1 Jan 2027 | by hand (Luna's yes) | An offer with 3 orders was said as a "Double": now "Triple", and "N orders" for 4 or more. Wording only, no answer changed | HOLD only because the wording is inside `O.decide` (her yes); 251 saved offers, 0 answers changed, 2 worded differently (both triples) | Yes: `37d6e1b`, function 76, warm check ready in 0.9 s. Undo to `1c8dea5dd1151d4833b5759f49fc3e14a44819cf` |
| 1 Jan 2027 | by hand (Luna's yes, on shift) | Boost+ cards: the pay is the whole amount, never the "Boost+ included" part under it | HOLD, as meant: her 5 Boost+ scans change (3 from skip to Accept, one double scanned twice from skip to "Check it yourself" as its postcode was cut off), nothing else. She approved it | Yes: `da82b67`. Undo to `37d6e1b81b53d30a1c2deb582d95a5f456a71eae`. Undone at 17:42 and put back at about 17:50, both on Luna's word: the trouble was Uber's own sound over the spoken answer, not the fix, which read its one real offer correctly |
| 1 Jan 2027 | by hand (Luna's yes, after her shift) | An add-on is known when "Add a delivery" is on two lines: one was judged as a separate job and skipped for the minimum | PASS: 279 saved offers, 1 changed answer (that add-on, skip to Accept) | Yes: `89dc69f`, function 80, warm check ready in 0.9 s. Undo to `da82b6777e43d6717ac010241ea5aba50969a794` |
| 2 Jan 2027 | none (nightly) | No shift since the add-on fix went live (last offer 1 Jan, 21:09). No function errors since. Nothing changed | not run | Unchanged: `89dc69f` |
| 2 Jan 2027 | by hand (Luna's yes) | A cut-off postcode that fits two places ("NW11" can be NW1 1, "N11" can be N1 1) is no longer skipped as outside the zone when one of them can be in it: the drop-off counts as not placed | HOLD, as meant: 314 saved offers, 1 changed answer, the one she asked about (Skip to Your call) | Yes: `4f483e5`, function 81, warm check ready. Undo to `89dc69f9e638c844c005442c5ac25edb3c48078c` |
