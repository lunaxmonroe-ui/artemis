// Checks Artemis's learning (rides, drop traces, Timeline, avoided streets, "Your way"): node tools/test-learn.mjs (exit code 0 = all good)
import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs';
const need = createRequire(import.meta.url), R = need('../next/router.js'), V = need('../next/speeds.js');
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
ok(r1.ridden > 20, `learned ${r1.ridden} ridden streets from dense rides`);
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
/* ---------- your speed on each street, by time of day ---------- */
R.learn([]); R.learnAvoid([]);
{ const hav = (a, b) => Math.hypot((a[0] - b[0]) * 69200, (a[1] - b[1]) * 110540), hr = x => Date.parse(`2026-12-01T${x}:00Z`); let sd = 5; const rn = () => (sd = sd * 16807 % 2147483647) / 2147483647, gs = () => Math.sqrt(-2 * Math.log(rn())) * Math.cos(6.283 * rn());
  // a made-up ride along a route: ms(edge) is the speed, a fix every 2 s, GPS off by a few metres in a slow drift; stops: [[metres along, seconds]]
  const ride = (r, t0, ms = () => 6, noise = 0, stops = []) => { const c = r.geometry.coordinates, out = []; let t = t0, bx = 0, by = 0, at = 0, due = 0; const S = stops.slice(); const put = p => { bx = bx * .9 + gs() * noise * .44; by = by * .9 + gs() * noise * .44; out.push([p[0] + bx / 69200, p[1] + by / 110540, Math.round(t)]) };
    for(let i = 1; i < c.length; i++){ const d = hav(c[i-1], c[i]), v = ms(c[i]); for(let x = 0; x < d; x += 1){ if(S.length && at >= S[0][0]) { put([c[i-1][0] + (c[i][0] - c[i-1][0]) * x / d, c[i-1][1] + (c[i][1] - c[i-1][1]) * x / d]); t += S.shift()[1] * 1000 } if(t >= due){ put([c[i-1][0] + (c[i][0] - c[i-1][0]) * x / d, c[i-1][1] + (c[i][1] - c[i-1][1]) * x / d]); due = t + 2000 } const q = Math.min(1, d - x); t += q / v * 1000; at += q } } return out };
  const P = [[51.555, -.117], [51.538, -.099], [51.570, -.103], [51.554, -.098], [51.535, -.145], [51.544, -.065]].map(x => ({lat:x[0], lon:x[1]})), o = {shift:true, ms:5.6, alts:0, lean:true}, long = k => parseInt(k.split('-')[2], 36) >= 15;
  for(const [noise, min] of [[0, .97], [5, .94]]){ let all = 0, got = 0, wrong = 0; const v = []; for(const a of P) for(const b of P){ if(a === b) continue; const r = R.routes(a, b, o)[0], x = R.times(ride(r, hr('12:00'), () => 6, noise)), on = new Set(r.edges.map(R.segOf)), have = new Set(x.map(q => q.seg)); for(const k of new Set(r.edges.slice(3, -3).map(R.segOf).filter(long))){ all++; if(have.has(k)) got++ } for(const q of x){ if(!on.has(q.seg)) wrong++; v.push(q.m / q.s) } }
    v.sort((x, y) => x - y); ok(got / all > min && wrong / all < .03 && Math.abs(v[v.length >> 1] - 6) < .2, `GPS off by ${noise} m: ${(100 * got / all).toFixed(1)}% of ${all} streets timed, ${wrong} wrong ones, middle speed ${v[v.length >> 1].toFixed(2)} (really 6)`) }
  // the parts of the day are London's, summer and winter
  ok(V.win(hr('05:00')) === 0 && V.win(hr('08:59')) === 0 && V.win(hr('09:00')) === 2 && V.win(hr('16:29')) === 2 && V.win(hr('16:30')) === 1 && V.win(hr('20:30')) === 2 && V.win(Date.parse('2026-07-01T04:00:00Z')) === 0, 'morning, evening peak and off-peak, on London time');
  ok(['2026-12-01T22:00Z>2026-12-02T04:00Z', '2026-12-02T02:00Z>2026-12-02T04:00Z', '2026-07-01T20:00Z>2026-07-02T03:00Z', '2026-10-24T20:00Z>2026-10-25T04:00Z', '2026-03-28T20:00Z>2026-03-29T03:00Z'].every(x => { const [a, b] = x.split('>'); return V.till4(Date.parse(a)) === Date.parse(b) }), 'blocked for today ends at 4 AM, also when the clocks change');
  // a main road that crawls at the evening peak: another way then, the same way the rest of the day
  const jam = (a, b, n) => { const r = R.routes(a, b, o)[0], main = r.edges.filter(e => R.look(e).cls === 0), segs = new Set(main.map(R.segOf)), rows = new Map(); for(let i = 0; i < n; i++) V.add(rows, [...segs].map(seg => ({seg, m:parseInt(seg.split('-')[2], 36), s:parseInt(seg.split('-')[2], 36) / 1.7, t:hr('18:00') + i * 864e5}))); return {r, rows, segs} };
  const mainM = (r, segs) => r.edges.reduce((s, e) => s + (segs.has(R.segOf(e)) ? R.look(e).len : 0), 0), [A2, B2] = [P[0], P[1]];
  R.setSpeeds([]); const J = jam(A2, B2, 5); R.setSpeeds([...J.rows.values()]); const eve = R.routes(A2, B2, {...o, win:1})[0], off = R.routes(A2, B2, {...o, win:2})[0], before2 = mainM(J.r, J.segs);
  ok(before2 > 400 && mainM(eve, J.segs) < before2 * .5, `slow main road at the evening peak: ${Math.round(before2)} m of it becomes ${Math.round(mainM(eve, J.segs))} m`); ok(mainM(off, J.segs) > mainM(eve, J.segs), `off-peak it's still used (${Math.round(mainM(off, J.segs))} m)`);
  // one odd ride: not enough to change the way
  R.setSpeeds([]); const J1 = jam(A2, B2, 1), one = [...J1.segs][Math.floor(J1.segs.size / 2)]; R.setSpeeds([...J1.rows.values()].filter(x => x.seg === one)); const odd = R.routes(A2, B2, {...o, win:1})[0]; ok(odd.edges.join() === J1.r.edges.join(), 'one slow street on one ride changes nothing');
  R.setSpeeds([]);
  // waiting at the lights isn't counted (routes add it), waiting in traffic is, a long stop isn't
  const r = R.routes(A2, B2, o)[0]; let lit = 0, dull = 0; const sig = R.signals(); { const c = r.geometry.coordinates; let w = 0; for(let i = 1; i < c.length; i++){ w += hav(c[i-1], c[i]); const near = Math.min(...sig.map(s => hav(s, c[i]))); if(!lit && w > 300 && near < 6) lit = w - 8; if(!dull && w > 300 && near > 120) dull = w } }
  const sum = L => L.reduce((s, x) => s + x.s, 0), plain = sum(R.times(ride(r, hr('12:00')))), w1 = sum(R.times(ride(r, hr('12:00'), () => 6, 0, [[lit, 60]]))), w2 = sum(R.times(ride(r, hr('12:00'), () => 6, 0, [[dull, 60]]))), w3 = sum(R.times(ride(r, hr('12:00'), () => 6, 0, [[dull, 400]])));
  ok(lit && Math.abs(w1 - plain) < 8, `60 s at the lights isn't counted (${Math.round(w1 - plain)} s)`); ok(dull && w2 - plain > 45, `60 s stuck in traffic is (${Math.round(w2 - plain)} s)`); ok(Math.abs(w3 - plain) < 8, `a stop of over 2 minutes isn't (${Math.round(w3 - plain)} s)`);
  // a drop trace of a ride that was recorded too is only learned once
  const full = ride(r, hr('12:00')); ok(V.once([full.filter((x, i) => i % 3 === 0)], [full]).length === 0 && V.once([ride(r, hr('15:00'))], [full]).length === 1, 'a drop and its recorded ride count once');
  // cloud copy: newest wins, and it comes back the same
  const rows = new Map(); V.add(rows, R.times(full), 1000); const copy = new Map(), up = [...rows.values()].map(V.toRow); ok(V.merge(copy, up.map(V.fromRow)).length === rows.size && V.merge(copy, up.map(V.fromRow)).length === 0 && JSON.stringify([...copy]) === JSON.stringify([...rows]), `${rows.size} streets go to the cloud and back unchanged`);
  // blocked streets and shortcuts: there and back, running out, and the newest wins
  { const now = 1e12, bl = {id:'a', kind:'block', a:[-.11, 51.55], seg:'x-y-z', name:'Some Road', until:now + 5000, del:0, t:now, up:now}, ln = {id:'b', kind:'link', a:[-.11, 51.55], until:0, del:0, t:now, up:now, b:[-.12, 51.56]}, L = [bl, ln], again = L.map(V.overRow).map(V.overFrom);
    ok(JSON.stringify(again.map(x => [x.id, x.kind, x.a, x.b, x.seg, x.name, x.until, x.t])) === JSON.stringify(L.map(x => [x.id, x.kind, x.a, x.b, x.seg, x.name, x.until, x.t])), 'a block and a shortcut go to the cloud and back unchanged');
    ok(V.live(L, now).length === 2 && V.live(L, now + 6000).length === 1 && V.live([{...ln, del:now}], now).length === 0, 'a block runs out by itself, a removed one is gone');
    const gone = V.overRow({...bl, del:now + 10, t:now + 10}); ok(V.live(V.overMerge(L, [gone], now + 20), now + 20).length === 1 && V.live(V.overMerge([{...bl, t:now + 50}], [gone], now + 60), now + 60).length === 1 && V.overMerge([], [gone], now + 20).length === 0, 'the newest change wins, and one that is over is not brought back');
    ok(V.overMerge([{...bl, del:now, t:now, up:now}], [], now + 40 * 864e5).length === 0 && V.overMerge([{...bl, del:now, t:now, up:0}], [], now + 40 * 864e5).length === 1, 'old ones are tidied away, but only once the cloud has them') }
  // next week's map: corners numbered differently, some new ones. What was learned still fits
  const g = JSON.parse(readFileSync(new URL('../pack/graph-next.json', import.meta.url))), n = g.nodes.length / 2, to = i => n - 1 - i, g2 = {...g, nodes:g.nodes.map((_, i) => g.nodes[2 * to(i >> 1) + (i & 1)]), ways:g.ways.slice().reverse().map(w => [...w.slice(0, 3), ...w.slice(3).map(to)]), sig:g.sig.map(to), bar:g.bar.map(to), blk:g.blk.map(to), res:g.res.map(x => [x[0], ...x.slice(1).map(to)])};
  R.load(g2); const fit = R.setSpeeds([...rows.values()]); ok(fit / rows.size > .98, `after a rebuild ${fit} of ${rows.size} streets are still known`) }
process.exit(fails ? 1 : 0);
