// Checks the test version's routes and address reading against the real map: node tools/test-next.mjs (exit code 0 = all good)
import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs';
const need = createRequire(import.meta.url), R = need('../next/router.js'), A = need('../next/address.js'), J = f => JSON.parse(readFileSync(new URL('../pack/' + f, import.meta.url)));
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
const g = J('graph.json'), ad = J('addr.json'); R.load(g); const st = A.load(ad, R.names(), R.lines); ok(st.streets > 5000 && st.postcodes > 8000, `address book: ${st.streets} streets, ${st.postcodes} postcodes, ${st.blocks} blocks`);
const M = (p, q) => Math.hypot((p.lon - q.lon) * 69200, (p.lat - q.lat) * 110540); let seed = 9; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
// routes finish on the address's own street
const onMap = new Set(R.names().map(A.key)), rows = []; for(const [s, L] of Object.entries(ad.streets)) if(onMap.has(A.key(s))) for(const x of L) rows.push({street:s, num:x[0], lat:x[1], lon:x[2]});
let right = 0, n = 800; for(let i = 0; i < n; i++){ const r = rows[Math.floor(rnd() * rows.length)], q = R.routes({lat:51.5556, lon:-0.117}, r, {ms:5.4, shift:true, mainSave:15, alts:0}); if(q && A.key(q[0].endName) === A.key(r.street)) right++ }
ok(right / n > 0.99, `routes end on the right street: ${(100 * right / n).toFixed(1)}% of ${n}`);
// on a job: never more than 15 s slower than the quickest way
let slow = 0; for(let i = 0; i < 60; i++){ const a = {lat:51.54 + rnd() * .04, lon:-.13 + rnd() * .06}, b = {lat:51.54 + rnd() * .04, lon:-.13 + rnd() * .06}, q = R.routes(a, b, {ms:5.4, shift:true, mainSave:15, alts:3}); if(q && q[0].duration > Math.min(...q.map(x => x.duration)) + 15.5) slow++ } ok(!slow, 'on a job the pick is always within 15 s of the quickest');
// Clissold Park: through it by day, round it when it's locked
const west = {lat:51.5612, lon:-0.0925}, east = {lat:51.5617, lon:-0.0838}, day = R.routes(west, east, {ms:5.4, shift:true, mainSave:15, alts:0})[0], night = R.routes(west, east, {ms:5.4, shift:true, mainSave:15, alts:0, shut:true})[0];
ok(!night.shutPark, `locked parks avoided at night (${Math.round(day.distance)} m by day${day.shutPark ? ' through the park' : ''}, ${Math.round(night.distance)} m at 5am)`);
let through = 0; for(let i = 0; i < 150; i++){ const a = rows[Math.floor(rnd() * rows.length)], b = rows[Math.floor(rnd() * rows.length)], q = R.routes(a, b, {ms:5.4, shift:true, mainSave:15, alts:0, shut:true}); if(q && q[0].shutPark) through++ } ok(through <= 2, `150 night routes: ${through} touch a locked park`);
// reading messy text
const T = [['Apt 14, 99 Pembroke Rd, London, N10\n2JE, GB', {num:'99', flat:'14', pc:'N10 2JE'}], ['1 Lockhurst Street, ES OAP', {num:'1', pc:'E5 0AP'}], ['42 Manse Rd, London N16 7QD', {num:'42', street:'Manse Road', pc:'N16 7QD'}], ["19 Vicar's Close, Apartment 59, London, EMEA, E97HT", {num:'19', flat:'59', pc:'E9 7HT'}], ['31 Ashendon Road E5 ODP', {num:'31', street:'Ashenden Road', pc:'E5 0DP'}], ['20:41\n5G 81%\n£5.21 4.2 mi\nJosh\nFlat 3 24 Beacon Hill, London N7 9LY\nLeave at door - Note: buzzer 3, 2nd floor', {num:'24', flat:'3', street:'Beacon Hill', pc:'N7 9LY'}]];
for(const [t, w] of T){ const a = A.parse(t) || {}; ok(Object.entries(w).every(([k, v]) => k === 'street' ? A.key(a[k]) === A.key(v) : a[k] === v), JSON.stringify(t.slice(0, 50)) + ' -> ' + A.text(a)) }
const two = A.parseAll("McDonald's\n2 King's Cross Bridge, London N1 9NW\nM. Osei\n1 Lockhurst Street, E5 0AP").filter(a => a.pc).sort((a, b) => a.line - b.line); ok(two.length === 2 && two[0].pc === 'N1 9NW' && two[1].pc === 'E5 0AP', 'pickup and drop-off both read from one screen');
const a31 = A.locate(A.parse('31 Ashenden Road E5 0DP')); ok(a31 && M(a31, {lat:51.55145, lon:-.03868}) < 15, `31 Ashenden Road: ${Math.round(M(a31, {lat:51.55145, lon:-.03868}))} m from where it was really delivered`);
// Look around: stands on the place's own road, and never on top of the pin with nothing to face
const roadGap = (s, name) => { let d = 1e9; for(const l of R.lines(name)){ const ax = (l[0][0] - s.lon) * 69200, ay = (l[0][1] - s.lat) * 110540, dx = (l[1][0] - l[0][0]) * 69200, dy = (l[1][1] - l[0][1]) * 110540, q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0; d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy)) } return d };
const shops = J('names.json').filter(x => x[5] && onMap.has(A.key(x[5]))).filter((x, i) => i % 5 === 0).map(x => ({lat:x[2], lon:x[3], street:x[5]}));
const share = f => { let y = 0, n = 0; for(const x of shops){ const s = R.spot({lat:x.lat, lon:x.lon, street:f(x)}); if(!s) continue; n++; if(roadGap(s, x.street) < 8) y++ } return 100 * y / n };
const told = share(x => x.street), guessed = share(x => A.streetNear(x)); ok(told > 90, `look around, street known: right road ${told.toFixed(1)}% of ${shops.length}`); ok(guessed > 78, `look around, street not given: right road ${guessed.toFixed(1)}%`);
// Hills: slower up than down, flat unchanged, and the numbers are sane
{ const H = J('height.json'); const a = {lat:51.5655, lon:-0.1349}, b = {lat:51.5712, lon:-0.1438}, o = {ms:6, shift:true, mainSave:0, alts:0}; // Archway up to Highgate
  const flat = R.routes(a, b, o)[0].duration; R.heights(H); const up = R.routes(a, b, o)[0].duration, down = R.routes(b, a, o)[0].duration;
  ok(up > flat * 1.15 && up < flat * 3, `Highgate Hill: up ${Math.round(up)} s, without hills ${Math.round(flat)} s`); ok(down < up * 0.85, `and quicker down: ${Math.round(down)} s`); R.heights(null) }
// Look around: which side of the street a house is on, with that house itself hidden from the data
{ const all = Object.entries(J('addr.json').streets).flatMap(([s, L]) => L.filter(x => /^\d+[a-z]?$/i.test(x[0])).map(x => [s, x])); let right = 0, wrong = 0, n = 0;
  for(let i = 0; i < all.length; i += 31){ const [s, x] = all[i], t = {lat:x[1], lon:x[2]}, q = R.spot({...t, street:s}); if(!q || q.d < 5 || q.d > 30) continue; n++;
    const b = q.brg * Math.PI / 180, side = (t.lon - q.lon) * 69200 * Math.cos(b) - (t.lat - q.lat) * 110540 * Math.sin(b) > 0 ? 1 : -1, rows = A._rows(s), keep = rows.slice(); rows.splice(0, rows.length, ...keep.filter(r => r.num !== x[0]));
    const g = A.sideOf(s, x[0], q); rows.splice(0, rows.length, ...keep); if(g) g === side ? right++ : wrong++ }
  ok(100 * right / (right + wrong) > 94 && (right + wrong) / n > 0.7, `which side of the street: ${(100 * right / (right + wrong)).toFixed(1)}% right, knows ${(100 * (right + wrong) / n).toFixed(0)}% of ${n}`) }
// Other ways: most trips have one that takes about the same time, never slower than that, and nobody is sent down the North Circular
{ const z = J('names.json').filter(x => x[2] > 51.53 && x[2] < 51.612 && x[3] > -0.15 && x[3] < -0.07); let s = 7, n = 0, some = 0, slow = 0, ring = 0; const rn = () => (s = s * 16807 % 2147483647) / 2147483647, o = {ms:6.4, shift:true, mainSave:0, alts:0};
  for(let i = 0; i < 60; i++){ const a = z[rn() * z.length | 0], b = z[rn() * z.length | 0], A1 = {lat:a[2], lon:a[3]}, B1 = {lat:b[2], lon:b[3]}, X = R.routes(A1, B1, o); if(!X || X[0].distance < 1200) continue;
    const best = X.slice().sort((p, q) => p.duration - q.duration)[0], f = R.finder(A1, B1, o, best); while(f.step()); n++; if(f.found.length) some++; slow += f.found.filter(r => r.duration > best.duration + 91).length;
    for(const r of [best, ...f.found]) if(r.legs[0].steps.filter(x => /^(Pinkham Way|North Circular Road|A406)$/.test(x.name)).reduce((m, x) => m + x.distance, 0) > 250) ring++ }
  ok(some / n > 0.8, `another way about as quick on ${some} of ${n} trips`); ok(!slow, 'none of them more than a minute and a half slower'); ok(!ring, 'none along the North Circular') }
// No house numbers on the map: the postcode still tells which side of the street to look at
{ let s = 5, n = 0, k = 0; const rn = () => (s = s * 16807 % 2147483647) / 2147483647, L = []; for(const [st, X] of Object.entries(ad.streets)) if(onMap.has(A.key(st))) for(const x of X) if(x[3] >= 0 && /^\d+[a-z]?$/i.test(x[0])) L.push({street:st, lat:x[1], lon:x[2], pc:ad.pcs[x[3]]});
  for(let i = 0; i < 2500; i++){ const r = L[rn() * L.length | 0], q = R.spot(r); if(!q) continue; const b = q.brg * Math.PI / 180, t = (r.lon - q.lon) * 69200 * Math.cos(b) - (r.lat - q.lat) * 110540 * Math.sin(b), g = Math.abs(t) > 4 && A.sidePc(r.street, r.pc, q, R.spot); if(g){ n++; if((g > 0) === (t > 0)) k++ } }
  ok(n > 1500 && k / n > 0.88, `right side of the street from the postcode alone: ${(100 * k / n).toFixed(1)}% of ${n}`) }
// Pull in on the left: the door ends up on your side of the road, for 3 minutes at most, without turning back on yourself
{ let s = 11, n = 0, left = 0, over = 0, turn = 0; const rn = () => (s = s * 16807 % 2147483647) / 2147483647, o = {shift:true, mainSave:0, alts:0, ms:6.4}, L = []; for(const [st, X] of Object.entries(ad.streets)) if(onMap.has(A.key(st))) for(const x of X) if(/^\d+[a-z]?$/i.test(x[0]) && x[1] > 51.53 && x[1] < 51.615 && x[2] > -0.16 && x[2] < -0.06) L.push({street:st, lat:x[1], lon:x[2]});
  for(let i = 0; i < 200 && n < 80; i++){ const f = L[rn() * L.length | 0], t = L[rn() * L.length | 0], q = R.spot(t); if(!q || q.d < 4 || q.d > 40) continue; const a = R.routes(f, t, o), b = R.routes(f, {...t, side:{lat:t.lat, lon:t.lon, sec:180}}, o); if(!a || !b || a[0].distance < 700) continue; n++;
    if(b[0].side === 'left') left++; if(b[0].duration - a[0].duration > 190) over++; const u = r => r.legs[0].steps.slice(-4).some(x => /uturn/.test(x.maneuver.modifier || '')); if(u(b[0]) && !u(a[0])) turn++ }
  ok(left / n > 0.9, `door on the left on ${left} of ${n} trips`); ok(!over, 'never more than 3 minutes longer'); ok(turn / n < 0.02, `turning back on yourself to get there: ${turn}`) }
// The arrow: real direction when moving, steady when stopped, plain compass on foot
{ const Aim = need('../next/aim.js'), gap = (a, b) => Math.abs(Aim.diff(a, b)), ride = (a, course, comp, road = null, t0 = 0, n = 10) => { for(let i = 0; i < n; i++){ a.compass(comp, 10, t0 + i * 1000); a.fix({speed:6, course, road, t:t0 + i * 1000}) } return t0 + (n - 1) * 1000 };
  let a = Aim.make(), t = ride(a, 90, 140); ok(gap(a.heading(t), 90) < 1, 'arrow: riding, goes by GPS and not a compass 50 degrees out');
  for(let i = 1; i <= 30; i++){ a.compass(140, 10, t + i * 1000); a.fix({speed:0, course:null, t:t + i * 1000}) } ok(gap(a.heading(t + 30000), 90) < 3, 'arrow: stays put for 30 s at the lights');
  a.compass(230, 10, t + 31000); ok(gap(a.heading(t + 31000), 180) < 3, 'arrow: still turns when you turn the bike'); ok(gap(a.heading(t + 31000, true), 230) < 1, 'arrow: on foot, the plain compass');
  a = Aim.make(); t = ride(a, 5, 355); a.compass(355, 10, t + 6000); ok(gap(a.heading(t + 6000), 5) < 3, 'arrow: fine either side of north');
  a = Aim.make(); t = ride(a, 100, 100, 92); ok(gap(a.heading(t), 92) < 1, 'arrow: lined up with the road'); a = Aim.make(); t = ride(a, 270, 270, 90); ok(gap(a.heading(t), 270) < 1, 'arrow: riding back along the route, points the way you are going');
  a = Aim.make(); ok(!a.compass(50, -1, 0) && a.heading(0) == null, 'arrow: a compass that is not working is ignored') }
// Building names: your own typing is never swapped for a similar name, and unknown ones are kept
{ const typed = A.parse('Camla House, 12 Hornsey Road, London N7', true); ok(typed && !typed.block && typed.name === 'Camla House' && typed.num === '12' && A.key(typed.street) === A.key('Hornsey Road'), `typed building name kept: ${typed && A.text(typed)}`);
  ok(!(A.parse('Camla House', true) || {}).block, 'a typed name alone is not swapped for another building'); const far = A.parse('Cameron House, 12 Hornsey Road, London N7'); ok(far && far.block !== 'Cameron House' && far.num === '12', `same-named block across town not used: ${far && A.text(far)}`);
  const real = A.parse('Cambridge House', true); ok(!real || real.block === 'Cambridge House', 'real names still match exactly') }
// Shift extras: slow kitchens, waiting spots, Uber Pro counter
{ const X = need('../next/shift.js');
  ok(!X.kitchen([]) && X.kitchen([300, 420, 360]).slow === false, 'kitchen: 6 min usual is not slow');
  const k = X.kitchen([200, 700, 660, 900, 30000]); ok(k.slow && k.med === 680, `kitchen: 10+ min usual is slow (${k.med} s), a forgotten 8-hour timer ignored`);
  ok(X.kitchen([900, 900, 900, 900, 900, 900, 900, 900, 900, 900, 120, 120, 120, 120, 120, 120]).slow === false, 'kitchen: goes by the last 10 waits');
  const p = X.pro(443, new Date(2026, 11, 21, 13).getTime()); ok(p.tier === 'Gold' && p.next === 'Platinum' && p.need === 357 && p.orders === 36 && p.daysLeft === 11 && p.perDay === 4, `pro: 443 on 21 Dec -> ${p.orders} orders, ${p.perDay} a day to Platinum`);
  ok(X.pro(1250, Date.now()).next === null && X.pro(0, new Date(2027, 0, 31).getTime()).daysLeft === 1 && X.pro(399, Date.now()).tier === 'Green', 'pro: Diamond, last day of month, under Gold');
  const at = h => new Date(2026, 11, 16, h, 0).getTime(), strip = {lat:51.5557, lon:-0.1189}, far = {lat:51.5655, lon:-0.1349};
  const P = [...[18, 18, 19, 19, 18].map(h => ({...strip, t:at(h), name:'Waitrose Holloway Rd'})), ...[7, 8, 7].map(h => ({...far, t:at(h), name:"McDonald's Archway"}))];
  const ev = X.spots(P, [], new Date(2026, 11, 16, 18, 30).getTime(), {me:far}); ok(ev.busiest[0] && /Waitrose/.test(ev.busiest[0].name), 'spots: evening picks the strip your evening pickups came from');
  const mo = X.spots(P, [], new Date(2026, 11, 16, 7, 30).getTime(), {me:strip}); ok(mo.busiest[0] && /Archway/.test(mo.busiest[0].name), 'spots: morning picks the morning strip');
  const home = {lat:51.5536, lon:-0.1172}, hw = X.spots(P, [{...far, name:'Archway bench'}], at(19), {me:{lat:51.5705, lon:-0.1410}, home, homeward:true});
  ok(hw.busiest.every(s => s.home < 2000) && hw.mine.length === 1, 'spots: on the way home only offers spots nearer home');
  ok(X.spots([], [], Date.now(), {}).busiest.length === 0, 'spots: no pickups yet, no crash') }
// Houses nobody mapped: slide along the street from the numbers we do know, and learn the doors she's really delivered to
{ const L = []; for(const [s, X] of Object.entries(ad.streets)) if(onMap.has(A.key(s)) && X.length >= 8) for(const x of X) if(x[3] >= 0 && ad.pcc[ad.pcs[x[3]]] && /^\d+[a-z]?$/i.test(x[0])) L.push({street:s, num:x[0], lat:x[1], lon:x[2], pc:ad.pcs[x[3]]});
  const mid = keep => { let s = 21; const rn = () => (s = s * 16807 % 2147483647) / 2147483647, d = []; for(let i = 0; i < 1500; i++){ const t = L[rn() * L.length | 0], rows = A._rows(t.street), old = rows.slice(), o = old.filter(x => parseInt(x.num) !== parseInt(t.num) && M(x, t) < 500), k = []; for(let j = 0; j < keep && o.length; j++) k.push(o.splice(rn() * o.length | 0, 1)[0]);
      rows.splice(0, rows.length, ...k); const g = A.locate({num:t.num, street:t.street, pc:t.pc}); rows.splice(0, rows.length, ...old); if(g && g.how === 'street') d.push(M(g, t)) } return d.sort((x, y) => x - y)[d.length >> 1] };
  const none = mid(0), few = mid(5); ok(none < 31, `house not mapped, no numbers on the street: usually ${none.toFixed(0)} m out`); ok(few < 23, `house not mapped, 5 numbers known on the street: usually ${few.toFixed(0)} m out`);
  const door = {lat:51.55266, lon:-0.12285}, go = (num, street, pc = '') => A.locate({num, street, pc}, {lat:51.5527, lon:-.1228}), n = A.learn([{adr:'31C Beacon Hill', ...door}, {adr:'31c Beacon Hill', lat:51.55267, lon:-0.1229}, {adr:'31C Beacon Hill', lat:51.5555, lon:-0.1190}, {adr:'2 Station Road', lat:51.61195, lon:-0.13721}, {adr:'3 Hillmarton Road', lat:51.55268, lon:-0.12284}, {adr:'9 Beacon Hill', lat:51.5700, lon:-0.1000}, {adr:'Builder Depot', lat:51.61168, lon:-0.14001}]);
  const b = go('31C', 'Beacon Hill'), b2 = go('31C', 'Beacon Hill', 'N7 9LY'); ok(b && b.mine && M(b, door) < 8 && b2 && M(b2, door) < 8, `31C Beacon Hill: goes to the door she delivered to, with or without the postcode (one stray reading outvoted)`);
  ok(n === 2, `learned ${n} doors: not one already mapped, not one off its street, not a shop name`); ok(!go('3', 'Hillmarton Road').mine, 'a mapped house keeps its mapped spot');
  ok(go('2', 'Station Road').ambiguous && M(go('2', 'Station Road', 'N11 1QJ'), {lat:51.61195, lon:-0.13721}) < 5, '2 Station Road: learned for N11, still asks which one without a postcode');
  A.learn([]); ok(!go('31C', 'Beacon Hill'), 'an undone drop is forgotten again') }
// A blank map or a script error is never silent: errors go in the ride report and lost map graphics reload the app
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8');
  ok(/addEventListener\('webglcontextlost'/.test(h) && /location\.reload\(\)/.test(h), 'blank map: lost graphics reload Artemis');
  ok(/addEventListener\('error'/.test(h) && /addEventListener\('unhandledrejection'/.test(h), 'script errors are caught and logged') }
// Google exact house: used for the pin only when it's switched on, only for a rooftop match on the same number and postcode
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8');
  ok(/gOn \? geoGet\(a, 'google'\) \|\| await within\(gHouse\(a\)/.test(h) && /q\.mine \|\| \(!gOn &&/.test(h) && /CO\.google\(res, a, streetOk\)/.test(h), 'pin: Google house for every numbered address when switched on (your own doors still win), rooftop and same number only');
  ok(/\(c && dist\(g, c\) > 400\)\) return null/.test(h), 'pin: a same-named street elsewhere is ignored') }
// What's new: only marked as read when she closes it, tried again after no signal or a reload
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), f = h.slice(h.indexOf('async function whatsNew'), h.indexOf('wnLater(5000)'));
  ok((f.match(/S\.set\('wnSeen'/g) || []).length === 1 && /closeModal\.on = \(\) => \$\('modal'\)\.classList\.contains\('hide'\) \? S\.set\('wnSeen'/.test(f), "What's new: only counts as read when it's closed"); ok(/catch\(e\)\{[^}]*wnLater\(\)/.test(f) && /visibilitychange/.test(f), "What's new: tries again after no signal, and when she comes back to the app") }
// Drop-off on the left: nearly every trip has a way that ends with the door on your left, and it's labelled truthfully
{ let s = 33, n = 0, left = 0, bad = 0; const rn = () => (s = s * 16807 % 2147483647) / 2147483647, o = {shift:true, mainSave:0, alts:3, ms:6.4}, L = []; for(const [st, X] of Object.entries(ad.streets)) if(onMap.has(A.key(st))) for(const x of X) if(/^\d+[a-z]?$/i.test(x[0]) && x[1] > 51.53 && x[1] < 51.615 && x[2] > -0.16 && x[2] < -0.06) L.push({street:st, lat:x[1], lon:x[2]});
  for(let i = 0; i < 200 && n < 60; i++){ const f = L[rn() * L.length | 0], t = L[rn() * L.length | 0], q = R.spot(t); if(!q || q.d < 5 || q.d > 40) continue; const rs = R.routes(f, t, o); if(!rs || rs[0].distance < 500) continue; n++; const quick = Math.min(...rs.map(r => r.duration));
    if(rs.some(r => R.arriveSide(r, t) === 'left')){ left++; continue } const l = R.leftWay(f, t, o, t, quick); if(l){ left++; if(R.arriveSide(l, t) !== 'left' || l.duration > quick + 240) bad++ } }
  ok(left / n > 0.93, `drop-off on the left offered on ${left} of ${n} trips`); ok(!bad, 'and it really is on the left, never more than 4 minutes longer') }
// Paste and scan: the route list comes up and waits for Go
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), f = h.slice(h.indexOf('function autoStart()'), h.indexOf('/* ---------- place card'));
  ok(/startNav\('bike'\)/.test(f) && !/setInterval|true, true/.test(f) && !/autoBar/.test(h), 'paste or scan: shows the routes, never sets off on its own'); ok(/goTo\(next, false, !!tap && !riding\(\)\)/.test(h), 'picked up: routes shown on a tap, straight on when riding away') }
// Add a stop: a screenshot can be scanned there too, and a late result never lands on a closed card
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), f = h.slice(h.indexOf('function openWay()'), h.indexOf("$('waySt').onclick"));
  ok(/id="wyS">Scan</.test(f) && /readShot\(f, true\)/.test(f) && /if\(!here\(\)\) return/.test(f), 'add a stop: has a scan button') }
// Door pictures: the arrows really go left/right (or forward/back), and a photo's own location is read right
{ const Aim = need('../next/aim.js'), Photo = need('../next/photo.js'); ok(Aim.step(0, 90, true) === 90 && Aim.step(0, 90, false) === 270 && Aim.step(180, 90, true) === 270, 'street picture: facing the house, the arrows go left and right');
  ok(Aim.step(80, 90, true) === 90 && Aim.step(80, 90, false) === 270 && Aim.step(265, 90, true) === 270 && Aim.step(265, 90, false) === 90, 'street picture: looking down the road, right is forward and left is back');
  let same = 0; for(let h = 0; h < 360; h += 5) for(let r = 0; r < 360; r += 5) if(Math.abs(Aim.diff(Aim.step(h, r, true), Aim.step(h, r, false))) !== 180) same++; ok(!same, 'street picture: the two arrows never go the same way');
  const jpg = le => { const b = Buffer.alloc(200), w16 = (o, v) => le ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o), w32 = (o, v) => le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o); b.writeUInt16BE(0xFFD8, 0); b.writeUInt16BE(0xFFE1, 2); b.writeUInt16BE(190, 4); b.write('Exif', 6); const T = 12; b.write(le ? 'II' : 'MM', T); w16(T + 2, 42); w32(T + 4, 8); w16(T + 8, 1); w16(T + 10, 0x8825); w16(T + 12, 4); w32(T + 14, 1); w32(T + 18, 26);
    const G = T + 26; w16(G, 4); const e = (i, tag, type, n, v) => { const o = G + 2 + i * 12; w16(o, tag); w16(o + 2, type); w32(o + 4, n); typeof v === 'string' ? b.write(v, o + 8) : w32(o + 8, v) }; e(0, 1, 2, 2, 'N'); e(1, 2, 5, 3, 80); e(2, 3, 2, 2, 'W'); e(3, 4, 5, 3, 104); [[51, 1], [33, 1], [960, 100], [0, 1], [7, 1], [2220, 100]].forEach(([x, y], i) => { w32(T + 80 + i * 8, x); w32(T + 84 + i * 8, y) }); return b.buffer.slice(b.byteOffset, b.byteOffset + 200) };
  ok([true, false].every(le => { const g = Photo.where(jpg(le)); return g && M(g, {lat:51.55267, lon:-0.12283}) < 2 }), 'photo: its location is read from the file'); ok(Photo.where(new ArrayBuffer(50)) === null && Photo.where(jpg(true).slice(0, 60)) === null, 'photo: none, or a broken file, is just no location') }
// "This is the door" always moves the pin, even with no building shapes loaded
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'); ok(/if\(!pt \|\| dist\(pt, pose\) > 45\) pt = doorAhead\(pose, p\)/.test(h), 'this is the door: works without building shapes') }
// A flat in a building that isn't on the map, with no street or postcode on screen (her scan of 21 Dec, 18:18, read nothing)
{ const shot = 'Drop-off - 1 order\nAhmet A.\nAddress\nFlat 22 Didbin house\nLondon\nView details\nO,\nSTOP NEW REQUESTS\nDrop-off -1 order\nAhmet A.\nAddress\nFlat 22 Didbin house\nLondon\nView details', L = A.parseAll(shot);
  ok(L.length === 1 && L[0].flat === '22' && L[0].name === 'Didbin House' && !L[0].street && !L[0].pc && A.text(L[0]) === 'Flat 22, Didbin House', `scan with only a flat and building: kept as "${L[0] && A.text(L[0])}"`);
  const pc = A.parse('Flat 22, Didbin House, N7 9LY', true); ok(pc && pc.flat === '22' && pc.name === 'Didbin House' && pc.pc === 'N7 9LY', `postcode added on the check card keeps the flat: ${pc && A.text(pc)}`);
  ok(!A.parseAll('Pick up at Public House').length && !A.parseAll('Flat white £3.20\nCoffee House').length, 'no flat number, no made-up building');
  const k = A.parse('Flat 3 Kestrel House, 12 Hornsey Road N7'); ok(k && k.num === '12' && A.key(k.street) === A.key('Hornsey Road'), 'a real street still wins');
  const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8');
  ok(/a\.num \|\| a\.block \|\| a\.pc \|\| \(a\.name && a\.flat\)\)\) return oldSearch/.test(h) && /a\.street \|\| a\.name \|\| a\.pc \|\| ''/.test(h) && /loose \|\| \(bk && dist\(x, here\) < 12000\)/.test(h), 'flat in an unmapped building: looked up by its name, near her, never just any match') }
// Every drop logs the pin against where she really delivered, so door accuracy can be measured
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), f = h.slice(h.indexOf('function dlDeliver('), h.indexOf('function dlCancel('));
  ok(/rlog\('pin', \{adr:/.test(f) && /err:Math\.round\(dist\(at, to\)\)/.test(f) && /at\.acc !== 99/.test(f), 'pin logged with each drop: where it was, how it was found, and how far the real door was');
  ok(/else if\(kind === 'pin'\)/.test(h) && /pins:\[\]\}/.test(h) && /'how','src'\]/.test(h) && /p\.src = q\.mine/.test(h), 'pins kept in the ride report, with where each pin came from');
  ok(/pin: Math\.round\(dist\(me, dest\)\)/.test(h), 'arrivals say how far from the pin she stopped') }
// Pins: every coordinate checked, the right letter and street, and looked-up positions kept
{ const C = need('../next/coord.js'), h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), W = (lat, lon) => C.why({lat, lon});
  ok(W(51.5556, -0.117) === '' && W('51.5556', '-0.117') === '' && C.why(null) === 'missing' && W(null, -0.117) === 'missing' && W(undefined, -0.1) === 'missing' && W(51.5, '') === 'missing' && W(NaN, 0) === 'missing', 'coordinates: a missing latitude is refused, not read as 0');
  ok(W(0, 0) === 'zero' && W(-0.117, 51.5556) === 'swapped' && W(95, 0) === 'range' && W(51.5, 190) === 'range' && W(48.85, 2.35) === 'outside' && C.real({lat:48.85, lon:2.35}) && !C.real({lat:0, lon:0}), 'coordinates: 0,0, swapped, impossible and far away are all refused');
  let bad = 0; const see = (la, lo) => { if(W(la, lo)) bad++ }; for(const L of Object.values(ad.streets)) for(const x of L) see(x[1], x[2]); for(const b of ad.blocks) see(b[1], b[2]); for(const p of Object.values(ad.pcc || {})) see(p[0], p[1]); for(const x of J('names.json')) see(x[2], x[3]); ok(!bad, `coordinates: all of the address book passes (${bad} refused)`);
  const G = (num, route, pc, type = 'ROOFTOP', lat = 51.5556) => ({geometry:{location_type:type, location:{lat:() => lat, lng:() => -0.117}}, address_components:[['street_number', num], ['route', route], ['postal_code', pc]].map(([t, v]) => ({types:[t], long_name:v}))}), a = {num:'31C', street:'Beacon Hill', pc:'N7 9LY'}, same = (x, y) => A.key(x) === A.key(y), g = (...r) => C.google(r, a, same);
  ok(g(G('31A', 'Beacon Hill', 'N7 9LY'), G('31C', 'Beacon Hill', 'N7 9LY')).like === '' && g(G('31A', 'Beacon Hill', 'N7 9LY')).like === '31A', 'Google: 31C is picked over 31A, and 31A alone is marked approximate');
  ok(!g(G('31C', 'Camden Road', 'N7 9LY')) && !g(G('31C', 'Beacon Hill', 'N1 1AA')) && !g(G('31C', 'Beacon Hill', 'N7 9LY', 'RANGE_INTERPOLATED')) && !g(G('33', 'Beacon Hill', 'N7 9LY')), 'Google: wrong street, postcode, number or not rooftop is refused');
  ok(!C.google([G('2', 'Station Road', 'N22 7TY'), G('2', 'Station Road', 'N11 1QJ', 'ROOFTOP', 51.62)], {num:'2', street:'Station Road'}, same), 'Google: two streets of the same name and no postcode, none is picked');
  const t0 = Date.parse('2026-12-22T10:00:00Z'), e = C.entry(a, 'google', {lat:51.55561234, lon:-0.11712345}, t0), day = 864e5; ok(e.key === '31c|beaconhill|n79ly' && e.lat === 51.555612 && e.lon === -0.117123, 'cache: kept to 6 decimals'); ok(C.live(e, t0 + 29 * day) && !C.live(e, t0 + 31 * day) && !C.live({...e, expires_at:'2030-01-01T00:00:00Z'}, t0 + 31 * day), 'cache: Google positions are dropped after 30 days');
  ok(!C.entry({num:'2', street:'Station Road'}, 'online', {lat:51.6, lon:-0.1}, t0) && !C.entry(a, 'mapbox', {lat:51.6, lon:-0.1}, t0) && !C.entry(a, 'online', {lat:0, lon:0}, t0), 'cache: no postcode, a source that may not be kept, or a bad position is never stored');
  let r = null; for(const [st, L] of Object.entries(ad.streets)) if(!r && onMap.has(A.key(st))) for(const x of L) if(/^\d+a$/i.test(x[0]) && x[3] >= 0 && !L.some(y => y !== x && parseInt(y[0]) === parseInt(x[0]))){ r = {num:parseInt(x[0]) + 'Z', street:st, pc:ad.pcs[x[3]], have:x[0]}; break }
  const q = A.locate(r); ok(q && q.how === 'building' && q.like === r.have.toUpperCase() && !q.mine, `${r.num} ${r.street}: only ${r.have} is mapped, so it's called approximate, not exact`);
  ok(/const bad = CO\.why\(p\); if\(bad\)\{ toast/.test(h) && /CO\.why\(\{lat, lon\}\)/.test(h) && !/anchor:'bottom', offset/.test(h) && !/markingDoor/.test(h), 'pins and saved doors are checked, and no marker is nudged off its spot')
  ok(/body\.aiming :is\([^)]*#peek/.test(h) && /touched \? aimAt\(\) : from/.test(h), 'moving the entrance: nothing covers the map under the cross'); ok(/#toast\{[^}]*pointer-events:none/.test(h) && /body\.aiming #toast\{bottom:auto;top:/.test(h), 'messages never block the map, or sit on the cross') }
// Lime sightings waiting on the phone are sent on a fresh open too, not only on coming back to the app
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'); ok(/setTimeout\(limeSync, \d+\)/.test(h.slice(h.indexOf("addEventListener('online', limeSync)"))), 'Lime sightings: sent on a fresh open') }
// Push bike only, a postcode is never a place to ride to, and search is centred on Holloway
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8');
  ok(!/routed-car|carAsBike|goWalk|rsSwap|startNav\('walk'\)/.test(h) && /routed-foot/.test(h), 'no car routes and no walking routes, except the line from the street to the door');
  ok(/if\(!via && needDoor\(\)\) return/.test(h) && /if\(p\.rough\) destMarker\.remove\(\)/.test(h) && !/Postcode area only|postcode area only/.test(h), 'postcode only: no pin and no route, it asks for the house');
  ok(/HUB = \{lat:51\.555, lon:-0\.115\}/.test(h) && (h.match(/lat=\$\{HUB\.lat\}|proximity=\$\{HUB\.lon\}/g) || []).length === 2, 'search is centred on 51.555, -0.115') }
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), f = h.slice(h.indexOf('const paint = '), h.indexOf("$('rsGo').onclick")); ok(/\n    paint\(\);\n    getMain\(2\);/.test(f), 'choose a route: the list is drawn as soon as it opens') }
// Her own door beats the map's position for the same house, unless it was logged too far away
{ const at = (r, m) => ({adr:`${r.num} ${r.street}`, lat:r.lat + m / 110540, lon:r.lon}), L = []; for(const [st, X] of Object.entries(ad.streets)) if(L.length < 200 && onMap.has(A.key(st))) for(const x of X) if(/^\d+$/.test(x[0]) && x[3] >= 0 && X.filter(y => y[0] === x[0]).length === 1){ L.push({num:x[0], street:st, lat:x[1], lon:x[2], pc:ad.pcs[x[3]]}); break }
  const q = r => A.locate({num:r.num, street:r.street, pc:r.pc}), before = L.map(r => q({...r, pc:''})); A.learn(L.map(r => at(r, 20))); const near = L.filter(r => { const p = q(r); return p.mine && p.how === 'exact' && Math.abs(M(p, r) - 20) < 2 }).length, asks = L.filter((r, i) => q({...r, pc:''})?.ambiguous && !before[i]?.ambiguous).length;
  A.learn(L.map(r => at(r, 90))); const far = L.filter(r => q(r).mine).length; A.learn([]); const clean = L.filter(r => q(r).mine).length;
  ok(near >= L.length * 0.97, `your own door 20 m from the map's is used: ${near} of ${L.length}`); ok(!far, 'one logged 90 m away is ignored'); ok(!asks && !clean, 'learning a door never makes a street ask for its postcode, and nothing is left behind') }
process.exit(fails ? 1 : 0);
