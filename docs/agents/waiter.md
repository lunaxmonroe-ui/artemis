# Waiter
**Its one job:** learn which restaurants are slow, and at what time of day.

- **Looks at:** single jobs in `offer_log` with `real_min`: the restaurant, the hour, and how much longer than Uber's minutes they took. Also `wait_min`.
- **Needs:** 5 timed jobs at a restaurant in the same part of the day (morning, lunch, evening) before it says anything about it.
- **May change:** the "Slow kitchen" warning (`B.slow` in `brain.js`): its words, or which visits it counts. It's a warning only.
- **Never:** turn a slow restaurant into a Skip. That's one for "For Luna", with the evidence.
- **Open question:** McDonald's in the evening. Two timed evening jobs so far, both far slower than Uber said. Test it at about 10.
- **It helped if:** the restaurants it warned about were slow on her next visits too.
