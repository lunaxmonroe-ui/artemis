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
process.exit(fails ? 1 : 0);
