/* Where you are on the route, when you've left it, and how long is left. Used by the live navigation in index.html; also loads in Node for testing.
   Nothing here picks a route: that's router.js, with the bicycle and moped rules. */
(function(root){
'use strict';
const X = {}, K = 110540, kx = lat => Math.cos(lat * Math.PI / 180) * 111320, diff = (a, b) => Math.abs(((b - a + 540) % 360) - 180);
const line = r => { if(r._gl) return r._gl; const c = r.geometry.coordinates, n = c.length, cum = new Float64Array(n), brg = new Float32Array(n);
  for(let i = 1; i < n; i++){ const x = (c[i][0] - c[i-1][0]) * kx(c[i][1]), y = (c[i][1] - c[i-1][1]) * K; cum[i] = cum[i-1] + Math.hypot(x, y); brg[i-1] = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 }
  Object.defineProperty(r, '_gl', {value:{c, cum, brg}, enumerable:false, configurable:true}); return r._gl };

/* the spot on the route you're at: {at: metres along it, off: metres to the side, turned: how far your direction is from the route's (null if not known), total}.
   Near where you just were, and going your way, beats a bit of the route that's a few metres closer: another arm of a junction, or the way back past the same place */
X.where = function(r, me, last = null){
  const {c, cum, brg} = line(r), k = kx(me.lat), go = me.course != null && me.speed > 2, n = c.length; let best = Infinity, at = 0, off = Infinity, b = null;
  for(let i = 0; i < n - 1; i++){
    const ax = (c[i][0] - me.lon) * k, ay = (c[i][1] - me.lat) * K, dx = (c[i+1][0] - c[i][0]) * k, dy = (c[i+1][1] - c[i][1]) * K, L = dx*dx + dy*dy; if(!L && n > 2) continue;
    const t = L ? Math.max(0, Math.min(1, -(ax*dx + ay*dy) / L)) : 0, d = Math.hypot(ax + t*dx, ay + t*dy); if(d >= best) continue;
    const a = cum[i] + t * (cum[i+1] - cum[i]), h = go ? diff(me.course, brg[i]) : 0, s = d + (last != null && (a < last - 40 || a > last + 400) ? 35 : 0) + (h > 120 ? 12 : h > 60 ? 5 : 0);
    if(s < best){ best = s; at = a; off = d; b = i }
  }
  if(b != null) while(b < n - 2 && cum[b+1] < at + 12) b++; // which way the route goes from here: past a corner you rode straight over, that's the road you should have taken
  return {at, off, turned:go && b != null ? diff(me.course, brg[b]) : null, total:cum[n-1] || 0};
};

/* seconds left from `at` metres along. Each street has its own time (hills, lights, your own speed on it), so half the distance is not half the time */
X.left = function(r, at){
  const T = r.clock, tot = line(r).cum[r.geometry.coordinates.length - 1] || 1; if(!T || T.length < 2) return r.duration * Math.max(0, tot - at) / tot;
  const x = Math.max(0, at) * T[T.length-1][0] / tot; let lo = 0, hi = T.length - 1; while(hi - lo > 1){ const m = (lo + hi) >> 1; if(T[m][0] <= x) lo = m; else hi = m }
  const [a, s] = T[lo], [b, z] = T[hi]; return Math.max(0, r.duration - (s + (b > a ? Math.min(1, (x - a) / (b - a)) : 1) * (z - s)));
};

/* ---------- have you left the route? ---------- */
X.start = () => ({n:0, side:0, back:0, lastOff:0, best:0, at:-1e9, skips:[], streak:0, last:-1e9});
const COOL = 6000, KEEP = 300000; // a fresh route gets a few seconds before it's judged; a way you turned down is remembered for 5 minutes
/* true when it's time for a new route. Three ways to tell: clearly to the side of it and getting further; a shorter way off it, but heading somewhere else; or riding back along it */
X.check = function(g, w, me, now){
  const acc = me.acc || 10, lim = Math.max(30, acc * 1.5 + 15), near = Math.max(15, acc * 0.8 + 6), going = me.speed > 2; if(acc >= 35) return false;
  g.skips = g.skips.filter(s => now - s.t < KEEP);
  const away = w.off > g.lastOff + 1; g.n = w.off > lim ? g.n + (away || w.off > lim * 2 ? 1 : 0) : 0;
  g.side = going && w.off > near && w.turned != null && w.turned > 50 && away ? g.side + 1 : w.off > near ? g.side : 0;
  if(going && w.turned != null && w.turned > 130 && w.off < lim){ if(!g.back) g.best = w.at; g.back++ } else g.back = 0;
  if(w.at > 60 && w.off < near) g.streak = 0; // following the new route: the next miss gets a quick new one again
  g.lastOff = w.off; if(now - g.at < COOL * (1 << Math.min(3, g.streak || 0))) return false; // new routes one after another that she isn't taking (a one-way she rides anyway, a path the map hasn't got): wait 12, 24, then 48 s before the next, not 6
  return g.n >= 2 || w.off > 70 || g.side >= (acc > 16 ? 4 : 3) || (g.back >= 5 && g.best - w.at > 30);
};
/* what the new route should know: the streets you've just turned down, and that you're moving. The same turn isn't offered again and again */
X.leaving = function(g, r, at, now, me){
  const C = r.edges && r.marks, L = []; if(C) for(let i = 0; i < r.edges.length; i++){ if(C[i] < at + 5) continue; if(C[i] > at + 150) break; if(r.edges[i] >= 0) L.push(r.edges[i]) }
  if(me.speed > 1.5) g.skips.push({t:now, L}); g.streak = now - (g.last ?? -1e9) < 45000 ? (g.streak || 0) + 1 : 0; g.last = now; g.at = now; g.n = g.side = g.back = 0;
  const shun = new Map(); for(const s of g.skips) for(const e of s.L) shun.set(e, Math.min(150, (shun.get(e) || 0) + 45));
  return {shun, back:me.speed > 1.5 ? Math.min(150, 45 + 35 * g.skips.length) : 30};
};
X.fresh = (g, now) => { g.at = now; g.n = g.side = g.back = 0; g.lastOff = 0 };

/* your rides against the times worked out for them: the middle one of the last 15, so one long wait doesn't count. Needs 5 to say anything */
X.pace = function(trips){ const L = (trips || []).filter(t => t.plan > 120 && t.actual > 60 && t.dist > 500).slice(-15).map(t => t.actual / t.plan).sort((a, b) => a - b); if(L.length < 5) return 1;
  const m = L.length >> 1, v = L.length % 2 ? L[m] : (L[m-1] + L[m]) / 2; return Math.max(0.9, Math.min(1.25, v)) };
if(typeof module !== 'undefined' && module.exports) module.exports = X; else root.ArtemisGuide = X;
})(typeof window !== 'undefined' ? window : globalThis);
