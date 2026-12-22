// Checks Artemis's learning (rides, drop traces, Timeline, avoided streets, "Your way"): node tools/test-learn.mjs (exit code 0 = all good)
import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs';
const R = createRequire(import.meta.url)('../next/router.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
R.load(JSON.parse(readFileSync(new URL('../pack/graph-next.json', import.meta.url))));
const A = {lat:51.5536, lon:-0.1146}, B = {lat:51.5650, lon:-0.1060};
const before = R.routes(A, B, {ms:5.4, alts:2});
ok(before && before.length && !before.some(r => r.yours), 'no "Your way" before learning');
// a dense ride: the 2nd choice (not Artemis's pick), one point every ~8 m at 5 m/s, ridden 3 times
const pick = before[1] || before[0], t0 = Date.parse('2026-12-01T10:00:00Z');
const dense = c => { const out = []; let t = t0; for(let i = 1; i < c.length; i++){ const [a, b] = [c[i-1], c[i]], d = Math.hypot((b[0]-a[0])*69400, (b[1]-a[1])*111000), n = Math.max(1, Math.round(d / 8));
  for(let k = 0; k < n; k++){ out.push([a[0] + (b[0]-a[0])*k/n, a[1] + (b[1]-a[1])*k/n, t]); t += d / n / 5 * 1000 } } return out };
const ride = dense(pick.geometry.coordinates);
const r1 = R.learn([ride, ride.map(q => [q[0], q[1], q[2] + 86400000]), ride.map(q => [q[0], q[1], q[2] + 2*86400000])]);
const st = R.stats(); ok(r1.ridden > 20, `learned ${r1.ridden} ridden streets from dense rides`); ok(st.timed > 10, `${st.timed} streets timed at your speed`);
const after = R.routes(A, B, {ms:5.4, alts:2}), y = after.find(r => r.yours);
ok(!!y, '"Your way" offered after learning');
const share = (a, b) => { const s = new Set(b.edges); let on = 0, tot = 0; for(const e of a.edges){ tot++; if(s.has(e)) on++ } return on / tot };
ok(y && share(y, pick) > 0.7, `"Your way" follows the ridden route (${y ? Math.round(share(y, pick) * 100) : 0}% same streets)`);
ok(after.find(r => r.primary) && !after.find(r => r.primary).yours || after.length > 1, 'Artemis\'s own pick still shown beside it');
// sparse Timeline points every ~300 m along the same ride
const sparse = ride.filter((_, i) => i % 38 === 0);
R.learn([]); const n = R.learnSparse([sparse]); ok(n > 10, `Timeline-style sparse points filled in ${n} street pieces`);
// avoided: points on Artemis's pick
const c = before[0].geometry.coordinates, av = [];
for(let i = 2; i < c.length - 2; i += 3){ const b = (Math.atan2((c[i][0]-c[i-1][0])*0.623, c[i][1]-c[i-1][1])*180/Math.PI + 360) % 360; av.push([(c[i][0]+c[i-1][0])/2, (c[i][1]+c[i-1][1])/2, b]) }
R.learn([]); const na = R.learnAvoid(av.concat(av)); ok(na > 3, `${na} avoided streets matched`);
const t1 = Date.now(); R.routes({lat:51.607, lon:-0.125}, {lat:51.55267, lon:-0.12290}, {ms:5.4, alts:3}); ok(Date.now() - t1 < 4000, `long route still quick (${Date.now() - t1} ms)`);
process.exit(fails ? 1 : 0);
