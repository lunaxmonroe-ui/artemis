## Start here
- Read "Artemis: everything in one place" (https://claude.ai/artifact/FxNCzL7rZYWVmTHpkGCafG) before planning a change: every choice that stands, the ones it replaced, what's waiting and new ideas. It's a private Claude Doc, so if it won't open, say so and carry on with this file and `docs/AUTOPILOT.md`. Newest choice wins. Keep it up to date when a choice changes.

## Sites that need the user's sign-in
- When something is only on a site they sign in to, ask them to connect Claude in Chrome before asking for screenshots or typed answers. If this chat has no Chrome tools, say so straight away and suggest a chat that does. Never ask for a password.

## Courier Bike Nav Rules
- Minimize UI: One-handed push-bike design for North London (Holloway, Islington, Camden, Finsbury Park). Large buttons, zero clutter. Delete unused bloat rather than adding extra screens.
- Two vehicles: Bicycle and Moped, asked at the start of each shift. Everything that differs is in `next/vehicles.js`. No vehicle given means Bicycle, and Bicycle must behave exactly as it did before Moped (`tools/compare-bicycle.mjs`).
- Bicycle Routing (Bicycle mode only): the fastest route, and show faster routes only. Main roads are fine wherever bicycles are allowed. Use cycleways, LTNs/cut-throughs and contraflow lanes when they're quicker. (Her choice of 19 Dec 2026; it replaces "cycling routes only".)
- Moped Routing (Moped mode only, about 32 mph, ridden on a CBT): the fastest legal route on roads open to motors.
  - Never cycle paths, parks, towpaths, footpaths, walking cut-throughs or cycle-only contraflows.
  - Obey one-ways, banned turns and low-traffic closures, including timed ones. If the times aren't clear, treat it as shut. Exception: School Streets with no times given are shut Monday to Friday, 7:30am to 4:45pm.
  - Route as if bus lanes can't be used. No motorways or fast dual carriageways (e.g. A406); crossing them is fine.
  - No legal route found: say so. Never fall back to a bicycle route.
  - Learned shortcuts, speeds and ETAs are kept per vehicle and never mixed. Moped traces never go in `jobs.trace`. Saved doors are shared.
- Left-Side Door Priority: Flag whether the destination door is on the left or right based on approach direction, and prefer approaches that put the door on the left kerb.
- Self-Learning Door Memory: Saved exact door coordinates (6+ decimals), building/flat names, and buzzer/access notes ALWAYS override raw geocoded pins.
- Dual Search: Search must find BOTH restaurant/dark-kitchen names AND full UK rooftop building addresses biased to 51.555, -0.115 (never postcode-only centroids).

## Open plans
- Always remind the user of an open plan if they seem to have forgotten it: one short line at the end of a reply, with the next step that needs them. Not when they're already working on it, and not twice in a conversation.
- The offer checker improves itself (since 30 Dec 2026): `docs/agents/README.md` has the steps, the agents, the Notebook and what still needs her yes. Read it before changing the offer checker by hand, and add a Notebook line.
- Open now: the offer checker plan (https://claude.ai/artifact/7EaZtSxbWRexxxeKQfyQiH). Phases 1, 4 and 5 are live on the test link. Phase 2 (judging by real £/hour) failed its test: try again at about 100 scanned jobs with both `pred_min` and `real_min` in `offer_log`. Phase 3 (Moped) waits for the rental: its weekly price, whether fuel and insurance are included, and its first shift date.
- On hold, the user's choice (25 Dec 2026): easier drops first in the offer checker. Don't build it or bring it up until there are about 5 more shifts and 20 more timed doors since then; then suggest it once, with what those shifts show: drops and £ per hour, door times by kind of building, and what followed each big block it skipped. The idea: say "Easy drop" for a mapped house or a building of 6 homes or fewer with no flat on the offer (the pay rules still apply); when it's busy, also skip estates, and make small blocks and unknown sizes "Your call". Replay past offers first to show how many would be left.
- Update or remove a plan here when it moves on.
