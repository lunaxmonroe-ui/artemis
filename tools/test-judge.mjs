// Checks that the Judge holds back bad changes: node tools/test-judge.mjs (exit code 0 = all good). Made-up offers only
import {createRequire} from 'node:module'; import {readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync, rmSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join, dirname} from 'node:path'; import {fileURLToPath} from 'node:url'; import {judge, data, LIMIT} from './judge-offer.mjs';
const here = join(dirname(fileURLToPath(import.meta.url)), '..'), need = createRequire(import.meta.url), F = 'supabase/functions/offer/brain.js', files = ['router', 'address', 'names', 'doors', 'offer'].map(n => `next/${n}.js`).concat(F), J = f => JSON.parse(readFileSync(join(here, 'pack', f))), dirs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
const kit = edit => { const d = mkdtempSync(join(tmpdir(), 'judge-')); dirs.push(d); for(const f of files){ mkdirSync(join(d, dirname(f)), {recursive:true}); cpSync(join(here, f), join(d, f)) } if(edit){ const [f, a, b] = edit, s = readFileSync(join(d, f), 'utf8'); if(s.split(a).length !== 2) throw new Error('not found once: ' + a); writeFileSync(join(d, f), s.replace(a, () => b)) } const [R, A, N, D, O, B] = files.map(f => need(join(d, f))); return {R, A, N, D, O, B} };
const P = [['Fresh Meat Market', '86 Shaftesbury Road, London,\nN19 4QR'], ['Tesco Express - Archway', '20 Upper Street, London, N1 0PQ'], ["Sam's Chicken (Holloway)", '10 Muswell Hill Broadway, London, N10 3RT']];
const cards = Array.from({length:15}, (_, i) => { const [a, b] = P[i % 3], m = 8 + i % 25; return {at:'2026-12-22T12:00:00Z', card:`HOXTON\nT9 Delivery\n£${(3 + i % 9 + .25).toFixed(2)}\n• ${m} min (${(m / 9).toFixed(1)} mi) total\n${a}\n${b}\nte\nConfirm`} });
const timed = n => Array.from({length:n}, (_, i) => ({at:'2026-12-22T12:' + String(i).padStart(2, '0'), uber:10, mi:2, orders:1, pred:{to:3, ride:8, wait:3, k:1.1}, real:24 + i % 3})), try1 = (edit, n = 45, more = {}) => judge(kit(), kit(edit), {cards, timed:timed(n), waits:{}, rules:{}, ...more}, J, {limit:{...LIMIT, cards:15}}), held = (r, w) => !r.pass && r.out.some(x => !x[0] && w.test(x[1]));
try{
  ok(try1().pass, 'nothing changed: passes');
  ok(!try1(null, 45, {cards:cards.slice(0, 5)}).pass, 'too few saved offers: held');
  ok(held(try1(['next/offer.js', 'perHour:12,', 'perHour:9,']), /RULES/), 'a lower hourly rate: held');
  ok(held(try1([F, 'B.BUSY_SKIP = true', 'B.BUSY_SKIP = false']), /BUSY_SKIP/), 'the busy rule for big blocks switched off: held');
  ok(held(try1(['next/offer.js', "O.read = ", "O.read = () => ({pickups:[], drop:'', orders:1}); O.read0 = "]), /answer before/), 'it stops reading offers: held');
  const slower = ['next/offer.js', 'end:1.5,', 'end:4,'], quicker = ['next/offer.js', 'end:1.5,', 'end:0,'];
  ok(held(try1(slower, 25), /timed jobs/), 'a new time guess with 25 timed jobs: held');
  ok(!try1(slower).out.some(x => !x[0] && /usual error|timed jobs/.test(x[1])), 'with 45, and closer in both halves: the time check passes'); ok(held(try1(quicker), /usual error/), 'and further out: held');
  ok(data('x [{"judge":{"cards":[{"card":"a\\nb"}]}}] y').cards[0].card === 'a\nb' && data(JSON.stringify({result:'x [{"judge":{"cards":[]}}] y'})).cards.length === 0, 'reads the saved query result, wrapped or not');
}finally{ dirs.forEach(d => rmSync(d, {recursive:true, force:true})) }
process.exit(fails ? 1 : 0);
