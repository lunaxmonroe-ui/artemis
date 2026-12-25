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

/* how long until the next job usually comes, at this time of day. Uber's own log of being online: rows [{state, start_at, end_at}], and an 'open' stretch that ends in 'enroute' is one wait.
   By the hour only: tried on her log, the part of town didn't tell a short wait from a long one, so it never says somewhere else is quicker */
const MIN_GAPS = 15;
function gap(rows, now){
  const L = (rows || []).map(r => ({s:r.state, a:Date.parse(r.start_at), b:Date.parse(r.end_at)})).filter(r => r.b > r.a).sort((x, y) => x.a - y.a), h = new Date(now).getHours() + new Date(now).getMinutes() / 60, G = [];
  for(let i = 0; i < L.length - 1; i++){ if(L[i].s !== 'open' || L[i + 1].s !== 'enroute' || L[i + 1].a - L[i].b > 60000) continue; const d = new Date(L[i].a), x = Math.abs(d.getHours() + d.getMinutes() / 60 - h); if(Math.min(x, 24 - x) <= 2) G.push((L[i].b - L[i].a) / 60000) }
  if(G.length < MIN_GAPS) return null; G.sort((x, y) => x - y); return {min:Math.max(1, Math.round(G[G.length >> 1])), n:G.length};
}

/* which of a double's drop-offs first. Seconds: a, b = to each from here; ab, ba = between them. byA, byB = when each is due (ms), door = seconds at a door.
   A is the one Uber put first. Only turned round for a minute or more, and never when that makes A late */
const SWAP = 60;
function order({a, ab, b, ba, byA = 0, now = 0, door = 132}){
  if(![a, ab, b, ba].every(x => x >= 0)) return null; const save = a + ab - b - ba, lateA = byA && now + (b + door + ba) * 1000 > byA && now + a * 1000 <= byA;
  return {swap:save >= SWAP && !lateA, save, late:!!lateA};
}

/* a finished shift, from the offers she took (offer_log) and the jobs typed in by hand [{t, pay, min, pickup}].
   o = {start, end, mile} : mile = what a mile costs, null when it isn't known. An hour is an hour on shift, waiting included */
function summary(rows, hand, o){
  const N = v => v == null || v === '' ? 0 : +v || 0, T = v => Date.parse(v) || 0, L = (rows || []).filter(r => r.taken && r.source !== 'test' && N(r.pay) > 0 && T(r.taken_at || r.at) >= o.start - 60000 && T(r.taken_at || r.at) <= o.end).map(r => { const a = T(r.arrived_at), p = T(r.picked_up_at);
    return {t:T(r.taken_at || r.at), pay:N(r.pay) + N(r.tip), min:N(r.real_min), miles:N(r.miles), name:r.pickup || '', town:r.drop_town || '', wait:a && p > a ? (p - a) / 60000 : 0} });
  const used = new Set(); for(const j of hand || []){ const i = L.findIndex((r, i) => !used.has(i) && Math.abs(r.pay - j.pay) < 0.01 && Math.abs(r.t - j.t) < 90 * 60000); if(i >= 0) used.add(i); else L.push({t:j.t, pay:N(j.pay), min:N(j.min), miles:N(j.miles), name:j.pickup || '', town:'', wait:0, hand:true}) } // logged by hand as well: counted once
  const hours = (o.end - o.start) / 3600000, pay = L.reduce((s, j) => s + j.pay, 0), cost = o.mile ? L.reduce((s, j) => s + j.miles, 0) * o.mile : 0, timed = L.filter(j => j.min >= 3).map(j => ({...j, rate:j.pay / j.min * 60})).sort((x, y) => y.rate - x.rate);
  const A = {}; for(const j of timed) if(j.town){ const x = A[j.town] = A[j.town] || {name:j.town, n:0, pay:0, min:0}; x.n++; x.pay += j.pay; x.min += j.min } const areas = Object.values(A).filter(x => x.n >= 2).map(x => ({name:x.name, n:x.n, rate:x.pay / x.min * 60})).sort((x, y) => y.rate - x.rate);
  const slow = L.slice().sort((x, y) => y.wait - x.wait)[0];
  return {list:L.slice().sort((x, y) => x.t - y.t), jobs:L.length, hours, pay, cost, costKnown:o.mile != null, perHour:hours > 0.02 ? (pay - cost) / hours : 0, timed:timed.length, best:timed.length >= 2 ? timed[0] : null, worst:timed.length >= 2 ? timed[timed.length - 1] : null, areas:areas.length >= 2 ? [areas[0], areas[areas.length - 1]] : [], slow:slow && slow.wait >= 8 ? slow : null};
}

const api = {kitchen, pro, spots, better, gap, order, summary, SLOW, PER_ORDER, TIERS};
if(typeof module === 'object' && module.exports) module.exports = api; else root.ArtemisShift = api;
})(this);
