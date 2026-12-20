// Unpacks the PATHS lines of a copied Artemis ride report (stdin) to JSON: [{t, m, p:[[lon, lat, seconds]]}]
import {readFileSync} from 'node:fs';
const PK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function unpack(str){ const n = []; let v = 0, k = 1; for(const c of str){ const d = PK.indexOf(c); if(d < 0) throw new Error('bad character ' + c); v += (d & 31) * k; if(d & 32) k *= 32; else { n.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; k = 1 } }
  const p = [], a = [0, 0, 0]; for(let i = 0; i + 2 < n.length; i += 3){ for(let j = 0; j < 3; j++) a[j] += n[i + j]; p.push([a[0] / 1e5, a[1] / 1e5, a[2]]) } return p }
export const unpackAll = text => [...text.matchAll(/^P (\d+) (\d+) ([\w-]+)$/gm)].map(x => ({t:+x[1] * 1000, m:+x[2], p:unpack(x[3])}));
if(process.argv[1]?.endsWith('unpack-rides.mjs')) console.log(JSON.stringify(unpackAll(readFileSync(0, 'utf8'))));
