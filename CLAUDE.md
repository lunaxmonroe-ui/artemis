## Courier Bike Nav Rules
- Minimize UI: One-handed push-bike design for North London (Holloway, Islington, Camden, Finsbury Park). Large buttons, zero clutter. Delete unused bloat rather than adding extra screens.
- Push-Bike Routing: Cycling routes only (use cycleways, LTNs/cut-throughs, contraflow lanes).
- Left-Side Door Priority: Flag whether the destination door is on the left or right based on approach direction, and prefer approaches that put the door on the left kerb.
- Self-Learning Door Memory: Saved exact door coordinates (6+ decimals), building/flat names, and buzzer/access notes ALWAYS override raw geocoded pins.
- Dual Search: Search must find BOTH restaurant/dark-kitchen names AND full UK rooftop building addresses biased to 51.555, -0.115 (never postcode-only centroids).
