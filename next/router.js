/* Artemis's own route-maker.
   Works out bike routes on the phone from pack/graph-next.json (streets, plus the paths and cut-throughs marked as open to bikes),
   timed at your real riding speed, and learns from the ways you actually ride.
   Used by index.html; also loads in Node for testing (module.exports).
   The usual one is the bicycle's. R.make(vehicle) gives a second one with its own map, for a vehicle with a motor (vehicles.js): everything only it does is behind MOT. */
(function(root){
'use strict';
function make(P){
const R = {}, MOT = !!(P && P.motor), VH = MOT ? (typeof module !== 'undefined' && module.exports ? require('./vehicles.js') : root.ArtemisVehicles) : null;
let G = null;

// how fast each kind of way is, as a share of your cruising speed
// 0 main, 1 tertiary, 2 residential, 3 service/living street, 4 cycleway, 5 path/track, 6 footway (walk), 7 steps (walk)
const CLS_SPEED = [1.0, 0.97, 0.9, 0.75, 0.9, 0.75, 1, 1];
const CLS_NAME = ['', '', '', '', 'the cycle path', 'the path', 'the footpath', 'the steps'];
const WALK_MS = 1.3, STEPS_MS = 0.55;  // pushing the bike; carrying it up/down steps
let SIGNAL_S = 10;                     // average wait at traffic lights (routes() sets it: shorter in the small hours)
const DISMOUNT_S = 12;                 // getting off to walk, and back on
const BARRIER_S = 20;                  // lifting the bike through a kissing gate/stile
const TURN_S = 4, SHARP_S = 9;          // slowing down for a turn / a sharp turn
const RIGHT_MAIN_S = 6, CROSS_MAIN_S = 5; // we ride on the left: turning right on or off a main road, or crossing one with no lights, means waiting for a gap
const SIG_GAP = 45;                    // one junction often has several lights drawn on the map: only wait once
const SHUT_S = 1200;                   // a park that's locked at this hour
// edge bits
const E_WALK = 1, E_ROUGH = 2, E_STEPS = 4, E_VIRTUAL = 16, E_UNLIT = 32, E_CYC = 64, E_SHUT = 128, E_PRIV = 256, E_X = 512, E_NIGHT = 1024, E_DEST = 2048; // E_X: not checked for cycling, only used to get out of a place you're already in. E_NIGHT: canal towpaths and parks (and anything only they lead to), daylight only. E_SHUT: in a park that's locked at night. E_CYC: on a signed cycle route (Cycleway/Quietway/LCN) that other riders use

const toRad = Math.PI / 180;
function hav(lon1, lat1, lon2, lat2){
  const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat/2) ** 2 + Math.cos(lat1*toRad) * Math.cos(lat2*toRad) * Math.sin(dLon/2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(a)));
}
function bearing(lon1, lat1, lon2, lat2){
  const k = Math.cos(lat1 * toRad);
  return (Math.atan2((lon2 - lon1) * k, lat2 - lat1) / toRad + 360) % 360;
}
const angDiff = (a, b) => ((b - a + 540) % 360) - 180; // signed, -180..180, + = right turn

/* ---------- load the graph ---------- */
R.load = function(j){
  const sc = j.scale || 1e6, n = j.nodes.length / 2;
  const lon = new Float64Array(n), lat = new Float64Array(n);
  for(let i = 0; i < n; i++){ lon[i] = j.nodes[2*i] / sc; lat[i] = j.lat0 + j.nodes[2*i+1] / sc }
  // directed edges
  const deg = new Int32Array(n + 1), list = [];
  for(let w = 0; w < j.ways.length; w++){
    const way = j.ways[w], cls = way[0], fl = way[1], nm = way[2];
    const walkAll = (fl & 16) !== 0, steps = cls === 7, rough = (fl & 8) !== 0, both = (fl & 4) !== 0, unlit = (fl & 32) !== 0, cyc = (fl & 128) !== 0, shut = (fl & 256) !== 0, more = (fl & 512 ? E_NIGHT : 0) | (fl & 1024 ? E_X : 0) | (fl & 2048 ? E_PRIV : 0) | (MOT && fl & 4096 ? E_DEST : 0);
    for(let k = 3; k < way.length - 1; k++){
      const a = way[k], b = way[k+1]; if(a === b) continue;
      const len = hav(lon[a], lat[a], lon[b], lat[b]);
      const base = (walkAll ? E_WALK : 0) | (steps ? E_STEPS | E_WALK : 0) | (rough ? E_ROUGH : 0) | (unlit ? E_UNLIT : 0) | (cyc ? E_CYC : 0) | (shut ? E_SHUT : 0) | more;
      // forward
      if(!(fl & 2) || both) list.push(a, b, len, cls, base, nm, w);
      // backward
      if(!(fl & 1) || both) list.push(b, a, len, cls, base, nm, w);
    }
  }
  const m = list.length / 7;
  for(let e = 0; e < m; e++) deg[list[7*e] + 1]++;
  for(let i = 0; i < n; i++) deg[i+1] += deg[i];
  const fill = deg.slice(0, n), to = new Int32Array(m), len = new Float32Array(m), cls = new Uint8Array(m), bits = new Uint16Array(m), name = new Int32Array(m), way = new Int32Array(m), from = new Int32Array(m), rb = new Uint8Array(m);
  for(let e = 0; e < m; e++){
    const a = list[7*e], p = fill[a]++;
    from[p] = a; to[p] = list[7*e+1]; len[p] = list[7*e+2]; cls[p] = list[7*e+3]; bits[p] = list[7*e+4]; name[p] = list[7*e+5]; way[p] = list[7*e+6]; if(j.ways[way[p]][1] & 64) rb[p] = 1;
  }
  const sig = new Uint8Array(n); for(const i of j.sig || []) sig[i] = 1;
  const bar = new Uint8Array(n); for(const i of j.bar || []) bar[i] = 1;
  const blk = new Uint8Array(n); for(const i of j.blk || []) blk[i] = 1;
  // can a bike ride out of this node? (for snapping the start)
  const rideable = new Uint8Array(n);
  for(let e = 0; e < m; e++) if(!(bits[e] & E_WALK)) rideable[from[e]] = 1;
  // joined-up pieces of the map: never start or end on a bit of path that doesn't connect to anything
  const comp = new Int32Array(n).fill(-1), compSize = []; const stack = [];
  for(let i = 0; i < n; i++){ if(comp[i] >= 0 || deg[i+1] === deg[i]) continue; const c = compSize.length; let sz = 0; comp[i] = c; stack.push(i);
    while(stack.length){ const u = stack.pop(); sz++; for(let e = deg[u]; e < deg[u+1]; e++){ const v = to[e]; if(comp[v] < 0){ comp[v] = c; stack.push(v) } } }
    compSize.push(sz) }
  let bigC = 0; compSize.forEach((z, c) => { if(z > compSize[bigC]) bigC = c });
  const linked = new Uint8Array(n); for(let i = 0; i < n; i++) if(comp[i] === bigC) linked[i] = 1;
  // the streets you can really ride between: every one can be reached from every other, both ways, on checked ways only. Anything cut off from that is treated as not checked
  { const back = new Int32Array(m), bo = new Int32Array(n + 1); for(let e = 0; e < m; e++) bo[to[e] + 1]++; for(let i = 0; i < n; i++) bo[i+1] += bo[i]; { const f = bo.slice(0, n); for(let e = 0; e < m; e++) back[f[to[e]]++] = e }
    const reach = (s, mask, rev) => { const on = new Uint8Array(n), st = [s]; on[s] = 1; let c = 1; while(st.length){ const u = st.pop(), a = rev ? bo : deg; for(let i = a[u]; i < a[u+1]; i++){ const e = rev ? back[i] : i, v = rev ? from[e] : to[e]; if(!on[v] && !(bits[e] & mask) && !blk[v]){ on[v] = 1; c++; st.push(v) } } } return [on, c] };
    const core = mask => { let best = null, bc = 0; for(let t = 0, e = Math.floor(m / 2); t < 12 && e < m; e++){ if(cls[e] > 1 || !linked[from[e]] || blk[from[e]] || (bits[e] & mask)) continue; t++; const A = reach(from[e], mask, false); if(A[1] <= bc) { e += 5000; continue } const B = reach(from[e], mask, true); let c = 0; for(let i = 0; i < n; i++) c += (A[0][i] &= B[0][i]); if(c > bc){ bc = c; best = A[0] } if(bc > n * 0.2) break; e += 5000 } return best };
    for(const bit of [E_X, E_NIGHT]){ const c = core(E_X | (bit === E_NIGHT ? E_NIGHT : 0)); if(c) for(let e = 0; e < m; e++) if(!c[from[e]] || !c[to[e]]) bits[e] |= bit } }
  // junctions on a main road (for right turns and crossings), and turns that aren't allowed
  const onMain = new Uint8Array(n); for(let e = 0; e < m; e++) if(cls[e] === 0) onMain[from[e]] = 1;
  const ban = new Map(); for(const [only, a, v, b, T] of j.res || []){ if(!ban.has(v)) ban.set(v, []); ban.get(v).push([only, a, b, T]) }
  const brgs = new Float32Array(m); for(let e = 0; e < m; e++) brgs[e] = bearing(lon[from[e]], lat[from[e]], lon[to[e]], lat[to[e]]);
  // spatial grid for nearest-node lookups
  const GS = 0.002, grid = new Map();
  for(let i = 0; i < n; i++){ if(deg[i+1] === deg[i]) continue; const k = Math.floor(lon[i] / GS) + ':' + Math.floor(lat[i] / GS); let a = grid.get(k); if(!a) grid.set(k, a = []); a.push(i) }
  G = {n, m, lon, lat, off:deg, linked, from, to, len, cls, bits, name, way, rb, names:j.names, nkey:j.names.map(streetKey), sig, bar, blk, rideable, grid, GS, onMain, ban, brgs, area:j.area, built:j.built,
       ridden:new Map(), virt:new Map(), virtList:[], links:[], blocks:[], bs:null, sp:null, avoid:new Map()};
  makeSegs();
  { const bad = G.names.map(x => /^(north circular road|pinkham way|a406|great cambridge road|angel road|a12|a102)$/i.test(x)); G.fastRd = new Uint8Array(m); for(let e = 0; e < m; e++) if(cls[e] === 0 && name[e] >= 0 && bad[name[e]] && !(bits[e] & (E_WALK | E_CYC))) G.fastRd[e] = 1 }
  if(MOT) motorRules(j);
  return {nodes:n, edges:m};
};
/* ---------- with a motor: speed limits, roads and turns that are shut at times, roads that are only for getting to a door ----------
   j.lim: mph for each way, 0 = not known. j.times: [way, 0 forwards / 1 backwards, times]. j.long: banned turns with a short road in between */
const GUESS = [25, 20, 20, 10, 10, 10, 10, 10], CLS_MOTOR = [1, 1, 0.92, 0.8, 1, 1, 1, 1]; // mph to time a road at when its limit isn't on the map: never shown as the limit
const CROSS_M = 150; // how far along a fast road still counts as crossing it
let NOW = [0, 0]; // London day and minute the route sets off
function motorRules(j){
  const m = G.m, lv = new Float32Array(m); G.limit = new Uint8Array(m); G.timed = new Map(); G.long = new Map(); const by = new Map();
  for(const [w, back, T] of j.times || []) by.set(w * 2 + back, T);
  for(let e = 0; e < m; e++){ const w = G.way[e], L = j.lim[w] || 0; G.limit[e] = L; lv[e] = Math.min(P.top, (L || GUESS[G.cls[e]]) * 0.44704) * CLS_MOTOR[G.cls[e]]; G.fastRd[e] = j.ways[w][1] & 8192 ? 1 : 0;
    if(by.has(w * 2) || by.has(w * 2 + 1)){ const W = j.ways[w]; let fwd = false, back = false; for(let i = 3; i < W.length - 1; i++){ if(W[i] === G.from[e] && W[i+1] === G.to[e]) fwd = true; if(W[i] === G.to[e] && W[i+1] === G.from[e]) back = true }
      const T = [...(fwd && by.get(w * 2) || []), ...(back && by.get(w * 2 + 1) || [])]; if(T.length) G.timed.set(e, T) } }
  for(const [only, T, ...n] of j.long || []){ const v = n[n.length-2]; if(!G.long.has(v)) G.long.set(v, []); G.long.get(v).push([only, T || null, n]) }
  G.lv = lv;
}
/* shut when she'd get there? From a little before the time worked out to 5 minutes after it */
const closedAt = (T, sec) => VH.during(T, NOW, sec * 0.6 / 60 - 1, sec / 60 + 5);
function longBan(e, f, prev){ const L = G.long.get(G.to[e]); if(!L) return false;
  for(const [only, T, n] of L){ let x = e, i = n.length - 3, on = true; for(; i >= 0; i--){ if(x < 0 || x >= G.m || G.from[x] !== n[i]) { on = false; break } x = prev[x] } if(on && (G.to[f] === n[n.length-1]) !== !!only && (!T || closedAt(T, 0) || closedAt(T, 1200))) return true } return false }
/* ---------- streets, junction to junction ----------
   The map draws a street as many tiny pieces (half are under 9 m), too short to time by GPS. These join them up: one per direction,
   split at junctions, lights, and where the name or kind of way changes. The key is made from where it starts and ends, so what's
   learned still fits after the weekly rebuild. */
function makeSegs(){
  const {n, m, off, from, to, cls, bits, name, sig, len} = G, nx = new Int32Array(m).fill(-1), pv = new Int32Array(m).fill(-1), X = E_X | E_STEPS;
  const n1 = new Int32Array(n).fill(-1), n2 = new Int32Array(n).fill(-1), many = new Uint8Array(n); // each corner's neighbours, on ways you can ride
  const meet = (a, b) => { if(n1[a] < 0 || n1[a] === b) n1[a] = b; else if(n2[a] < 0 || n2[a] === b) n2[a] = b; else many[a] = 1 };
  for(let e = 0; e < m; e++) if(!(bits[e] & X)){ meet(from[e], to[e]); meet(to[e], from[e]) }
  for(let e = 0; e < m; e++){ const v = to[e]; if(many[v] || sig[v] || G.blk[v] || (bits[e] & X)) continue;
    for(let f = off[v]; f < off[v+1]; f++) if(to[f] !== from[e] && !(bits[f] & X) && cls[f] === cls[e] && name[f] === name[e] && pv[f] < 0){ nx[e] = f; pv[f] = e; break } }
  const segOf = new Int32Array(m).fill(-1), first = [], last = [], L = [];
  const walk = e0 => { const s = first.length; let l = 0, e = e0, z = e0; while(e >= 0 && segOf[e] < 0){ segOf[e] = s; l += len[e]; z = e; e = nx[e] } first.push(e0); last.push(z); L.push(l) };
  for(let e = 0; e < m; e++) if(pv[e] < 0) walk(e); for(let e = 0; e < m; e++) if(segOf[e] < 0) walk(e); // then the rings
  G.nx = nx; G.segOf = segOf; G.segA = Int32Array.from(first); G.segZ = Int32Array.from(last); G.segL = Float32Array.from(L); G.segN = first.length;
}
const c5 = (lon, lat) => (Math.round((lon + 1) * 1e5) * 1e5 + Math.round((lat - 51) * 1e5)).toString(36); // a corner, to about a metre
const segKey = s => { const a = G.from[G.segA[s]], b = G.to[G.segZ[s]]; return c5(G.lon[a], G.lat[a]) + '-' + c5(G.lon[b], G.lat[b]) + '-' + Math.round(G.segL[s]).toString(36) };
const segBy = k => { // from the key straight to the corner it starts at: no list of every street (that took a phone over a second)
  const x = parseInt(String(k).split('-')[0], 36); if(!(x > 0)) return -1; const lat = x % 1e5 / 1e5 + 51, lon = Math.floor(x / 1e5) / 1e5 - 1, seen = new Set();
  for(const a of [-1e-5, 1e-5]) for(const b of [-1e-5, 1e-5]){ const c = Math.floor((lon + a) / G.GS) + ':' + Math.floor((lat + b) / G.GS); if(seen.has(c)) continue; seen.add(c);
    for(const v of G.grid.get(c) || []){ if(Math.abs(G.lon[v] - lon) > 1e-5 || Math.abs(G.lat[v] - lat) > 1e-5) continue; for(let e = G.off[v]; e < G.off[v+1]; e++){ const q = G.segOf[e]; if(G.segA[q] === e && segKey(q) === k) return q } } }
  return -1 };
const segBack = s => { const a = G.from[G.segA[s]], b = G.to[G.segZ[s]], w = G.way[G.segA[s]]; for(let e = G.off[b]; e < G.off[b+1]; e++){ const q = G.segOf[e]; if(q !== s && G.to[G.segZ[q]] === a && Math.abs(G.segL[q] - G.segL[s]) < 2) return q } return -1 }; // the same street the other way, if you can ride it
R.segOf = e => e >= 0 ? segKey(G.segOf[e]) : '';
R.segLine = s => { const out = [[G.lon[G.from[G.segA[s]]], G.lat[G.from[G.segA[s]]]]]; for(let e = G.segA[s], z = G.segZ[s];; e = G.nx[e]){ out.push([G.lon[G.to[e]], G.lat[G.to[e]]]); if(e === z) break } return out };
R.ready = () => !!G;
R.names = () => G ? G.names : [];
/* a street's shape, by name */
R.lines = function(name){ if(!G) return []; if(!G.byName){ G.byName = new Map(); for(let e = 0; e < G.m; e++){ if(G.name[e] < 0 || G.from[e] > G.to[e]) continue; const k = G.nkey[G.name[e]]; if(!G.byName.has(k)) G.byName.set(k, []); G.byName.get(k).push([[G.lon[G.from[e]], G.lat[G.from[e]]], [G.lon[G.to[e]], G.lat[G.to[e]]]]) } } return G.byName.get(streetKey(name)) || [] };
/* the spot on the road right outside a place: {lat, lon, d} */
/* traffic lights: one dot per junction, not one per arm */
R.signals = function(){ if(!G) return []; const seen = new Map(), out = [];
  for(let v = 0; v < G.n; v++){ if(!G.sig[v]) continue; const a = Math.floor(G.lat[v] * 4000), b = Math.floor(G.lon[v] * 2500); let dup = false;
    for(let i = -1; i < 2 && !dup; i++) for(let j = -1; j < 2 && !dup; j++) for(const q of seen.get((a + i) + ',' + (b + j)) || []) if(Math.hypot((q[0] - G.lon[v]) * 69200, (q[1] - G.lat[v]) * 110540) < 28){ dup = true; break }
    if(dup) continue; const q = [G.lon[v], G.lat[v]], k = a + ',' + b; (seen.get(k) || seen.set(k, []).get(k)).push(q); out.push(q) }
  return out };
R.spot = function(p){ if(!G) return null; // a road a camera car drives down, on the address's own street if we know it: not an alley or a footpath
  const key = streetKey(p.street), all = edgesNear(p, 90).filter(x => G.cls[x[0]] <= 3 && !(G.bits[x[0]] & (E_WALK | E_PRIV))); if(!all.length) return null;
  const named = key ? all.filter(x => G.name[x[0]] >= 0 && G.nkey[G.name[x[0]]] === key) : [], b = (named.length ? named : all).map(x => [x, x[2] + (named.length ? 0 : (G.cls[x[0]] === 3 ? 30 : 0) + (G.name[x[0]] < 0 ? 20 : 0))]).sort((x, y) => x[1] - y[1])[0][0];
  const i = G.from[b[0]], j = G.to[b[0]]; return {lon:G.lon[i] + (G.lon[j] - G.lon[i]) * b[1], lat:G.lat[i] + (G.lat[j] - G.lat[i]) * b[1], d:b[2], brg:G.brgs[b[0]]} };
/* the best way to ride up to a door: along its own road, in a direction you're allowed to cycle, with the door on the left if that's possible. at: a spot on the door's side of the road */
R.kerb = function(p, at){ if(!G || !at) return null; const key = streetKey(p.street), all = edgesNear(p, 90).filter(x => G.cls[x[0]] <= 3 && !(G.bits[x[0]] & (E_WALK | E_STEPS | E_PRIV))); if(!all.length) return null;
  const named = key ? all.filter(x => G.name[x[0]] >= 0 && G.nkey[G.name[x[0]]] === key) : [], L = (named.length ? named : all).map(x => [x, x[2] + (named.length ? 0 : (G.cls[x[0]] === 3 ? 30 : 0) + (G.name[x[0]] < 0 ? 20 : 0))]).sort((x, y) => x[1] - y[1]), b = G.brgs[L[0][0][0]];
  const ways = L.filter(x => x[1] < L[0][1] + 1.5).map(x => ({brg:Math.round(G.brgs[x[0][0]]) % 360, side:sideOn(x[0][0], at), off:Math.abs(angDiff(b, G.brgs[x[0][0]]))})).filter(x => x.side && (x.off < 25 || x.off > 155));
  return ways.find(x => x.side === 'left') || ways[0] || null };
R.built = () => G && G.built;

R.covers = function(p){
  if(!G) return false; const a = G.area, pad = 0.002;
  return p.lon > a.w + pad && p.lon < a.e - pad && p.lat > a.s + pad && p.lat < a.n - pad && nearest(p, false, 150) >= 0;
};

function nearest(p, rideOnly, maxM){
  const GS = G.GS, cx = Math.floor(p.lon / GS), cy = Math.floor(p.lat / GS);
  let best = -1, bd = maxM;
  for(let dx = -1; dx <= 1; dx++) for(let dy = -1; dy <= 1; dy++){
    const a = G.grid.get((cx+dx) + ':' + (cy+dy)); if(!a) continue;
    for(const i of a){ if(!G.linked[i] || (rideOnly && !G.rideable[i]) || G.blk[i]) continue; const d = hav(p.lon, p.lat, G.lon[i], G.lat[i]); if(d < bd){ bd = d; best = i } }
  }
  return best;
}
/* nearest point on any way: the node at the end of the closest stretch that's nearest to you */
function snap(p, rideFirst){
  if(rideFirst){ const r = nearest(p, true, 45); if(r >= 0) return r }
  return nearest(p, false, 150);
}

/* ---------- learning from your rides ----------
   traces: [[ [lon, lat, t(ms)], ... ], ...]. Every stretch you rode along a way makes that way a little cheaper;
   any stretch where you went somewhere the map has no way (an estate cut-through, a car park) becomes your own shortcut. */
const EGS = 0.0005; // ~35 x 55 m cells, each listing the ways within 20 m of it
function edgeGrid(){
  if(G.eg) return G.eg;
  const eg = new Map(), padLon = 0.0003, padLat = 0.0002;
  for(let e = 0; e < G.m; e++){
    const a = G.from[e], b = G.to[e];
    const x0 = Math.floor((Math.min(G.lon[a], G.lon[b]) - padLon) / EGS), x1 = Math.floor((Math.max(G.lon[a], G.lon[b]) + padLon) / EGS);
    const y0 = Math.floor((Math.min(G.lat[a], G.lat[b]) - padLat) / EGS), y1 = Math.floor((Math.max(G.lat[a], G.lat[b]) + padLat) / EGS);
    for(let x = x0; x <= x1; x++) for(let y = y0; y <= y1; y++){ const k = x * 1000000 + y; let l = eg.get(k); if(!l) eg.set(k, l = []); l.push(e) }
  }
  return G.eg = eg;
}
R.learn = function(traces){
  if(!G) return {ridden:0, shortcuts:0};
  G.ridden = new Map(); G.virt = new Map(); G.virtList = []; WIN = 2;
  const EG = edgeGrid();
  const near = p => { // nearest directed edge within 20 m: [edge, metres]
    let best = -1, bd = 20;
    const k = Math.cos(p[1] * toRad) * 111320, K = 110540;
    const a = EG.get(Math.floor(p[0] / EGS) * 1000000 + Math.floor(p[1] / EGS)); if(a){
      for(const e of a){
        const i = G.from[e], b = G.to[e];
        const ax = (G.lon[i]-p[0])*k, ay = (G.lat[i]-p[1])*K, ex = (G.lon[b]-G.lon[i])*k, ey = (G.lat[b]-G.lat[i])*K, L = ex*ex + ey*ey;
        const t = L ? Math.max(0, Math.min(1, -(ax*ex + ay*ey) / L)) : 0, d = Math.hypot(ax + t*ex, ay + t*ey);
        if(d < bd){ bd = d; best = e }
      }
    }
    return [best, bd];
  };
  let shortcuts = 0;
  for(const tr of traces || []){
    if(!tr || tr.length < 3) continue;
    let lastE = -1, lastI = -1, gap = null, offN = 0;
    for(let i = 0; i < tr.length; i++){
      const p = tr[i]; let [e, off] = near(p);
      if(e >= 0 && i > 0){ // pick the direction you were going
        const q = tr[i-1], brg = bearing(q[0], q[1], p[0], p[1]), a = G.from[e], b = G.to[e];
        if(hav(q[0], q[1], p[0], p[1]) > 4 && Math.abs(angDiff(brg, bearing(G.lon[a], G.lat[a], G.lon[b], G.lat[b]))) > 100){
          for(let r = G.off[b]; r < G.off[b+1]; r++) if(G.to[r] === a && G.way[r] === G.way[e]){ e = r; break }
        }
      }
      if(e >= 0){
        if(!MOT && gap && offN >= 3 && lastE >= 0){ // you came back onto the map after going well off it (not just GPS wobble)
          const pts = tr.slice(lastI, i + 1), d = pts.slice(1).reduce((s, q, k) => s + hav(pts[k][0], pts[k][1], q[0], q[1]), 0);
          const sec = (pts[pts.length-1][2] - pts[0][2]) / 1000;
          const a = G.to[lastE], b = G.from[e];
          const ms = sec > 0 ? Math.min(8, Math.max(1, d / sec)) : 0;
          const viaMap = ms ? search(a, b, {mode:'fast', ms:5.6}) : null;
          const mapSec = viaMap ? viaMap.reduce((s2, q) => s2 + (q.e != null ? edgeSec(q.e, 5.6) : q.virt.len / q.virt.ms), 0) : Infinity;
          if(d > 30 && d < 1500 && a !== b && ms && d / 5.6 < mapSec * 0.9){ // only if it really is a short cut
            const coords = [[G.lon[a], G.lat[a]], ...pts.slice(1, -1).map(q => [q[0], q[1]]), [G.lon[b], G.lat[b]]];
            addVirtual(a, b, coords, ms, tr);
            shortcuts++;
          }
        }
        gap = null; offN = 0; G.ridden.set(e, (G.ridden.get(e) || 0) + 1); lastE = e; lastI = i;
      } else if(lastE >= 0){ gap = true; if(off === 20) offN++ }
    }
  }
  for(const l of G.links) addLink(l);
  return {ridden:G.ridden.size, shortcuts};
};
/* ---------- how long each street really took ----------
   Fits a whole ride to the map (which streets, in which order), then splits the time between them.
   tr: [[lon, lat, t(ms)], ...] -> [{seg, m, s, t}], one per street ridden at least 60% of the way along.
   Waits by traffic lights are left out (routes add those themselves), and so are stops of over 2 minutes; any other wait is traffic and counts. */
R.times = function(tr){
  if(!G || !tr || tr.length < 4) return [];
  tr = tr.filter((p, i) => !i || p[2] > tr[i-1][2]); const D = i => hav(tr[i-1][0], tr[i-1][1], tr[i][0], tr[i][1]);
  // on foot at either end (to the door, or waiting for the order): keep from the first real riding to the last
  const fast = i => { let d = 0, k = i; while(k < tr.length && d < 25) { if(k > i) d += D(k); if(d < 25) k++ } return k < tr.length && d / ((tr[k][2] - tr[i][2]) / 1000) > 2.5 ? k : -1 };
  let a = 0, z = -1; while(a < tr.length && fast(a) < 0) a++; for(let i = tr.length - 1; i >= a && z < 0; i--) z = fast(i); if(z - a < 3) return []; tr = tr.slice(a, z + 1);
  const out = [], memo = new Map();
  const reach = (v, lim) => { // corners within lim metres of riding: corner -> [metres, edge you came by]
    let q = memo.get(v); if(q && q.lim >= lim) return q.d; const d = new Map([[v, [0, -1]]]), H = new Heap(), done = new Set(); H.push(0, v);
    while(H.size){ const u = H.pop(); if(done.has(u)) continue; done.add(u); const du = d.get(u)[0]; for(let e = G.off[u]; e < G.off[u+1]; e++){ if(G.bits[e] & (E_X | E_STEPS)) continue; const w = du + G.len[e], x = G.to[e]; if(w > lim) continue; const o = d.get(x); if(!o || w < o[0]){ d.set(x, [w, e]); H.push(w, x) } } }
    memo.set(v, {lim, d}); return d };
  const lights = p => { const cx = Math.floor(p[0] / G.GS), cy = Math.floor(p[1] / G.GS); for(let x = cx - 1; x <= cx + 1; x++) for(let y = cy - 1; y <= cy + 1; y++) for(const i of G.grid.get(x + ':' + y) || []) if(G.sig[i] && hav(p[0], p[1], G.lon[i], G.lat[i]) < 30) return true; return false };
  let row = null, rows = [];
  const flush = () => { // the best way through, back from the end
    if(rows.length > 3){ let c = rows[rows.length-1].c.reduce((x, y) => y.cost < x.cost ? y : x); const L = [c]; for(let i = rows.length - 1; i > 0; i--){ c = c.back; L.push(c) } L.reverse();
      let cur = null; const end = () => { if(cur && cur.m > 12 && cur.m >= G.segL[cur.g] * 0.6 && cur.s > 0) out.push({seg:segKey(cur.g), m:cur.m, s:cur.s, t:cur.t}); cur = null };
      const add = (e, m, s, t) => { const g = G.segOf[e]; if(!cur || cur.g !== g){ end(); cur = {g, m:0, s:0, t} } cur.m += m; cur.s += s };
      for(let i = 1; i < L.length; i++){ const p = L[i-1], q = L[i], dt = (rows[i].p[2] - rows[i-1].p[2]) / 1000, bits = [];
        if(p.e === q.e && q.t >= p.t - 3 / G.len[q.e]) bits.push([q.e, Math.max(0, q.t - p.t) * G.len[q.e]]);
        else { const d = reach(G.to[p.e], 0), mid = []; for(let v = G.from[q.e]; v !== G.to[p.e];){ const e = d.get(v)[1]; mid.push([e, G.len[e]]); v = G.from[e] } bits.push([p.e, (1 - p.t) * G.len[p.e]], ...mid.reverse(), [q.e, q.t * G.len[q.e]]) }
        const m = bits.reduce((x, y) => x + y[1], 0); let go = dt, wait = 0; if(dt > 5 && m / dt < 1.2){ go = Math.min(dt, m / 3); wait = dt - go; if(wait > 120 || lights(rows[i-1].p)) wait = 0 }
        if(wait) add(p.e, 0, wait, rows[i-1].p[2]); for(const [e, l] of bits) add(e, l, m ? go * l / m : 0, rows[i-1].p[2]) }
      end() } row = null; rows = [] };
  for(const p of tr){
    const near = edgesNear({lon:p[0], lat:p[1]}, 25).filter(x => !(G.bits[x[0]] & (E_X | E_STEPS))).sort((x, y) => x[2] - y[2]).slice(0, 12).map(([e, t, d]) => ({e, t, d, cost:d * d / 72, back:null}));
    if(!near.length){ if(row && p[2] - row.p[2] > 15000) flush(); continue }
    if(row){ const gc = hav(row.p[0], row.p[1], p[0], p[1]), lim = gc * 1.5 + 40;
      if(gc > 250) flush();
      else { const ok = []; for(const q of near){ let best = Infinity, back = null; for(const o of row.c){ let m; if(o.e === q.e && q.t >= o.t - 3 / G.len[q.e]) m = Math.max(0, q.t - o.t) * G.len[q.e]; else { const r = reach(G.to[o.e], lim).get(G.from[q.e]); if(!r) continue; m = (1 - o.t) * G.len[o.e] + r[0] + q.t * G.len[q.e] }
            const c = o.cost + Math.abs(m - gc) / 4; if(c < best){ best = c; back = o } } if(back){ q.cost += best; q.back = back; ok.push(q) } }
        if(ok.length){ row = {p, c:ok}; rows.push(row); continue } flush() } }
    row = {p, c:near}; rows.push(row) }
  flush(); return out;
};
/* sparse traces (Google Timeline: a point every few hundred metres): fill each gap with the most likely streets.
   Adds to "ridden" only (no shortcuts or speeds from sparse data). Call after learn(). */
R.learnSparse = function(traces, maxPairs = 4000){
  if(!G) return 0; let pairs = 0, added = 0;
  for(const tr of traces || []){
    for(let i = 1; i < (tr || []).length && pairs < maxPairs; i++){
      const a = tr[i-1], b = tr[i], d = hav(a[0], a[1], b[0], b[1]), dt = (b[2] - a[2]) / 1000;
      if(d < 40 || d > 900 || !(dt > 0) || d / dt < 1.8 || d / dt > 12) continue; // only bike-speed hops
      if(!R.covers({lon:a[0], lat:a[1]}) || !R.covers({lon:b[0], lat:b[1]})) continue;
      const s = snap({lon:a[0], lat:a[1]}, true), t = snap({lon:b[0], lat:b[1]}, true); if(s < 0 || t < 0 || s === t) continue;
      pairs++; const path = search(s, t, {mode:'fast', ms:5.4, plain:true}); if(!path) continue;
      let L = 0; for(const q of path) if(q.e != null) L += G.len[q.e]; if(L > d * 1.6 + 80) continue; // not plausible between those two points
      for(const q of path) if(q.e != null){ G.ridden.set(q.e, (G.ridden.get(q.e) || 0) + 1); added++ }
    }
  }
  return added;
};
/* streets you keep riding round: points just past where you left Artemis's route, [lon, lat, bearing] */
R.learnAvoid = function(pts){
  if(!G) return 0; G.avoid = new Map(); const EG = edgeGrid();
  for(const p of pts || []){
    const cell = EG.get(Math.floor(p[0] / EGS) * 1000000 + Math.floor(p[1] / EGS)); if(!cell) continue;
    const k = Math.cos(p[1] * toRad) * 111320, K = 110540; let best = -1, bd = 15;
    for(const e of cell){ const i = G.from[e], j = G.to[e];
      if(Math.abs(angDiff(p[2], bearing(G.lon[i], G.lat[i], G.lon[j], G.lat[j]))) > 45) continue;
      const ax = (G.lon[i]-p[0])*k, ay = (G.lat[i]-p[1])*K, ex = (G.lon[j]-G.lon[i])*k, ey = (G.lat[j]-G.lat[i])*K, L = ex*ex + ey*ey;
      const t = L ? Math.max(0, Math.min(1, -(ax*ex + ay*ey) / L)) : 0, d = Math.hypot(ax + t*ex, ay + t*ey); if(d < bd){ bd = d; best = e } }
    if(best >= 0) G.avoid.set(best, (G.avoid.get(best) || 0) + 1);
  }
  // a street you also ride often isn't one you avoid
  for(const [e, n] of G.avoid) if((G.ridden.get(e) || 0) >= n * 2) G.avoid.delete(e);
  return G.avoid.size;
};
const PROVEN = 3; // rides before a shortcut Artemis spotted is used without asking
function addVirtual(a, b, coords, ms, ride){
  const len = coords.slice(1).reduce((s, c, k) => s + hav(coords[k][0], coords[k][1], c[0], c[1]), 0), near = (u, v) => hav(G.lon[u], G.lat[u], G.lon[v], G.lat[v]) < 30;
  // the same shortcut ridden again (GPS never joins the map at quite the same corner): count the ride, keep the quicker one
  const ex = G.virtList.find(v => !v.mine && near(v.from, a) && near(v.to, b) && Math.abs(v.len - len) < 40 + v.len * 0.3);
  if(ex){ if(ex.ride !== ride){ ex.ride = ride; ex.n++ } if(ex.from === a && ex.to === b && len / ms < ex.len / ex.ms){ ex.coords = coords; ex.len = len; ex.ms = ms } return ex }
  const v = {from:a, to:b, coords, len, ms, id:G.virtList.length, n:1, ride};
  G.virtList.push(v); if(!G.virt.has(a)) G.virt.set(a, []); G.virt.get(a).push(v); return v;
}
/* the ones Artemis spotted: where they start and end, and how many rides */
R.spotted = () => G ? G.virtList.filter(v => !v.mine).map(v => ({a:[G.lon[v.from], G.lat[v.from]], b:[G.lon[v.to], G.lat[v.to]], n:v.n})) : [];
const okVirt = v => v.mine || v.n >= PROVEN;
/* ---------- her own shortcuts and blocked streets ----------
   links: [{a:[lon, lat], b:[lon, lat]}], joined to the nearest corner you can ride from and used both ways.
   blocks: [{p:[lon, lat], seg}], p is the spot that's blocked. Riding into a blocked street costs BLOCK_S, so a door on it can still be reached. */
const BLOCK_S = 1200, LINK_MS = 3;
function corner(p, r = 45){ let best = -1, bd = r; const cx = Math.floor(p[0] / G.GS), cy = Math.floor(p[1] / G.GS);
  for(let x = cx - 1; x <= cx + 1; x++) for(let y = cy - 1; y <= cy + 1; y++) for(const i of G.grid.get(x + ':' + y) || []){ const d = hav(p[0], p[1], G.lon[i], G.lat[i]); if(d >= bd || G.blk[i]) continue;
    let go = false; for(let e = G.off[i]; e < G.off[i+1] && !go; e++) go = !(G.bits[e] & (E_X | E_WALK)); if(go){ bd = d; best = i } } return best }
function addLink(l){ const a = corner(l.a), b = corner(l.b); if(a < 0 || b < 0 || a === b) return false;
  for(const [u, v, w] of [[a, b, [l.a, l.b]], [b, a, [l.b, l.a]]]){ const c = [[G.lon[u], G.lat[u]], ...w, [G.lon[v], G.lat[v]]], len = c.slice(1).reduce((s, q, k) => s + hav(c[k][0], c[k][1], q[0], q[1]), 0), x = {from:u, to:v, coords:c, len, ms:LINK_MS, id:G.virtList.length, mine:true};
    G.virtList.push(x); if(!G.virt.has(u)) G.virt.set(u, []); G.virt.get(u).push(x) } return true }
R.canLink = (a, b) => { if(!G) return false; const u = corner(a), v = corner(b); return u >= 0 && v >= 0 && u !== v };
R.setLinks = function(L){ if(!G) return; const keep = G.virtList.filter(v => !v.mine); G.links = L || []; G.virtList = []; G.virt = new Map(); for(const v of keep){ v.id = G.virtList.length; G.virtList.push(v); if(!G.virt.has(v.from)) G.virt.set(v.from, []); G.virt.get(v.from).push(v) } for(const l of G.links) addLink(l) };
R.setBlocks = function(L){ if(!G) return; G.blocks = []; G.bs = null; for(const b of L || []){ let s = segBy(b.seg); if(s < 0){ const q = R.segAt(b.p); s = q ? q.s : -1 } if(s < 0 || G.blocks.length > 65000) continue; // the street was redrawn: go by the spot
    G.bs = G.bs || new Uint16Array(G.segN); G.blocks.push(b.p); G.bs[s] = G.blocks.length; const k = segBack(s); if(k >= 0) G.bs[k] = G.blocks.length } };
/* the street at a spot (a finger on the map) */
R.segAt = (p, r = 25) => { if(!G) return null; const x = edgesNear({lon:p[0], lat:p[1]}, r).filter(x => !(G.bits[x[0]] & E_X)).sort((a, b) => a[2] - b[2])[0]; if(!x) return null; const s = G.segOf[x[0]], i = G.from[x[0]], j = G.to[x[0]];
  return {s, seg:segKey(s), name:G.name[x[0]] >= 0 ? G.names[G.name[x[0]]] : '', p:[G.lon[i] + (G.lon[j] - G.lon[i]) * x[1], G.lat[i] + (G.lat[j] - G.lat[i]) * x[1]]} };
/* the street just ahead on a route, `at` metres along it: this one, or the next if the junction is under `skip` metres away. p = halfway along what's left of it */
R.segAhead = function(r, at, skip = 15){ if(!G || !r || !r.edges) return null; const c = r.geometry.coordinates, E = r.edges; let d = hav(...c[0], ...(E[0] >= 0 ? along(E[0], r.startAt || 0) : c[0])); d = d > 3 ? d : 0; // the ride from where you stood to the road
  const runs = []; for(let i = 0; i < E.length; i++){ const e = E[i], s = e >= 0 ? G.segOf[e] : -1, l = e >= 0 ? G.len[e] * (1 - (i ? 0 : r.startAt || 0)) : G.virtList[-1 - e].len, q = runs[runs.length-1]; if(q && q.s === s && s >= 0) q.z = d + l; else runs.push({s, a:d, z:d + l, e}); d += l }
  const x = runs.find(q => q.s >= 0 && q.z - at > skip); if(!x) return null; const mid = (Math.max(at, x.a) + x.z) / 2; let k = 0, w = 0; for(; k < c.length - 1; k++){ const l = hav(...c[k], ...c[k+1]); if(w + l >= mid){ const t = l ? (mid - w) / l : 0; return {s:x.s, seg:segKey(x.s), name:G.name[x.e] >= 0 ? G.names[G.name[x.e]] : '', p:[c[k][0] + (c[k+1][0] - c[k][0]) * t, c[k][1] + (c[k+1][1] - c[k][1]) * t]} } w += l } return null };
const along = (e, t) => { const a = G.from[e], b = G.to[e]; return [G.lon[a] + (G.lon[b] - G.lon[a]) * t, G.lat[a] + (G.lat[b] - G.lat[a]) * t] };
const toBlock = (e, p) => { const k = G.bs && G.bs[G.segOf[e]]; if(!k) return 0; const b = G.blocks[k - 1]; return Math.abs(angDiff(G.brgs[e], bearing(p.lon, p.lat, b[0], b[1]))) < 90 ? BLOCK_S : 0 }; // setting off on a blocked street: towards the block, or away from it?

/* ---------- the search ---------- */
// mode: 'fast' (just quickest), 'quiet' (main roads cost more), 'nomain' (main roads only if there's no other way)
const MAIN_MULT = {fast:1, quiet:1.7, nomain:4};
function Heap(){ this.k = []; this.v = [] }
Heap.prototype.push = function(key, val){ const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
  while(i > 0){ const p = (i - 1) >> 1; if(k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p } k[i] = key; v[i] = val };
Heap.prototype.pop = function(){ const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
  if(n){ let i = 0; while(true){ let c = 2*i + 1; if(c >= n) break; if(c + 1 < n && k[c+1] < k[c]) c++; if(k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c } k[i] = lk; v[i] = lv }
  return top };
Object.defineProperty(Heap.prototype, 'size', {get(){ return this.k.length }});

/* your own speeds: rows of {seg, win, m, s, n} (speeds.js keeps them). Kept per street as a speed and how much to trust it, for this time of day and for the rest of the day */
let WIN = 2; // which part of the day a route is for (routes() sets it)
R.setSpeeds = function(rows){ if(!G) return 0; const by = new Map(); // street -> [metres, seconds, rides] for each of the three parts of the day
  for(const r of rows || []){ if(!(r.s > 0) || !(r.m > 0) || ![0, 1, 2].includes(r.win)) continue; const s = segBy(r.seg); if(s < 0) continue; const q = by.get(s) || new Float64Array(9); q[r.win * 3] = r.m; q[r.win * 3 + 1] = r.s; q[r.win * 3 + 2] = Math.min(10, r.n); by.set(s, q) }
  if(!by.size){ G.sp = null; return 0 }
  const at = new Int32Array(G.segN), v = new Float32Array(by.size * 3 + 3), n = new Float32Array(v.length), ov = new Float32Array(v.length), on = new Float32Array(v.length); let k = 0; // at: 0 = never ridden
  for(const [s, q] of by){ at[s] = ++k; for(let w = 0; w < 3; w++){ const i = k * 3 + w; if(q[w*3+1]){ v[i] = q[w*3] / q[w*3+1]; n[i] = q[w*3+2] }
    let a = 0, b = 0, c = 0; for(let x = 0; x < 3; x++) if(x !== w){ a += q[x*3]; b += q[x*3+1]; c += q[x*3+2] } if(b){ ov[i] = a / b; on[i] = Math.min(4, c) } } }
  G.sp = {at, v, n, ov, on, size:k}; return k };
function learned(e, ms, base){ // Artemis's estimate, nudged by your times at other hours, then by your times at this one. One odd ride only moves it a third of the way
  const q = G.sp, k = q.at[G.segOf[e]]; if(!k) return base; const i = k * 3 + WIN, l = G.len[e], cap = v => l / Math.max(ms * 0.3, Math.min(ms * 1.4, v));
  if(q.on[i]) base *= Math.max(0.85, Math.min(1.15, (4 + q.on[i] * cap(q.ov[i]) / base) / (4 + q.on[i]))); // at most 15% either way
  return q.n[i] ? (2 * base + q.n[i] * cap(q.v[i])) / (2 + q.n[i]) : base;
}
/* ---------- hills ----------
   Speed up or down a slope on an assisted hire bike: rider plus motor put out about 370 W, bike and rider weigh about 125 kg.
   Up to about 3% the motor keeps you at your usual speed; 5% is about 17 km/h, 8% about 11. Downhill you gain a little, then brake. */
const HILL_W = 370, HILL_KG = 125, climbMs = new Float32Array(26); // index = slope in %
for(let g = 0; g < 26; g++){ let lo = 0.8, hi = 12; for(let i = 0; i < 40; i++){ const v = (lo + hi) / 2; (HILL_KG * 9.81 * (g / 100 + 0.01) * v + 0.36 * v ** 3 < HILL_W) ? lo = v : hi = v } climbMs[g] = lo }
const climbAt = g => { const x = Math.min(24.99, g), i = Math.floor(x); return climbMs[i] + (climbMs[i + 1] - climbMs[i]) * (x - i) };
let HG = null;
R.heights = function(h){ HG = h; if(G) G.ht = null };
const heightAt = (lat, lon) => { const x = (lon - HG.w) / HG.dx, y = (lat - HG.s) / HG.dy, i = Math.floor(x), j = Math.floor(y); if(i < 0 || j < 0 || i >= HG.nx - 1 || j >= HG.ny - 1) return null;
  const k = j * HG.nx + i, a = x - i, b = y - j, h = HG.h; return ((h[k] * (1-a) + h[k+1] * a) * (1-b) + (h[k+HG.nx] * (1-a) + h[k+HG.nx+1] * a) * b) / 10 };
R.heightAt = (lat, lon) => HG ? heightAt(lat, lon) : null;
function hillMs(e, ms){ // your speed on this stretch, with its slope
  if(!HG) return ms; if(!G.ht){ G.ht = new Float32Array(G.n); for(let v = 0; v < G.n; v++) G.ht[v] = heightAt(G.lat[v], G.lon[v]) ?? NaN }
  const a = G.ht[G.from[e]], b = G.ht[G.to[e]]; if(!(a === a) || !(b === b)) return ms;
  const g = (b - a) / Math.max(25, G.len[e]) * 100; // very short stretches: don't let rounding turn into a cliff
  return g > 0 ? Math.min(ms, climbAt(g)) : g < -7 ? ms : ms * (1 + Math.min(0.1, -g * 0.033));
}
function edgeSec(e, ms){
  const b = G.bits[e];
  if(MOT){ const v = G.lv[e], base = G.len[e] / (v * Math.min(1, ms / P.top) * (b & E_ROUGH ? 0.75 : 1)); return G.sp ? Math.max(G.len[e] / Math.min(P.top, v * 1.05), learned(e, v, base)) : base } // never timed over the limit, however fast she's been
  if(b & E_STEPS) return G.len[e] / STEPS_MS;
  if(b & E_WALK) return G.len[e] / WALK_MS;
  const base = G.len[e] / (hillMs(e, ms) * CLS_SPEED[G.cls[e]] * (b & E_ROUGH ? 0.75 : 1));
  return G.sp ? learned(e, ms, base) : base;
}
const streetKey = x => String(x || '').toLowerCase().replace(/[.'’`]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map(w => ({rd:'road', st:'street', ave:'avenue', av:'avenue', ln:'lane', gdns:'gardens', gdn:'garden', sq:'square', pl:'place', cres:'crescent', ter:'terrace', terr:'terrace', cl:'close', dr:'drive', gr:'grove', ct:'court', pk:'park', hl:'hill', wy:'way', mws:'mews'})[w] || w).join('');
/* every stretch of road near a point, with where along it the point sits: [edge, share along it, metres away] */
function edgesNear(p, r){
  const EG = edgeGrid(), out = [], k = Math.cos(p.lat * toRad) * 111320, K = 110540, seen = new Set();
  const nx = Math.ceil(r / 34), ny = Math.ceil(r / 55), cx = Math.floor(p.lon / EGS), cy = Math.floor(p.lat / EGS);
  for(let x = cx - nx; x <= cx + nx; x++) for(let y = cy - ny; y <= cy + ny; y++) for(const e of EG.get(x * 1000000 + y) || []){
    if(seen.has(e)) continue; seen.add(e); const i = G.from[e], j = G.to[e]; if(!G.linked[i] || G.blk[i] || G.blk[j]) continue;
    const ax = (G.lon[i] - p.lon) * k, ay = (G.lat[i] - p.lat) * K, ex = (G.lon[j] - G.lon[i]) * k, ey = (G.lat[j] - G.lat[i]) * K, L = ex*ex + ey*ey;
    const t = L ? Math.max(0, Math.min(1, -(ax*ex + ay*ey) / L)) : 0, d = Math.hypot(ax + t*ex, ay + t*ey); if(d <= r) out.push([e, t, d]);
  }
  return out;
}
/* where you set off: the road you're on (and the way you're facing), not the nearest corner */
const noGo = o => E_X | (o && o.offroad === false ? E_NIGHT : 0); // what a route may not use
function starts(p, brg, o){
  const X = noGo(o), all = edgesNear(p, 160), wrong = e => brg != null && Math.abs(angDiff(brg, G.brgs[e])) > 110 ? (o && o.back) || 30 : 0; // o.back: seconds against turning round while riding (guide.js)
  const by = (L, m) => { const near = Math.min(...L.map(x => x[2])); return L.filter(x => x[2] <= near + m).map(([e, t, d]) => ({e, t, d, extra: (d - near) * 1.5 + wrong(e) + toBlock(e, p)})) };
  let L = all.filter(x => x[2] <= 30 && !(G.bits[x[0]] & X)); if(L.length){ const A = by(L, 12), B = G.bs ? G.blocks.filter(b => hav(p.lon, p.lat, b[0], b[1]) < 160) : []; if(MOT || !B.length) return A;
    // blocked just ahead on a one-way street, nowhere to turn off: push the bike back to another street. Never to one that's past the block
    const past = (e, t) => { const q = along(e, t), k = Math.cos(p.lat * toRad) * 111320, x = (q[0] - p.lon) * k, y = (q[1] - p.lat) * 110540, L2 = x*x + y*y; return L2 > 1 && B.some(b => { const u = (b[0] - p.lon) * k, v = (b[1] - p.lat) * 110540; return (u*x + v*y) / Math.sqrt(L2 * (u*u + v*v) || 1) > 0.5 }) };
    return [...A, ...all.filter(x => !(G.bits[x[0]] & X) && !G.bs[G.segOf[x[0]]] && !past(x[0], x[1])).map(([e, t, d]) => ({e, t, d, extra:240 + d * 1.25 / WALK_MS + wrong(e)}))] }
  // inside an estate or a yard: out by the way you're on, or on foot to the nearest street
  const out = MOT ? [] : all.filter(x => x[2] <= 60 && (G.bits[x[0]] & X) && !(G.bits[x[0]] & E_STEPS)); L = all.filter(x => !(G.bits[x[0]] & X)); if(!L.length) L = edgesNear(p, 500).filter(x => !(G.bits[x[0]] & X));
  return [...(out.length ? by(out, 12) : []), ...(L.length ? by(L, 25).map(x => ({...x, extra:60 + x.d * 1.25 / WALK_MS + wrong(x.e)})) : [])];
}
/* where you stop: the spot on the address's own street right outside the door. A road behind the building is never "closest".
   With no street name (blocks, estates, map taps) every way nearby counts, and the walk from bike to door is timed in. */
/* pull in on the left: which side of you the door is on when you arrive along road e. to.side = {lat, lon, sec}: the building, and how many seconds longer she'll ride to get it on her left */
function sideOn(e, q){ const i = G.from[e], j = G.to[e], k = Math.cos(q.lat * toRad) * 111320, ex = (G.lon[j] - G.lon[i]) * k, ey = (G.lat[j] - G.lat[i]) * 110540, L = Math.hypot(ex, ey) || 1;
  const x = (ex * (q.lat - G.lat[i]) * 110540 - ey * (q.lon - G.lon[i]) * k) / L; return Math.abs(x) < 2 ? '' : x > 0 ? 'left' : 'right' }
/* turning back on yourself near the end, even over two quick corners (a gap in a dual carriageway): the turn that starts it, [road, next road], or null. Only that turn is ruled out: the roads themselves may be the proper way to the door */
function flips(r){ const E = r.edges; let left = 0; for(let i = E.length - 1; i > 0 && left < 800; i--){ const b = E[i]; if(b < 0) return null; left += G.len[b]; let m = 0;
    for(let j = i - 1; j >= 0 && m < 45; j--){ const a = E[j]; if(a < 0) break; if(Math.abs(angDiff(G.brgs[a], G.brgs[b])) > 155) return [a, E[j + 1]]; m += G.len[a] } } return null }
function ends(p, o){
  const X = noGo(o); let all = []; for(const r of [140, 350, 800]){ all = edgesNear(p, r).filter(x => !(G.bits[x[0]] & X) && !(MOT && G.fastRd[x[0]])); if(all.length) break } // only ever stops on a checked way; the last bit is on foot
  { const st = all.filter(x => !(G.bits[x[0]] & E_NIGHT)), n = Math.min(...all.map(x => x[2])); if(st.some(x => x[2] < n + 40)) all = st } // on a street rather than the towpath below it
  const key = streetKey(p.street); let L = [];
  if(key) L = all.filter(x => x[2] <= 110 && G.name[x[0]] >= 0 && G.nkey[G.name[x[0]]] === key && !(G.bits[x[0]] & E_STEPS));
  if(L.length && !p.block){ const n = Math.min(...L.map(x => x[2])); L = L.filter(x => x[2] <= n + 10); // the whole street is on offer: take the stretch outside the house
    const by = L.filter(x => x[1] > 0.02 && x[1] < 0.98); if(by.length) L = by } // and the stretch the door is really alongside, not a stub just past it (it stopped 20 m on, with no side to tell)
  else { const n = all.length ? Math.min(...all.map(x => x[2])) : 0; L = all.filter(x => x[2] <= Math.max(n + 12, 45)) }
  return L.map(([e, t, d]) => ({e, t, d, walk:d * 1.25 / WALK_MS + (p.side && sideOn(e, p.side) === 'right' ? p.side.sec : 0)}));
}
function turnSec(e, f, o){ // from road e into road f (both real)
  const v = G.to[e], a = angDiff(G.brgs[e], G.brgs[f]), A = Math.abs(a), w = (G.bits[f] & E_WALK) !== 0;
  let c = A > 150 ? (o.to && o.to.side ? 60 + o.to.side.sec + 60 : 60) : A > 100 ? SHARP_S : A > 45 ? TURN_S : 0;
  if(G.onMain[v] && !w && !G.sig[v]){ const m1 = G.cls[e] === 0, m2 = G.cls[f] === 0; if(a > 45 && A <= 150 && (m1 || m2)) c += RIGHT_MAIN_S; else if(!m1 && !m2 && A < 100) c += CROSS_MAIN_S }
  if(w && !(G.bits[e] & E_WALK)) c += DISMOUNT_S;
  return c;
}
function banned(e, f, sec = 0){ const L = G.ban.get(G.to[e]); if(!L || (G.bits[f] & E_WALK)) return false; const a = G.from[e], b = G.to[f]; let only = false, hit = false;
  for(const [k, x, y, T] of L) if(x === a && (!MOT || !T || closedAt(T, sec))){ if(!k && y === b) return true; if(k){ only = true; if(y === b) hit = true } } return only && !hit }
/* A* over roads rather than corners, so every turn, light and banned turn is timed exactly. States >= G.m are your own shortcuts. */
function searchE(S, T, o){
  const X = o.any && !MOT ? 0 : noGo(o), m = G.m, N = m + G.virtList.length, ms = o.ms, mm = MAIN_MULT[o.mode] || 1, pen = o.pen;
  // working memory is kept between searches and only the touched parts are cleared: much quicker on a phone
  if(!G.wk || G.wk.g.length < N) G.wk = {g:new Float64Array(N + 64).fill(Infinity), prev:new Int32Array(N + 64).fill(-1), done:new Uint8Array(N + 64), since:new Float32Array(N + 64), free:new Uint8Array(N + 64), run:new Float32Array(N + 64), hit:[]};
  const {g, prev, done, since, free, run, hit} = G.wk; for(const i of hit){ g[i] = Infinity; prev[i] = -1; done[i] = 0 } hit.length = 0;
  const tgt = new Map(); for(const t of T){ if(!tgt.has(t.e)) tgt.set(t.e, t) }
  const tp = o.to, hk = MOT ? (o.own ? 0.6 : 0.95) / P.top : (o.own ? 0.42 : o.mode !== 'fast' ? 0.6 : 0.7) / ms, endN = e => e < m ? G.to[e] : G.virtList[e - m].to, cosT = Math.cos(tp.lat * toRad) * 111195, h = o.flat ? () => 0 : i => { const x = (G.lon[i] - tp.lon) * cosT, y = (G.lat[i] - tp.lat) * 111195; return Math.sqrt(x*x + y*y) * hk * 0.999 };
  const weigh = (e, c) => { const b = G.bits[e], w = (b & E_WALK) !== 0;
    if(G.cls[e] === 0 && !w) c *= mm; else if(G.cls[e] === 1 && !w && o.mode === 'quiet') c *= 1.15;
    if(o.mode !== 'fast' && (b & E_UNLIT) && o.dark) c *= 1.5;
    if(o.own){ const rn = G.ridden.get(e) || 0; if(rn) c *= rn >= 3 ? 0.65 : 0.8; const av = G.avoid.get(e) || 0; if(av) c *= 1 + 0.35 * Math.min(av, 3) }
    if((b & E_CYC) && !w && o.mode !== 'fast' && o.mode !== 'main' && !o.plain) c *= 0.88;
    if(o.mode === 'main' && G.cls[e] !== 0) c *= 1.5;
    if(b & X) c *= 3;
    if(pen && pen.has(e)) c *= pen.get(e); return c };
  const H = new Heap(); let best = Infinity, bestE = -1, bestT = null;
  const tryEnd = (e, at, from0) => { const t = tgt.get(e); if(!t || t.t < from0) return; const c = at + weigh(e, edgeSec(e, ms)) * (t.t - from0) + t.walk; if(c < best){ best = c; bestE = e; bestT = t; return true } };
  const endPrev = new Map();
  const bs = o.any ? null : G.bs, so = G.segOf, nt = o.noT, shun = o.shun && o.shun.size ? o.shun : null;
  for(const s of S){ const c0 = s.extra + (s.walkIn || 0); if(tryEnd(s.e, c0, s.t)) endPrev.set(s.e, -2);
    const c = c0 + weigh(s.e, edgeSec(s.e, ms)) * (1 - s.t); if(c < g[s.e]){ if(g[s.e] === Infinity) hit.push(s.e); g[s.e] = c; prev[s.e] = -1; since[s.e] = 999; if(MOT) free[s.e] = (G.bits[s.e] & E_DEST ? 1 : 0) | (G.timed.has(s.e) && closedAt(G.timed.get(s.e), 0) ? 2 : 0) | (G.fastRd[s.e] ? 4 : 0); run[s.e] = 0; H.push(c + h(G.to[s.e]), s.e) } }
  let pops = 0;
  while(H.size){
    if(H.k[0] >= best) break;
    const e = H.pop(); if(done[e]) continue; done[e] = 1; if(++pops > 900000) return null;
    const v = endN(e), ge = g[e], real = e < m; if(G.blk[v]) continue;
    const lit = G.sig[v] && since[e] > SIG_GAP && !(real && (G.bits[e] & E_WALK));
    const base = ge + (lit ? (o.mainSig && real && G.cls[e] === 0 ? o.mainSig : SIGNAL_S) : 0) + (G.bar[v] ? BARRIER_S : 0), sg = G.sig[v] ? 0 : since[e];
    for(let f = G.off[v]; f < G.off[v+1]; f++){
      if(done[f] || (real && banned(e, f, ge))) continue;
      if((G.bits[f] & X) && !(real && (G.bits[e] & X))) continue; // off a checked way there's no going back onto one that isn't
      let c = base + (real ? turnSec(e, f, o) : 0), fr = 0, rn = 0;
      if(MOT){ // free: 1 = still on the "access only" road she set off from, 2 = still on one that has shut round her. Otherwise no riding through either
        const d = G.bits[f] & E_DEST, T = G.timed.get(f), now = T && closedAt(T, c); if(real && (G.bits[e] & E_DEST) && !d && !(free[e] & 1)) continue; if(now && !(free[e] & 2)) continue; if(real && longBan(e, f, prev)) continue;
        fr = (d && free[e] & 1) | (now ? 2 : 0);
        if(G.fastRd[f]){ if(free[e] & 4) fr |= 4; else if((rn = run[e] + G.len[f]) > CROSS_M) continue; c += G.len[f] / ms * 20 } } // across a fast road, never along it, unless that's where she's setting off from
      if(G.fastRd[f]) c += G.len[f] / ms * 5; // the North Circular and roads like it: fast dual carriageways, only if there's no other way in or out
      if((G.bits[f] & E_SHUT) && (o.shut || c > o.dusk) && !(real && (G.bits[e] & E_SHUT))) c += SHUT_S;
      else if((G.bits[f] & E_NIGHT) && !o.allHours && c > o.dusk && !(real && (G.bits[e] & E_NIGHT))) c += SHUT_S; // it would be getting dark by the time you're there
      if(nt && real && nt.has(e) && nt.get(e).has(f)) c += 900;
      if(shun && shun.has(f) && !(real && shun.has(e))) c += shun.get(f); // a street she's just ridden past: only if it's still well worth it
      if(bs && bs[so[f]] && !(real && so[e] === so[f])) c += BLOCK_S; // turning round on it counts as going in again
      if(tgt.has(f) && tryEnd(f, c, 0)) endPrev.set(f, e);
      c += weigh(f, edgeSec(f, ms));
      if(c < g[f]){ if(g[f] === Infinity) hit.push(f); g[f] = c; prev[f] = e; since[f] = sg + G.len[f]; if(MOT){ free[f] = fr; run[f] = rn } H.push(c + h(G.to[f]), f) }
    }
    const vs = G.virt.get(v); // shortcuts you added, or have ridden three times, are used like any street. One Artemis only thinks it saw: just in "your way"
    if(vs) for(const vv of vs){ const f = m + vv.id; if(done[f] || !(o.own || o.any || okVirt(vv))) continue; let c = base + vv.len / vv.ms * 0.9; if(pen && pen.has(-1 - vv.id)) c *= pen.get(-1 - vv.id); if(c < g[f]){ if(g[f] === Infinity) hit.push(f); g[f] = c; prev[f] = e; since[f] = sg + vv.len; if(MOT) free[f] = run[f] = 0; H.push(c + h(vv.to), f) } }
  }
  if(bestE < 0) return null;
  const path = []; let e = endPrev.get(bestE), last = bestE; const item = x => x < m ? {e:x, a:G.from[x], b:G.to[x]} : {virt:G.virtList[x - m], a:G.virtList[x - m].from, b:G.virtList[x - m].to};
  path.push(item(last)); if(e !== -2) while(e >= 0){ path.push(item(e)); last = e; e = prev[e] }
  path.reverse(); const st = S.filter(s => s.e === last).sort((x, y) => x.extra - y.extra)[0];
  path.startAt = st ? st.t : 0; path.endAt = bestT.t; path.endD = bestT.d; return path;
}
/* the street itself can't be ridden to (shut at this hour, or motors not allowed): the nearest road that can, and the rest on foot */
function nearEnds(S, p, o){ searchE(S, [], {mode:'fast', ms:o.ms || P.pace, to:p, offroad:o.offroad}); const done = G.wk.done, all = edgesNear(p, 800).filter(x => done[x[0]] && !(G.bits[x[0]] & E_X) && !G.fastRd[x[0]]), n = Math.min(...all.map(x => x[2]));
  return all.filter(x => x[2] <= n + 12 && !(G.timed.has(x[0]) && closedAt(G.timed.get(x[0]), 600))).map(([e, t, d]) => ({e, t, d, walk:d * 1.25 / WALK_MS})) }
/* corner to corner, for filling gaps in old rides */
function search(s, t, o){
  const S = []; for(let e = G.off[s]; e < G.off[s+1]; e++) S.push({e, t:0, extra:0}); const T = []; for(let f = G.off[t]; f < G.off[t+1]; f++) for(let e = G.off[G.to[f]]; e < G.off[G.to[f]+1]; e++) if(G.to[e] === t) T.push({e, t:1, walk:0, d:0});
  return s === t ? null : searchE(S, T, {...o, any:true, to:{lon:G.lon[t], lat:G.lat[t]}});
}

/* ---------- turn a path into a route Artemis can ride (same shape as the routing server's) ---------- */
function build(path, from, to, ms){
  const coords = [], segs = [], n = path.length; // segs: one per stretch, with metres and seconds
  const push = c => { const l = coords[coords.length-1]; if(!l || l[0] !== c[0] || l[1] !== c[1]) coords.push(c) };
  const clock = [[0, 0]], marks = []; // clock: [metres, seconds] at each corner. marks: metres along at the start of each road
  let dist0 = 0, dur = 0, mainM = 0, mainLights = 0, since = 999, pe = -1;
  const startC = [from.lon, from.lat]; push(startC);
  for(let i = 0; i < n; i++){ const p = path[i]; marks.push(dist0);
    if(p.virt){
      const v = p.virt; v.coords.forEach(push); const sec = v.len / v.ms;
      segs.push({len:v.len, sec, name:'your shortcut', walk:false, cls:2, way:-10 - v.id, a:v.coords[0], b:v.coords[v.coords.length-1], a2:v.coords[1], b2:v.coords[v.coords.length-2], shortcut:true});
      dist0 += v.len; dur += sec; since += v.len; pe = -1; clock.push([dist0, dur]); continue;
    }
    const e = p.e, b = G.bits[e], isWalk = (b & E_WALK) !== 0, t0 = i === 0 ? path.startAt || 0 : 0, t1 = i === n - 1 ? path.endAt ?? 1 : 1;
    const ac = t0 > 0 ? along(e, t0) : [G.lon[p.a], G.lat[p.a]], bc = t1 < 1 ? along(e, t1) : [G.lon[p.b], G.lat[p.b]], len = G.len[e] * Math.max(0, t1 - t0);
    let sec = edgeSec(e, ms) * Math.max(0, t1 - t0), stop = 0;
    if(i === 0){ const d = hav(from.lon, from.lat, ac[0], ac[1]); if(d > 3){ dist0 += d; dur += d > 30 ? d * 1.25 / WALK_MS : d / ms } }
    if(pe >= 0) stop += turnSec(pe, e, {});
    if(i > 0){ const v = p.a; if(G.sig[v] && since > SIG_GAP && !(pe >= 0 && (G.bits[pe] & E_WALK))) { stop += SIGNAL_S; if(pe >= 0 && G.cls[pe] === 0) mainLights++ } if(G.sig[v]) since = 0; if(G.bar[v]) stop += BARRIER_S }
    since += len; sec += stop; push(ac); push(bc);
    const nm = G.name[e] >= 0 ? G.names[G.name[e]] : CLS_NAME[G.cls[e]];
    if(len > 0.5 || n === 1) segs.push({len, sec, name:nm, walk:isWalk, why: b & E_STEPS ? 'steps' : isWalk ? 'footpath' : '', cls:G.cls[e], way:G.way[e], a:ac, b:bc, main: G.cls[e] === 0 && !isWalk, rb: !!G.rb[e] && !isWalk, exits: G.rb[e] ? exitsAt(e, i < n - 1 ? path[i+1].e : -1) : 0});
    dist0 += len; dur += sec; if(G.cls[e] === 0 && !isWalk) mainM += len; pe = e; clock.push([dist0, dur]);
  }
  const le = path[n-1].e, endC = coords[coords.length-1], gap = hav(to.lon, to.lat, endC[0], endC[1]);
  // walk-the-bike stretches, with where they start along the route
  const walks = []; let at = 0;
  for(let i = 0; i < segs.length; i++){
    const s = segs[i];
    if(s.walk){ const last = walks[walks.length-1]; if(last && Math.abs(last.at + last.len - at) < 1) last.len += s.len; else walks.push({at, len:s.len, name:s.name, why:s.why, loc:s.a}) }
    at += s.len;
  }
  const steps = makeSteps(segs);
  return {geometry:{type:'LineString', coordinates:coords}, distance:dist0, duration:dur, legs:[{steps}], clock, marks, mainPct: dist0 ? Math.round(mainM / dist0 * 100) : 0,
    walks: walks.filter(w => w.len >= 8), local:true, named:true, quiet:false, edges:path.map(p => p.virt ? -1 - p.virt.id : p.e), endName: le != null && G.name[le] >= 0 ? G.names[G.name[le]] : '', toDoor:Math.round(gap), side:to.side && le != null ? sideOn(le, to.side) : '', shutPark:path.some(p => p.e != null && (G.bits[p.e] & E_SHUT)), shortcuts:path.filter(p => p.virt).length, unproven:path.filter(p => p.virt && !okVirt(p.virt)).length, startAt:path.startAt || 0, mainLights};
}
/* roads you could leave a roundabout by at the end of this bit of it, for "take the second exit": streets, and whichever way you're really taking */
function exitsAt(e, next){ const v = G.to[e], seen = new Set(); let c = 0; for(let f = G.off[v]; f < G.off[v+1]; f++){ if(G.rb[f] || G.to[f] === G.from[e] || seen.has(G.to[f])) continue; if(f !== next && (G.cls[f] > 2 || (G.bits[f] & (E_WALK | E_X)))) continue; seen.add(G.to[f]); c++ } return c }
/* turns at every junction where you change way and actually turn (or the street name changes) */
function makeSteps(segs){
  if(!segs.length) return [];
  // group edges of the same way (and same walk state) into legs
  const legs = [];
  { let i = segs.findIndex(s => !s.rb), z = segs.length - 1; while(z >= 0 && segs[z].rb) z--; segs = segs.map((s, k) => s.rb && (i < 0 || k < i || k > z) ? {...s, rb:false} : s) } // starting or stopping on one: it's just a road
  for(const s of segs){
    const l = legs[legs.length-1];
    if(l && s.rb && l.rb){ l.len += s.len; l.sec += s.sec; l.end = s.b; l.endPrev = s.a; l.exits += s.exits; l.segs.push(s); continue }
    if(l && !l.rb && !s.rb && l.way === s.way && l.walk === s.walk){ l.len += s.len; l.sec += s.sec; l.end = s.b; l.endPrev = s.a2 || s.a; continue }
    legs.push({way:s.way, name:s.name, walk:s.walk, why:s.why, len:s.len, sec:s.sec, start:s.a, startNext:s.b2 || s.b, end:s.b, endPrev:s.a2 || s.a, segs:[s], rb:!!s.rb, exits:s.exits || 0});
  }
  // fold tiny bits (a few metres of crossing or cycle-path link) into the next leg, so there are no "turn onto the cycle path (5 m)" calls
  for(let i = legs.length - 2; i >= 0; i--){
    const l = legs[i];
    if(l.len < 30 && i < legs.length - 1 && !l.rb && !legs[i+1].rb){ const nx = legs[i+1];
      if(i === 0 || l.walk === nx.walk){ nx.len += l.len; nx.sec += l.sec; nx.start = l.start; nx.startNext = l.startNext; nx.segs = [...l.segs, ...nx.segs]; legs.splice(i, 1) } }
  }
  // the same street over several bits: one leg
  const canon = x => (x || '').replace(/[’`]/g, "'").toLowerCase();
  for(let i = legs.length - 1; i > 0; i--){
    const a = legs[i-1], b = legs[i];
    if(!a.rb && !b.rb && a.walk === b.walk && canon(a.name) === canon(b.name) && Math.abs(angDiff(bearing(a.endPrev[0], a.endPrev[1], a.end[0], a.end[1]), bearing(b.start[0], b.start[1], b.startNext[0], b.startNext[1]))) < 35){
      a.len += b.len; a.sec += b.sec; a.end = b.end; a.endPrev = b.endPrev; a.segs.push(...b.segs); legs.splice(i, 1) }
  }
  // turn direction: measured ~20 m before and after the junction, not on the tiny last/first bit
  const ptBack = (l, m) => { let d = 0; for(let k = l.segs.length - 1; k >= 0; k--){ const sg = l.segs[k]; d += sg.len; if(d >= m) return sg.a } return l.start };
  const ptFwd = (l, m) => { let d = 0; for(const sg of l.segs){ d += sg.len; if(d >= m) return sg.b } return l.end };
  for(const l of legs){ l.startNext = ptFwd(l, 20); l.endPrev = ptBack(l, 20); if(l.endPrev === l.end) l.endPrev = l.start; if(l.startNext === l.start) l.startNext = l.end }
  // merge legs: same name and no real turn between them
  const brgOut = l => bearing(l.start[0], l.start[1], l.startNext[0], l.startNext[1]);
  const brgIn = l => bearing(l.endPrev[0], l.endPrev[1], l.end[0], l.end[1]);
  const out = [{maneuver:{type:'depart', location:legs[0].start}, name:legs[0].name, distance:0, duration:0, walk:legs[0].walk}];
  let cur = out[0];
  for(let i = 0; i < legs.length; i++){
    const l = legs[i];
    if(l.rb){ // round it and off: one instruction, given at the way in, with the way you end up going
      const nx = legs[i+1], turn = angDiff(brgIn(legs[i-1]), brgOut(nx)), a = Math.abs(turn), side = turn < 0 ? 'left' : 'right';
      cur = {maneuver:{type:'roundabout', exit:Math.max(1, l.exits), modifier:a > 165 ? 'uturn' : a >= 35 ? side : 'straight', location:l.start}, name:nx.name, distance:0, duration:0, walk:false};
      out.push(cur);
    } else if(i > 0 && !legs[i-1].rb){
      const turn = angDiff(brgIn(legs[i-1]), brgOut(l)), a = Math.abs(turn);
      const sameName = l.name && canon(l.name) === canon(legs[i-1].name);
      const walkChange = l.walk !== legs[i-1].walk;
      if((a >= 35 && !(sameName && a < 60)) || (!sameName && l.name && l.len > 120 && !/^the /.test(l.name)) || walkChange){
        const side = turn < 0 ? 'left' : 'right';
        const mod = a > 165 ? 'uturn' : a > 120 ? 'sharp ' + side : a >= 35 && a < 60 ? 'slight ' + side : a >= 35 ? side : 'straight';
        const type = a < 35 ? 'new name' : 'turn';
        cur = {maneuver:{type, modifier:mod, location:l.start}, name:l.name, distance:0, duration:0, walk:l.walk};
        out.push(cur);
      }
    }
    cur.distance += l.len; cur.duration += l.sec;
  }
  out.push({maneuver:{type:'arrive', location:legs[legs.length-1].end}, name:'', distance:0, duration:0});
  return out;
}

/* ---------- route choices ----------
   o: {shift, ms (your cruising speed m/s), brg (heading), alts (how many others), mainSave (seconds main roads must save), dark} */
R.routes = function(from, to, o = {}){
  if(!G) return null; if(to.side && !(to.side.sec > 0)) to = {...to, side:null};
  if(MOT) NOW = VH.london(o.now ?? Date.now());
  SIGNAL_S = o.sig ?? 10; WIN = o.win ?? 2; const ms = o.ms || (MOT ? P.pace : 5.6), mainSave = o.mainSave ?? 120;
  const S = starts(from, o.brg, o); let T = ends(to, o); if(!S.length || (!MOT && !T.length)) return null;
  if(MOT && !(T.length && searchE(S, T, {mode:'fast', ms, to}))){ T = nearEnds(S, to, o); if(!T.length) return null }
  const noT = new Map();
  const run = (mode, pen, own, mainSig) => { const p = searchE(S, T, {mode, ms, pen, noT:noT.size ? noT : null, to, dark:o.dark, shut:o.shut, dusk:o.dusk, allHours:o.allHours, offroad:o.offroad, own, mainSig, shun:o.shun}); return p ? build(p, from, to, ms) : null };
  if(to.side) for(let i = 0; i < 8; i++){ const r = run('fast'), f = r && flips(r); if(!f) break; noT.has(f[0]) || noT.set(f[0], new Set()); noT.get(f[0]).add(f[1]) } // left-hand side by riding round, never by turning back
  const fast = run('fast'), quiet = o.lean ? null : run('quiet'), calm = o.shift && !o.lean ? run('nomain') : null; // lean: just the one to ride, for the offer function
  if(!fast && !quiet) return null;
  if(fast) fast.kind = 'fast'; if(quiet) quiet.kind = 'quiet'; if(calm) calm.kind = 'quiet';
  let primary;
  if(o.shift){
    // fastest, but main roads only when they save you at least 2 minutes:
    // the route with the least main road that's within 2 min of the quickest one
    // with the door wanted on the left, a way that ends with it on the right counts its extra seconds here too (a quiet way ending on the right used to win)
    const quick = fast || quiet, cost = r => r.duration + (to.side && r.side === 'right' ? to.side.sec : 0);
    primary = [calm, quiet, fast].filter(Boolean).filter(r => cost(r) - cost(quick) < mainSave).sort((a, b) => a.mainPct - b.mainPct || cost(a) - cost(b))[0] || quick;
  } else primary = quiet || fast;
  // round the lights on A and B roads: each counts as mainSig seconds when choosing, never in the time shown
  const extra = []; if(o.shift && o.mainSig){ const quick = fast || quiet; let r = run('fast', null, false, o.mainSig); if(r && r.duration > quick.duration + AROUND_S) r = run('fast', null, false, (o.mainSig + SIGNAL_S) / 2); if(r){ r.kind = 'lights'; extra.push(r) }
    primary = R.pick([primary, ...extra], o, to.side && to.side.sec); const d = o.lean ? null : run('main'); if(d){ d.kind = 'main'; extra.push(d) } }
  primary.primary = true;
  // the straight-there way, when arriving on the left costs more than a moment: kept as a choice
  let direct = null; if(!o.lean && to.side && primary.side !== 'right'){ const t2 = {...to, side:null}, p = searchE(S, ends(t2, o), {mode:'fast', ms, to:t2, dark:o.dark, shut:o.shut, dusk:o.dusk, allHours:o.allHours, offroad:o.offroad}), r = p && build(p, from, to, ms); if(r && r.side === 'right' && r.duration < primary.duration - 30){ r.kind = 'direct'; direct = r } }
  const out = [primary];
  const same = (a, b) => overlapE(a, b) > 0.85 && overlapE(b, a) > 0.85;
  for(const r of [fast, ...extra, quiet, calm]) if(r && !out.includes(r) && !out.some(x => same(r, x))) out.push(r);
  // more choices: ride the same search again with the ways already found made dearer
  const want = 1 + (o.alts ?? 3) + (o.alts !== 0 && extra.length ? 1 : 0);
  const pen = new Map();
  for(let tries = 0; out.length < want && tries < 4; tries++){
    for(const r of out) for(const e of r.edges) pen.set(e, 1.5);
    const r = run(o.shift ? 'fast' : 'quiet', pen); if(!r) break;
    // time it properly (no penalties) — build() already uses real seconds
    if(out.some(x => same(r, x))) continue;
    if(r.duration > primary.duration * 1.6 + 120) break; // silly detours
    r.kind = 'alt'; out.push(r);
  }
  // your way: what you've ridden before (and not the streets you ride round), shown beside Artemis's own choices
  if(G.ridden.size || G.virtList.length){
    const y = run(o.shift ? 'fast' : 'quiet', null, true);
    if(y && y.duration < primary.duration * 1.5 + 120){
      const dup = out.find(x => same(y, x));
      if(dup) dup.yours = true; else { y.kind = 'yours'; y.yours = true; out.push(y) }
    }
  }
  if(direct && !out.includes(direct)) out.push(direct);
  return out;
};
/* the one to ride: fewest waits at main-road lights, as long as it's within 2 minutes of the quickest. A shortcut Artemis only thinks it saw is never picked for you */
const AROUND_S = 120;
R.pick = (rs, o, side = 0) => { const L = rs.some(r => !r.unproven) ? rs.filter(r => !r.unproven) : rs, cost = r => r.duration + (r.side === 'right' ? side : 0), quick = Math.min(...L.map(cost)), wait = Math.max(0, (o.mainSig || 0) - (o.sig ?? 10));
  return L.filter(r => cost(r) <= quick + AROUND_S).sort((a, b) => cost(a) + a.mainLights * wait - cost(b) - b.mainLights * wait)[0] };
/* sunrise and sunset in London on a given day, as times (good to a minute or two) */
R.sun = function(d = new Date()){ const lat = 51.55, lon = -0.11, n = Math.floor(d.getTime() / 864e5) - 10957 + 0.0008 - lon / 360, M = (357.5291 + 0.98560028 * n) % 360, C = 1.9148 * Math.sin(M * toRad) + 0.02 * Math.sin(2 * M * toRad) + 0.0003 * Math.sin(3 * M * toRad), l = (M + C + 282.9372) % 360;
  const noon = 10957.5 + n + 0.0053 * Math.sin(M * toRad) - 0.0069 * Math.sin(2 * l * toRad), dec = Math.asin(Math.sin(l * toRad) * Math.sin(23.4397 * toRad)), w = Math.acos((Math.sin(-0.833 * toRad) - Math.sin(lat * toRad) * Math.sin(dec)) / (Math.cos(lat * toRad) * Math.cos(dec))) / toRad / 360;
  return {rise:(noon - w) * 864e5, set:(noon + w) * 864e5} };
/* which side of you the door is on at the end of a route already made: 'left', 'right' or '' (can't tell). side = {lat, lon}: the building */
R.arriveSide = (r, side) => { const e = r && r.edges && r.edges[r.edges.length - 1]; return side && e >= 0 ? sideOn(e, side) : '' };
/* the quickest way that ends with the door on the left, never by turning back on yourself; null if there isn't one within `extra` seconds of the quickest */
R.leftWay = function(from, to, o, side, quickest, extra = 240){ const L = R.routes(from, {...to, side:{lat:side.lat, lon:side.lon, sec:extra + 60}}, {...o, alts:0}) || [];
  const r = L.filter(x => x.side === 'left' && x.duration <= quickest + extra && !flips(x)).sort((a, b) => a.duration - b.duration)[0]; if(!r) return null; r.kind = 'left'; r.primary = false; return r };
/* ---------- other ways that take about the same time ----------
   Makes one stretch of the route dearer and searches again, stretch by stretch, starting with the bit just ahead, so there's something to choose soon.
   One step per call, so the phone stays smooth: const f = R.finder(from, to, o, best); while(f.step()); f.found */
const STRETCH = [[0, 1000], [300, 2200], [0, 3500], [1800, 5000], [0, 1e9], [4000, 1e9]];
R.similar = sec => Math.max(45, Math.min(90, sec * 0.06)); // "about the same": within 6%, never more than a minute and a half
function apart(a, b){ // is a really a different way? the longest unbroken run of it on other roads, and how far off that gets
  const set = new Set(b.edges); let run = 0, far = 0, best = {len:0, far:0}, from = 0, at = 0, split = 0;
  const pts = b.geometry.coordinates, gap = e => { if(e < 0) return 0; const v = G.to[e], la = G.lat[v], lo = G.lon[v]; let m = 1e9; for(let i = 0; i < pts.length; i++){ const d = Math.hypot((pts[i][0] - lo) * 69200, (pts[i][1] - la) * 110540); if(d < m) m = d } return m };
  for(const e of a.edges){ const l = e >= 0 ? G.len[e] : G.virtList[-1 - e].len; if(set.has(e)){ run = 0; far = 0 } else { if(!run) from = at; run += l; far = Math.max(far, gap(e)); if(run > best.len){ best = {len:run, far}; split = from } } at += l }
  return {...best, split}; }
R.apart = apart;
R.finder = function(from, to, o, best){
  if(to.side && !(to.side.sec > 0)) to = {...to, side:null}; const S = starts(from, o.brg, o), T = ends(to, o), ms = o.ms || 5.6, lim = best.duration + R.similar(best.duration), found = []; let k = 0;
  const real = r => { const x = apart(r, best); if(x.len < 250 || x.far < 45) return false; r.split = x.split; return true };
  return {found, step(){ if(k >= STRETCH.length * 2 || found.length >= 4) return false; const [a, b] = STRETCH[k % STRETCH.length], dear = k < STRETCH.length ? 1.5 : 2.5; k++;
    SIGNAL_S = o.sig ?? 10; WIN = o.win ?? 2; let at = 0; const pen = new Map(); for(const e of best.edges){ const l = e >= 0 ? G.len[e] : G.virtList[-1 - e].len; if(at >= a && at < b) pen.set(e, dear); at += l } if(at < a) return true;
    for(const f of found) for(const e of f.edges) if(!pen.has(e) && !best.edges.includes(e)) pen.set(e, 1.4);
    const p = searchE(S, T, {mode:'fast', ms, pen, to, dark:o.dark, shut:o.shut, dusk:o.dusk, allHours:o.allHours, offroad:o.offroad}), r = p && build(p, from, to, ms); if(!r || r.duration > lim || !real(r) || (to.side && flips(r))) return true;
    { let fast = 0; for(const e of r.edges) if(e >= 0 && G.fastRd[e]) fast += G.len[e]; if(fast > 60) return true }
    if(new Set(r.edges).size < r.edges.length || found.some(f => { const x = apart(r, f); return x.len < 250 || x.far < 45 })) return true;
    r.kind = 'alt'; found.push(r); return true }};
};
function overlapE(a, b){ // share of a's length on edges b also uses
  const set = new Set(b.edges); let on = 0, tot = 0;
  for(const e of a.edges){ const l = e >= 0 ? G.len[e] : G.virtList[-1 - e].len; tot += l; if(set.has(e)) on += l }
  return tot ? on / tot : 1;
}
/* what a stretch of a route is, for the tests */
R.look = e => ({cls:G.cls[e], way:G.way[e], len:G.len[e], from:G.from[e], to:G.to[e], blocked:!!G.blk[G.to[e]], steps:!!(G.bits[e] & E_STEPS), walk:!!(G.bits[e] & E_WALK), unchecked:!!(G.bits[e] & E_X), night:!!(G.bits[e] & E_NIGHT), shut:!!(G.bits[e] & E_SHUT), fast:!!G.fastRd[e], ...(MOT ? {dest:!!(G.bits[e] & E_DEST), limit:G.limit[e], times:G.timed.get(e) || null} : {})});
R.stats = () => G ? {nodes:G.n, edges:G.m, shortcuts:G.virtList.length, ridden:G.ridden.size, segs:G.segN, blocked:G.blocks.length, timed:G.sp ? G.sp.size : 0, avoided:G.avoid.size, built:G.built} : null;

return R;
}
const R = make(null); R.make = make;
if(typeof module !== 'undefined' && module.exports) module.exports = R; else root.ArtemisRouter = R;
})(typeof window !== 'undefined' ? window : globalThis);
