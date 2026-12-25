## Courier Bike Nav Rules
- Minimize UI: One-handed push-bike design for North London (Holloway, Islington, Camden, Finsbury Park). Large buttons, zero clutter. Delete unused bloat rather than adding extra screens.
- Two vehicles: Bicycle and Moped, asked at the start of each shift. Everything that differs is in `next/vehicles.js`. No vehicle given means Bicycle, and Bicycle must behave exactly as it did before Moped (`tools/compare-bicycle.mjs`).
- Bicycle Routing (Bicycle mode only): Cycling routes only (use cycleways, LTNs/cut-throughs, contraflow lanes).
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
- Open now: the offer checker plan (https://claude.ai/artifact/7EaZtSxbWRexxxeKQfyQiH). Phases 1, 4 and 5 are live on the test link. Phase 2 (judging by real £/hour) failed its test: try again at about 100 scanned jobs with both `pred_min` and `real_min` in `offer_log`. Phase 3 (Moped) waits for the rental: its weekly price, whether fuel and insurance are included, and its first shift date.
- Update or remove a plan here when it moves on.
