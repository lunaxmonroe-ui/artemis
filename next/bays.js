/* Where a moped can stop: is stopping banned at this kerb, and which bay is nearest? Data: pack/bays.json (tools/build-bays.mjs). Moped mode only.
   Loads in Node too (tools/test-bays.mjs) */
(function(root){
'use strict';
const V = typeof module !== 'undefined' && module.exports ? require('./vehicles.js') : root.ArtemisVehicles, B = {};
const K = 110540, kx = lat => 111320 * Math.cos(lat * Math.PI / 180), M = (a, b) => Math.hypot((a.lon - b.lon) * kx(a.lat), (a.lat - b.lat) * K);
const KIND = ['Motorcycle bay', 'Loading bay', 'Parking bay'], EXTRA = [0, 40, 60]; // metres further she'd go for a motorcycle bay
let D = null, bays = [], kerbs = [];
B.load = d => { D = d; bays = []; kerbs = []; for(const [id, s] of Object.entries(d.src)){ for(const b of s.bays) bays.push({lat:b[0], lon:b[1], kind:b[2], no:b[3], n:b[4], street:b[5], hours:b[6], price:b[7], src:id, from:s.name});
    for(const k of s.no){ let w = 999, e = -999, n = -999, so = 999; for(let i = 2; i < k.length; i += 2){ w = Math.min(w, k[i]); e = Math.max(e, k[i]); so = Math.min(so, k[i+1]); n = Math.max(n, k[i+1]) } kerbs.push({no:k[0], why:k[1], p:k, w, e, s:so, n}) } } };
B.ready = () => !!D;
/* is it banned at any moment from now + a to now + b minutes? 0 = always */
const shut = (T, at, a, b) => T === 0 || (T.length > 0 && V.during(T, at, a, b));
function off(p, k){ const x = kx(p.lat); let best = 1e9; for(let i = 2; i + 3 < k.p.length; i += 2){ const ax = (k.p[i] - p.lon) * x, ay = (k.p[i+1] - p.lat) * K, dx = (k.p[i+2] - k.p[i]) * x, dy = (k.p[i+3] - k.p[i+1]) * K, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0; best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy)) } return best }
function around(p, R = 8){ const my = R / K, mx = R / kx(p.lat), out = []; for(const k of kerbs) if(p.lon > k.w - mx && p.lon < k.e + mx && p.lat > k.s - my && p.lat < k.n + my){ const o = off(p, k); if(o <= R) out.push({o, k}) } return out }
/* stopping where the route ends, on the door's side of the road. {no:true, why} = banned; {no:false} = no ban known, so check the signs.
   from, to: minutes from now you'd be there */
B.stop = (end, door, now, from = 0, to = from + 10) => { if(!D) return {no:false}; const at = V.london(now), d = door ? M(end, door) : 0, s = d > 1 ? Math.min(5, d) / d : 0, p = {lat:end.lat + (door ? door.lat - end.lat : 0) * s, lon:end.lon + (door ? door.lon - end.lon : 0) * s};
  let hit = around(p); if(!hit.length) hit = around(end).filter(h => h.k.why === 'Red route'); // nothing listed on the door's side of a red route: taken as red too
  if(!hit.length) return {no:false}; const o = Math.min(...hit.map(h => h.o)), bad = hit.find(h => h.o < o + 1.5 && shut(h.k.no, at, from, to)); // two lists for the same kerb: the stricter one
  return bad ? {no:true, why:bad.k.why} : {no:false} };
/* bays you could use then, best first: motorcycle bays unless another kind is a good bit closer */
B.near = (p, now, from = 0, R = 350, to = from + 10) => { const at = V.london(now), out = []; for(const b of bays){ if(Math.abs(b.lat - p.lat) * K > R) continue; const d = M(p, b); if(d <= R && !shut(b.no, at, from, to)) out.push({...b, d, score:d + EXTRA[b.kind]}) } return out.sort((a, b) => a.score - b.score) };
B.name = b => KIND[b.kind];
/* "Pay and hours" line. Nothing known = "check signs" */
B.text = b => [b.price || (b.kind === 0 ? 'Price not known' : ''), b.hours, b.n > 1 ? b.n + ' spaces' : ''].filter(Boolean).join(' · ') + (b.src === 'map' ? ' · from the public map' : '') + ' · check signs';
if(typeof module !== 'undefined' && module.exports) module.exports = B; else root.ArtemisBays = B;
})(typeof window !== 'undefined' ? window : globalThis);
