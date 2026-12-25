/* Shift helpers: slow kitchens, where to wait for the next job, and the Uber Pro points counter.
   Used by index.html; also loads in Node for testing. */
(function(root){
'use strict';
const SLOW = 600; // a 10-minute wait counts as slow
const PER_ORDER = 10; // points Uber gives for one order (a double is two orders)
const TIERS = [['Gold', 400], ['Platinum', 800], ['Diamond', 1200]];
const DETOUR = 750; // metres: 2 minutes' ride
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540); // metres, near London

// waits in seconds, oldest first: the usual (median) of the last 10
function kitchen(waits){
  const W = (waits || []).filter(x => x > 0 && x < 3 * 3600).slice(-10); if(!W.length) return null;
  const s = W.slice().sort((a, b) => a - b), mid = s.length >> 1, med = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return {n:W.length, med, max:s[s.length - 1], slow:med >= SLOW};
}

// points so far this month -> the next tier, and orders a day to reach it by the end of the month
function pro(points, now){
  const d = new Date(now), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), daysLeft = last - d.getDate() + 1;
  const p = Math.max(0, Math.floor(+points || 0)); let tier = 'Green', next = null;
  for(const [name, at] of TIERS){ if(p >= at) tier = name; else { next = {name, at}; break } }
  if(!next) return {points:p, tier, next:null, need:0, orders:0, perDay:0, daysLeft};
  const need = next.at - p, orders = Math.ceil(need / PER_ORDER);
  return {points:p, tier, next:next.name, at:next.at, need, orders, perDay:Math.ceil(orders / daysLeft), daysLeft};
}

// past pickups [{lat, lon, t, name}] -> the busiest spots for this time of day
// pins [{lat, lon, name}] = her own waiting spots; o = {me, home, homeward}
function spots(pickups, pins, now, o = {}){
  const d = new Date(now), mins = d.getHours() * 60 + d.getMinutes(), wkend = d.getDay() === 0 || d.getDay() === 6, groups = [];
  for(const p of pickups || []){
    if(!(p.lat && p.lon)) continue;
    let g = groups.find(x => M(x, p) < 250);
    if(!g){ g = {lat:p.lat, lon:p.lon, n:0, score:0, names:{}}; groups.push(g) }
    g.n++; g.lat += (p.lat - g.lat) / g.n; g.lon += (p.lon - g.lon) / g.n; if(p.name) g.names[p.name] = (g.names[p.name] || 0) + 1;
    let w = 0.15; // any time
    if(p.t){ const q = new Date(p.t), gap = Math.abs(q.getHours() * 60 + q.getMinutes() - mins), near = Math.min(gap, 1440 - gap), we = q.getDay() === 0 || q.getDay() === 6;
      if(near <= 90) w = we === wkend ? 1 : 0.6 }
    g.score += w;
  }
  const learned = groups.filter(g => g.n >= 2).map(g => { const top = Object.entries(g.names).sort((a, b) => b[1] - a[1])[0];
    return {lat:g.lat, lon:g.lon, name:top ? 'Near ' + top[0] : 'Busy pickup strip', pickups:g.n, score:g.score, kind:'learned'} });
  const mine = (pins || []).map(p => ({lat:p.lat, lon:p.lon, name:p.name || 'My waiting spot', pickups:0, score:0, kind:'pin'}));
  const all = [...learned, ...mine];
  for(const s of all){ s.away = o.me ? M(o.me, s) : null; s.home = o.home ? M(o.home, s) : null }
  let L = all;
  if(o.homeward && o.home && o.me){ const now0 = M(o.me, o.home); L = all.filter(s => s.home < now0 - 150 && s.away + s.home - now0 < DETOUR) } // only spots on the way home: closer to it, and hardly a detour
  L.sort((a, b) => (b.score - a.score) || (a.away ?? 0) - (b.away ?? 0));
  const best = L.filter(s => s.kind === 'learned').slice(0, 3), pinned = L.filter(s => s.kind === 'pin').sort((a, b) => o.homeward ? a.home - b.home : (a.away ?? 0) - (b.away ?? 0));
  return {busiest:best, mine:pinned};
}

/* where to wait, from what jobs really paid an hour, the wait before them included (offer_log). Tips are left out, as they're luck, and so are jobs whose pay isn't certain.
   rows [{at, pay, real_min, wait_min, from_town, delivered_at, taken, sure, source}], towns [[name, lat, lon]], me {lat, lon}, o.inZone(town) */
const REACH = 2000, NEAR = 700, DOUBT = 4, MIN_JOBS = 8, GAIN = 0.6; // metres they'd ride to wait; how far a job's pay counts; hours of the usual rate mixed in, so a few good jobs can't win; jobs taken from that very spot; £ an hour worth moving for
function better(rows, towns, me, o = {}){
  const at = {}; for(const t of towns || []) at[t[0]] = {lat:t[1], lon:t[2]};
  const L = (rows || []).filter(r => r.taken && r.sure !== false && r.source !== 'test' && r.pay > 0 && r.real_min > 0).map(r => ({...r, t:Date.parse(r.at), end:Date.parse(r.delivered_at) || 0})).sort((a, b) => a.t - b.t), J = [];
  L.forEach((r, i) => { const p = at[r.from_town]; let w = r.wait_min; if(w == null){ const g = i && L[i - 1].end ? (r.t - L[i - 1].end) / 60000 : -1; w = g >= 0 && g <= 45 ? g : 5 } if(p) J.push({p, pay:+r.pay, h:(+r.real_min + +w) / 60}) });
  const H = J.reduce((s, j) => s + j.h, 0); if(!me || J.length < 40) return null; const mid = J.map(j => j.pay / j.h).sort((a, b) => a - b)[J.length >> 1]; for(const j of J) j.pay = Math.min(j.pay, mid * 1.8 * j.h); /* one lucky job counts as a good one, no more */ const usual = J.reduce((s, j) => s + j.pay, 0) / H;
  const score = c => { let pay = usual * DOUBT, h = DOUBT, n = 0; for(const j of J){ const w = Math.exp(-((M(c, j.p) / NEAR) ** 2) / 2); pay += w * j.pay; h += w * j.h; if(M(c, j.p) <= NEAR) n++ } return {rate:pay / h, n} };
  const here = {...me, ...score(me)}, all = Object.entries(at).filter(([n]) => !o.inZone || o.inZone(at[n])).map(([name, p]) => ({name, ...p, ...score(p), away:M(me, p)})).filter(c => c.away <= (o.reach || REACH) && c.n >= MIN_JOBS).sort((a, b) => b.rate - a.rate), top = all[0]; if(!top) return null;
  const go = top.away > 400 && top.rate - here.rate >= GAIN; return {go, name:top.name, lat:top.lat, lon:top.lon, away:top.away, rate:top.rate, here:here.rate, n:top.n, usual};
}

const api = {kitchen, pro, spots, better, SLOW, PER_ORDER, TIERS};
if(typeof module === 'object' && module.exports) module.exports = api; else root.ArtemisShift = api;
})(this);
