// Builds pack/uprn.json: every real address point in the zone, by street, so Artemis can count doors along a street to a house
// number nobody has mapped (A.count in next/address.js). OS Open UPRN (Ordnance Survey, Open Government Licence): points only, no numbers or names.
// Run by .github/workflows/addresses.yml. Or: node tools/build-uprn.mjs <the zip, already downloaded>
// Format: {built, streets:{key:[lat, lon, dlat, dlon, ...]}}, whole millionths of a degree (lat from 51), each point as the step from the one before
import {writeFileSync, readFileSync, statSync, mkdtempSync, rmSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {spawn, execFileSync} from 'node:child_process'; import {createInterface} from 'node:readline'; import {createRequire} from 'node:module';
const need = createRequire(import.meta.url), R = need('../next/router.js'), A = need('../next/address.js'), J = f => JSON.parse(readFileSync(new URL('../pack/' + f, import.meta.url)));
const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}, OUT = new URL('../pack/uprn.json', import.meta.url), CS = 0.001, NEAR = 40;
R.load(J('graph-next.json')); const ad = J('addr.json');
let zip = process.argv[2], tmp = ''; if(!zip){ tmp = mkdtempSync(join(tmpdir(), 'uprn-')); zip = join(tmp, 'u.zip'); execFileSync('curl', ['-fsSL', '--retry', '4', '-o', zip, 'https://api.os.uk/downloads/v1/products/OpenUPRN/downloads?area=GB&format=CSV&redirect'], {stdio:'inherit'}) }
// every named street, in small squares
const cells = new Map(); for(const nm of new Map(R.names().map(n => [A.key(n), n])).values()) for(const l of R.lines(nm)) for(let i = 1; i < l.length; i++){ const a = l[i-1], b = l[i], k = A.key(nm);
  for(let x = Math.floor((Math.min(a[0], b[0]) - 0.0007) / CS); x <= Math.floor((Math.max(a[0], b[0]) + 0.0007) / CS); x++) for(let y = Math.floor((Math.min(a[1], b[1]) - 0.00045) / CS); y <= Math.floor((Math.max(a[1], b[1]) + 0.00045) / CS); y++){ const q = x + ':' + y; if(!cells.has(q)) cells.set(q, []); cells.get(q).push([a, b, k]) } }
const M = (p, q) => Math.hypot((p[1] - q[1]) * 69200, (p[0] - q[0]) * 110540);
const off = (la, lo, a, b) => { const ax = (a[0] - lo) * 69200, ay = (a[1] - la) * 110540, dx = (b[0] - a[0]) * 69200, dy = (b[1] - a[1]) * 110540, q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0; return Math.hypot(ax + t * dx, ay + t * dy) };
const by = new Map(); let read = 0, inZone = 0;
const un = spawn('unzip', ['-p', zip, '*.csv'], {stdio:['ignore', 'pipe', 'inherit']}), shut = new Promise((ok, no) => { un.on('error', no); un.on('close', c => c ? no(new Error('unzip ' + c)) : ok()) });
for await(const line of createInterface({input:un.stdout})){ read++; const c = line.split(','), la = +c[3], lo = +c[4]; if(!(la >= AREA.s && la <= AREA.n && lo >= AREA.w && lo <= AREA.e)) continue; inZone++;
  let bd = NEAR, best = ''; for(const [a, b, k] of cells.get(Math.floor(lo / CS) + ':' + Math.floor(la / CS)) || []){ const d = off(la, lo, a, b); if(d < bd){ bd = d; best = k } }
  if(!best) continue; const L = by.get(best) || by.set(best, []).get(best), p = [Math.round((la - 51) * 1e6), Math.round(lo * 1e6)]; if(!L.some(q => M([q[0] / 1e6, q[1] / 1e6], [p[0] / 1e6, p[1] / 1e6]) < 2.5)) L.push(p) } // flats share one spot: one door
await shut; if(tmp) rmSync(tmp, {recursive:true});
if(inZone < 500000) throw new Error(`only ${inZone} points in the zone, keeping the old file`);
// a street with nearly every number already mapped has nothing to count
const mapped = new Map(); for(const [s, L] of Object.entries(ad.streets)) mapped.set(A.key(s), (mapped.get(A.key(s)) || 0) + L.length);
const streets = {}; let n = 0; for(const [k, L] of [...by].sort((a, b) => a[0] < b[0] ? -1 : 1)){ if(L.length < 4 || (mapped.get(k) || 0) > L.length * 0.9) continue; L.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let u = 0, v = 0; streets[k] = L.flatMap(([a, b]) => { const o = [a - u, b - v]; u = a; v = b; return o }); n += L.length }
writeFileSync(OUT, JSON.stringify({built:new Date().toISOString(), streets}));
console.log(`${read} lines read, ${inZone} in the zone: ${n} doors kept on ${Object.keys(streets).length} streets, ${(statSync(OUT).size / 1e6).toFixed(1)} MB`);
