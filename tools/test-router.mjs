// Checks Artemis's own route-maker against the real street graph: node tools/test-router.mjs (exit code 0 = all good)
import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs';
const R = createRequire(import.meta.url)('../next/router.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
let t = Date.now(); R.load(JSON.parse(readFileSync(new URL('../pack/graph.json', import.meta.url)))); ok(Date.now() - t < 3000, `graph loads (${Date.now() - t} ms)`);
const trips = [
  ['Bounds Green to Holloway', {lat:51.607, lon:-0.125}, {lat:51.55267, lon:-0.12290}],
  ['Holloway Rd to Manse Rd', {lat:51.5536, lon:-0.1146}, {lat:51.55726, lon:-0.06956}],
  ['Archway to Kentish Town', {lat:51.5654, lon:-0.1349}, {lat:51.5503, lon:-0.1404}],
  ['Finsbury Park to Angel', {lat:51.5642, lon:-0.1065}, {lat:51.5322, lon:-0.1058}],
  ['Seven Sisters to Stoke Newington', {lat:51.5822, lon:-0.0749}, {lat:51.5617, lon:-0.0738}],
];
for(const [name, a, b] of trips) for(const shift of [true, false]){
  t = Date.now(); const rs = R.routes(a, b, {shift, ms:6, alts:3}); const ms = Date.now() - t;
  ok(rs && rs.length >= 2, `${name} (${shift ? 'Shift' : 'quiet'}): ${rs ? rs.length : 0} routes in ${ms} ms`);
  if(!rs) continue;
  const p = rs[0], st = p.legs[0].steps, quick = Math.min(...rs.map(r => r.duration));
  ok(ms < 1500, '  quick enough');
  ok(p.primary && st[0].maneuver.type === 'depart' && st[st.length-1].maneuver.type === 'arrive', '  first route is the pick, with depart/arrive');
  ok(st.filter(s => s.distance < 15 && s.maneuver.type !== 'arrive').length <= 2, '  no strings of tiny turns');
  ok(p.distance / p.duration > 3 && p.distance / p.duration < 7, `  sensible speed ${(p.distance / p.duration * 3.6).toFixed(1)} km/h`);
  if(shift) ok(rs.every(r => !(r.mainPct < p.mainPct && r.duration - quick < 120)), `  2-min rule: no quieter route within 2 min of the quickest (${p.mainPct}% main)`);
  ok(rs.every((r, i) => rs.every((q, j) => i === j || q.geometry.coordinates.length !== r.geometry.coordinates.length || q.distance !== r.distance)), '  no duplicate routes');
}
process.exit(fails ? 1 : 0);
