# Timer
**Its one job:** make the guessed job time closer to the real one.

- **Waits for:** 40 timed jobs (Bicycle, `source='scan'`, taken, with `pred` and `real_min`). The Judge holds any change before that. There were 25 on 30 Dec 2026.
- **Looks at:** `real_min` against `pred_min`, and which part is out: the ride, the wait or the door.
- **May change:** `O.REAL`, `O.predict` and `O.learnK` in `next/offer.js`, and `B.waitReal` in `brain.js`. Never `O.minutes`, `O.riding` or `O.SPEED`: her pay rules go by those.
- **It helped if:** the usual error falls on both the older and the newer half of the jobs.
- **Stops when:** two changes in a row don't beat the one before. Wait for 20 more jobs.
- **At 100 timed jobs:** say in "For Luna" that Phase 2 of the offer checker plan can be tested again.
