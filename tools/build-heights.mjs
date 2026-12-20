// Builds pack/height.json: ground height (bare earth, no buildings) every ~50 m across the zone, so routes know about hills.
// From Ordnance Survey's free OS Terrain 50. The land doesn't move, so this only runs when this file changes.
// Format: {w, s, dx, dy, nx, ny, h:[decimetres, row by row from the south-west corner]}
import {writeFileSync, readFileSync, readdirSync, mkdirSync} from 'node:fs';
import {execSync} from 'node:child_process';
const A = {w:-0.180, s:51.505, e:-0.025, n:51.628}, dx = 0.0007, dy = 0.00045, rad = Math.PI / 180;
/* GPS position to British National Grid metres (good to about 5 m) */
export function toGrid(lat, lon){
  const cart = (p, l, a, b) => { const e2 = 1 - b * b / a / a, v = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); return [v * Math.cos(p) * Math.cos(l), v * Math.cos(p) * Math.sin(l), v * (1 - e2) * Math.sin(p)] };
  const [x, y, z] = cart(lat * rad, lon * rad, 6378137, 6356752.314245), s = 1 + 20.4894e-6, r = k => k / 3600 * rad, rx = r(-0.1502), ry = r(-0.2470), rz = r(-0.8421);
  const X = -446.448 + x * s - y * rz + z * ry, Y = 125.157 + x * rz + y * s - z * rx, Z = -542.060 - x * ry + y * rx + z * s;
  const a = 6377563.396, b = 6356256.909, e2 = 1 - b * b / a / a, q = Math.hypot(X, Y); let p = Math.atan2(Z, q * (1 - e2)); for(let i = 0; i < 8; i++) p = Math.atan2(Z + e2 * a / Math.sqrt(1 - e2 * Math.sin(p) ** 2) * Math.sin(p), q);
  const l = Math.atan2(Y, X), F = 0.9996012717, p0 = 49 * rad, l0 = -2 * rad, n = (a - b) / (a + b), sp = Math.sin(p), cp = Math.cos(p), t2 = Math.tan(p) ** 2;
  const nu = a * F / Math.sqrt(1 - e2 * sp * sp), rho = a * F * (1 - e2) / (1 - e2 * sp * sp) ** 1.5, eta = nu / rho - 1, d = p - p0, m = p + p0;
  const M = b * F * ((1 + n + 1.25 * n * n + 1.25 * n ** 3) * d - (3 * n + 3 * n * n + 21 / 8 * n ** 3) * Math.sin(d) * Math.cos(m) + (15 / 8 * n * n + 15 / 8 * n ** 3) * Math.sin(2 * d) * Math.cos(2 * m) - 35 / 24 * n ** 3 * Math.sin(3 * d) * Math.cos(3 * m));
  const D = l - l0, N = M - 100000 + nu / 2 * sp * cp * D * D + nu / 24 * sp * cp ** 3 * (5 - t2 + 9 * eta) * D ** 4 + nu / 720 * sp * cp ** 5 * (61 - 58 * t2 + t2 * t2) * D ** 6;
  return [400000 + nu * cp * D + nu / 6 * cp ** 3 * (nu / rho - t2) * D ** 3 + nu / 120 * cp ** 5 * (5 - 18 * t2 + t2 * t2 + 14 * eta - 58 * t2 * eta) * D ** 5, N];
}
if(process.argv[1]?.endsWith('build-heights.mjs')){
  const t = toGrid(51.5033, -0.1276); if(Math.abs(t[0] - 530047) > 60 || Math.abs(t[1] - 179951) > 60) throw new Error('grid maths is off: ' + t); // Downing Street, TQ 300 799
  execSync('curl -fsSL -o /tmp/t50.zip "https://api.os.uk/downloads/v1/products/Terrain50/downloads?area=GB&format=ASCII+Grid+and+GML+%28Grid%29&redirect" && mkdir -p /tmp/t50 && unzip -oq /tmp/t50.zip "data/tq/*" -d /tmp/t50', {stdio:'inherit'});
  const T = {}; mkdirSync('/tmp/t50x', {recursive:true});
  for(const k of ['tq28','tq38','tq29','tq39']){ const z = readdirSync('/tmp/t50/data/tq').find(f => f.toLowerCase().startsWith(k + '_')); if(!z) throw new Error('no tile ' + k);
    execSync(`unzip -oq "/tmp/t50/data/tq/${z}" -d /tmp/t50x/${k}`); const f = readdirSync('/tmp/t50x/' + k).find(x => /\.asc$/i.test(x)), L = readFileSync(`/tmp/t50x/${k}/${f}`, 'utf8').trim().split(/\r?\n/), H = {}; while(/^[a-z]/i.test(L[0])){ const [a, b] = L.shift().split(/\s+/); H[a.toLowerCase()] = +b }
    T[`${Math.round(H.xllcorner / 1e4)},${Math.round(H.yllcorner / 1e4)}`] = {H, g:L.map(r => r.trim().split(/\s+/).map(Number))}; console.log(k, z, JSON.stringify(H)) }
  const cell = (i, j) => { const t = T[`${Math.floor(i / 200)},${Math.floor(j / 200)}`]; return t ? t.g[199 - (j % 200)][i % 200] : null }; // 50 m cells counted from the grid origin
  const at = (lat, lon) => { const [E, N] = toGrid(lat, lon), x = E / 50 - 0.5, y = N / 50 - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, c = [cell(i, j), cell(i+1, j), cell(i, j+1), cell(i+1, j+1)]; if(c.some(v => v == null)) return null; return (c[0] * (1-fx) + c[1] * fx) * (1-fy) + (c[2] * (1-fx) + c[3] * fx) * fy };
  const nx = Math.ceil((A.e - A.w) / dx) + 1, ny = Math.ceil((A.n - A.s) / dy) + 1, h = []; let miss = 0;
  for(let j = 0; j < ny; j++) for(let i = 0; i < nx; i++){ const v = at(A.s + j * dy, A.w + i * dx); if(v == null) miss++; h.push(v == null ? 0 : Math.round(v * 10)) }
  if(miss) throw new Error(miss + ' points with no height');
  for(const [n, la, lo, lo2, hi] of [['Muswell Hill Broadway', 51.5903, -0.1437, 85, 115], ['Highgate village', 51.5716, -0.1497, 115, 140], ['Finsbury Park station', 51.5646, -0.1062, 20, 50], ['Tottenham Hale', 51.5882, -0.0604, 3, 20]]){ const v = at(la, lo); console.log(n, v.toFixed(1), 'm'); if(v < lo2 || v > hi) throw new Error(n + ' looks wrong: ' + v) }
  writeFileSync('pack/height.json', JSON.stringify({w:A.w, s:A.s, dx, dy, nx, ny, h})); console.log(nx + ' x ' + ny);
}
