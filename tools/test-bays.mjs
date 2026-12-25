// Moped parking: node tools/test-bays.mjs. Exit code 0 = all good.
import {createRequire} from 'node:module'; import {readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, cpSync} from 'node:fs'; import {execFileSync} from 'node:child_process'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {when, less, redRoute, thin, A} from './build-bays.mjs';
const B = createRequire(import.meta.url)('../next/bays.js'), D = JSON.parse(readFileSync(new URL('../pack/bays.json', import.meta.url))), J = JSON.stringify;
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
/* reading the words */
ok(J(when('Mon-Sat 7am - 7pm')) === '[[63,420,1140]]' && J(when('Any Day 8am - 7pm')) === '[[127,480,1140]]' && when('At any time') === 0 && when(null) === 0 && when('see sign') === 0, 'times: read when clear, always when missing or unclear');
ok(J(when('Mon-Sat 7am-10am and 4pm-7pm')) === '[[63,420,600],[63,960,1140]]' && J(when('Sat- Sun midnight-6am and 8pm-midnight')) === '[[96,0,360],[96,1200,1439]]', 'two sets of times, and midnight');
ok(J(less([[63, 420, 1140]], [[127, 600, 960]])) === '[[63,420,600],[63,960,1140]]' && J(less(0, [[31, 600, 960]])) === '[[96,0,1440],[31,0,600],[31,960,1440]]', 'an exemption opens only its own hours');
const RR = (ORDER_TYPE, PROHIBITION, DAY_TIME, EXEMPTION) => redRoute({ORDER_TYPE, PROHIBITION, DAY_TIME, EXEMPTION});
ok(RR('No Stopping At Any Time', 'No Stopping At Any Time', null, null).no === 0 && RR('Bus Stop Cage', 'No Stopping At Any Time', null, 'Except buses').why === 'Bus stop', 'double red and bus stops: never');
{ const l = RR('Loading and Unloading Only', 'No Stopping', 'Mon-Sat 7am - 7pm', 'Except 10am-4pm loading max 20 mins'); ok(l.kind === 1 && l.max === '20 mins' && J(l.no) === '[[63,420,600],[63,960,1140]]', 'a red loading bay: open 10 to 4, shut either side') }
ok(RR("Disabled Persons' Vehicles Only", 'Parking at any time', null, "Disabled Persons' Vehicles Only").kind == null && RR('Licensed Taxi Cabs Only', 'No Stopping', 'Mon-Sat 7am - 7pm', 'Except taxi cabs at authorised times').kind == null && RR('Parking & Disabled Persons Vehicles', 'Parking', 'Mon-Sat 7am - 7pm', '2 mins pick up or set down only').kind == null, 'disabled, taxi and pick-up bays are never offered');
{ const l = RR('Loading and Unloading Only', 'No Stopping At Any Time', null, 'Except 10am-4pm and 7pm-7am loading max 40 mins'); ok(l.kind === 1 && l.no === 0, 'exemption times it can\'t read: stays shut') }
ok(thin([[0, 51], [0.0001, 51.000001], [0.0002, 51]]).length === 2, 'extra points dropped from straight kerbs');
/* made-up street: a red route along the north kerb, loading ban by time on the south */
const now = h => new Date(`2026-12-22T${h}:00Z`).getTime(), n = 51.55, e = {lat:n, lon:-.1}, up = {lat:n + 12 / 110540, lon:-.1}, dn = {lat:n - 12 / 110540, lon:-.1}, kerb = (m, T, why) => [T, why, -.101, n + m / 110540, -.099, n + m / 110540];
B.load({src:{t:{name:'T', bays:[[n, -.1005, 0, [], 3, 'Moto St', '', ''], [n, -.1001, 1, [[127, 420, 600]], 0, 'Load St', '', 'Free'], [n, -.104, 0, [], 0, 'Far St', '', '']], no:[kerb(5, 0, 'Red route'), kerb(-5, [[31, 420, 1140]], 'No loading')]}}});
ok(B.stop(e, up, now('12:00')).why === 'Red route' && B.stop(e, dn, now('12:00')).why === 'No loading', 'the kerb on the door\'s side decides');
ok(!B.stop(e, dn, now('20:00')).no && B.stop(e, dn, now('06:45'), 10).no && !B.stop(e, dn, now('06:30'), 5).no && !B.stop(e, dn, new Date('2026-12-26T12:00:00Z').getTime()).no, 'timed bans go by when you\'ll be there');
ok(!B.stop({lat:n + .01, lon:-.1}, null, now('12:00')).no, 'nothing known: no ban claimed');
{ const was = B.stop(e, dn, now('12:00')).why; B.load({src:{t:{name:'T', bays:[], no:[kerb(5, 0, 'Red route')]}}}); const red = B.stop(e, dn, now('12:00')); B.load({src:{t:{name:'T', bays:[], no:[kerb(5, 0, 'No loading')]}}}); ok(was && red.no && !B.stop(e, dn, now('12:00')).no, 'red on one side and nothing listed on the other: taken as red. A council loading ban is only its own side') }
B.load({src:{t:{name:'T', bays:[[n, -.1005, 0, [], 3, 'Moto St', '', ''], [n, -.1001, 1, [[127, 420, 600]], 0, 'Load St', '', 'Free'], [n, -.104, 0, [], 0, 'Far St', '', '']], no:[]}}});
{ const day = B.near(e, now('08:00')), noon = B.near(e, now('12:00')); ok(day.length === 2 - 0 && day.every(b => b.street !== 'Load St') && noon.some(b => b.street === 'Load St') && noon[0].street === 'Moto St', 'a bay is only offered when it\'s open then, motorcycle bays first') }
ok(/check signs$/.test(B.text(B.near(e, now('12:00'))[0])) && /Price not known/.test(B.text(B.near(e, now('12:00'))[0])), 'missing price: says so, and "check signs"');
/* the real file */
B.load(D); const L = Object.values(D.src).flatMap(s => s.bays);
ok(L.length > 1500 && L.every(b => b[0] >= A.s && b[0] <= A.n && b[1] >= A.w && b[1] <= A.e && [0, 1, 2].includes(b[2]) && (b[3] === 0 || Array.isArray(b[3]))), `${L.length} bays, all inside the area`);
const K = Object.values(D.src).flatMap(s => s.no); ok(K.length > 5000 && K.every(k => k.length >= 6 && k.length % 2 === 0 && k[1]), `${K.length} kerbs, all well formed`);
ok(readFileSync(new URL('../pack/bays.json', import.meta.url)).length < 1.6e6, 'small enough for a phone');
{ const mid = s => { const m = 2 + 2 * Math.floor((s.length - 2) / 4); return {lat:(s[m-1] + s[m+1]) / 2, lon:(s[m-2] + s[m]) / 2} }, reds = D.src.tfl.no.filter(k => k[0] === 0 && k.length === 6), t = now('12:00'); let hit = 0; for(const k of reds) if(B.stop(mid(k), null, t).no) hit++; ok(reds.length > 500 && hit / reds.length > .97, `${hit} of ${reds.length} double-red kerbs say no stopping`) }
for(const [name, p] of Object.entries({'Seven Sisters Road':{lat:51.5605, lon:-.1105}, 'Camden Town':{lat:51.5392, lon:-.1426}, 'Dalston':{lat:51.5462, lon:-.0752}, 'Bank':{lat:51.5134, lon:-.0890}, 'Soho':{lat:51.5135, lon:-.1330}})){ const b = B.near(p, now('12:00'))[0]; ok(!!b, `${name}: ${b ? B.name(b) + ', ' + Math.round(b.d) + ' m, ' + (b.street || 'no street name') + ', ' + b.from : 'none'}`) }
/* real moped routes to doors behind real double-red kerbs */
{ const req = createRequire(import.meta.url), V = req('../next/vehicles.js'), R = req('../next/router.js').make(V.get('moped')); R.load(JSON.parse(readFileSync(new URL('../pack/moped.json', import.meta.url))));
  const dm = (a, b) => Math.hypot((a.lon - b.lon) * 69230, (a.lat - b.lat) * 110540), L = D.src.tfl.no.filter(k => k[0] === 0 && k[1] === 'Red route' && dm({lon:k[2], lat:k[3]}, {lon:k[4], lat:k[5]}) > 25 && k[3] > 51.53 && k[3] < 51.58 && k[2] > -.15 && k[2] < -.06); let t = 0, yes = 0, bay = 0; const from = {lat:51.555, lon:-.115}, at = now('12:00');
  for(let i = 0; i < L.length; i += Math.ceil(L.length / 60)){ const k = L[i], ux = (k[4] - k[2]) * 69230, uy = (k[5] - k[3]) * 110540, l = Math.hypot(ux, uy), m = {lon:(k[2] + k[4]) / 2, lat:(k[3] + k[5]) / 2};
    const c = [1, -1].map(s => ({lat:m.lat + s * ux / l * 9 / 110540, lon:m.lon - s * uy / l * 9 / 69230})).map(p => { const r = (R.routes(from, p, {shift:true, ms:11.4, sig:15, mainSig:0, mainSave:0, alts:0, now:at}) || [])[0]; if(!r) return null; const g = r.geometry.coordinates, e = {lon:g[g.length-1][0], lat:g[g.length-1][1]}; return {p, e, d:dm(e, p)} }).filter(Boolean).sort((a, b) => b.d - a.d)[0]; if(!c || dm(c.e, m) > 20) continue; // it ends on another street
    t++; if(B.stop(c.e, c.p, at, 5).no){ yes++; if(B.near(c.p, at, 5).length) bay++ } }
  ok(t > 25 && yes / t >= .95, `${t} rides to doors on double-red roads: ${yes} say no stopping, ${bay} of those have a bay within 350 m`) }
/* a failed download keeps last week's rows */
{ const dir = mkdtempSync(join(tmpdir(), 'bays-')); try{ const root = new URL('..', import.meta.url).pathname; for(const d of ['tools', 'pack', 'docs', 'next', 'raw']) mkdirSync(join(dir, d)); for(const f of ['tools/build-bays.mjs', 'tools/filter-rules.mjs', 'tools/osgb.mjs', 'pack/bays.json', 'pack/parking.json']) cpSync(join(root, f), join(dir, f));
    writeFileSync(join(dir, 'raw/camden.json'), '[]'); writeFileSync(join(dir, 'raw/tfl.json'), '<html>busy'); execFileSync('node', ['tools/build-bays.mjs', 'raw'], {cwd:dir}); const d = JSON.parse(readFileSync(join(dir, 'pack/bays.json')));
    ok(Object.keys(D.src).every(k => J(d.src[k]?.bays) === J(D.src[k].bays) && J(d.src[k].no) === J(D.src[k].no)) && /Kept the rows/.test(readFileSync(join(dir, 'docs/PARKING.md'), 'utf8')), 'every download failing: last week\'s bays are kept, and the report says so') }finally{ rmSync(dir, {recursive:true, force:true}) } }
/* wiring: only on a moped */
{ const h = readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'); ok(/VEH\.motor \? await bayFirst\(r\) : null/.test(h) && /if\(!VEH\.motor \|\| BAYS\.ready\(\)\)/.test(h) && /if\(VEH\.motor\) return bayTick/.test(h) && !/nav\.bay = [^nb]/.test(h.replace(/nav\.bay = bf\.bay/g, '')), 'Bicycle never loads or uses any of this') }
console.log(fails ? `${fails} failed` : 'All good'); process.exit(fails ? 1 : 0);
