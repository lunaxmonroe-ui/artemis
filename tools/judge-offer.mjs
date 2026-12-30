// The Judge: may this offer checker go live without asking Luna? node tools/judge-offer.mjs <saved query result> [old commit]. Exit code 0 = PASS. Anything else: don't put it live.
// The file is the result of the query in docs/agents/README.md. It holds her offers: keep it in the scratch folder, never in this public repo. Only counts and dates are printed, so the output can go in the run log.
// Old = the version the live function loads now (the commit in server.ts), unless one is given. Both sides use today's maps, so only the code differs
import {createRequire} from 'node:module'; import {readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync} from 'node:fs'; import {execFileSync, execFile} from 'node:child_process'; import {tmpdir, availableParallelism} from 'node:os'; import {join, dirname} from 'node:path'; import {fileURLToPath} from 'node:url';
const here = join(dirname(fileURLToPath(import.meta.url)), '..'), need = createRequire(import.meta.url), git = (...a) => execFileSync('git', ['-C', here, ...a], {encoding:'utf8', maxBuffer:1e8}), F = 'supabase/functions/offer/', read = f => readFileSync(join(here, f), 'utf8');
export const LIMIT = {flips:0.03, timed:40, cards:200}; // most answers that may change, fewest timed jobs before a time guess may change, fewest saved offers for a fair test
export const data = s => { try{ const v = JSON.parse(s); if(typeof v.result === 'string') s = v.result; else return v.judge || v[0]?.judge || v }catch(e){ /* the tool's own wrapper isn't there */ } const a = s.indexOf('[{"judge"'), b = s.lastIndexOf('}]'); if(a < 0 || b < a) throw new Error('no judge data in the file'); return JSON.parse(s.slice(a, b + 2))[0].judge };
const med = L => { const s = [...L].sort((a, b) => a - b), h = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[h] : (s[h-1] + s[h]) / 2 };
// only with her yes: the pay rules, the zone, and what makes an Accept, a Skip or a "Your call"
const HERS = {O:['RULES', 'LIMITS', 'ZONE', 'AREAS', 'SPEED', 'CLOSE', 'WORTH', 'LATE', 'SAME', 'EXTRA', 'DOUBLE', 'clean', 'inZone', 'zoneOf', 'minutes', 'riding', 'spare', 'homeward', 'decide'], B:['BLOCK_PAY', 'BUSY_SKIP', 'BUSY', 'BUSY_MIN', 'NEAR_HOME', 'heavy', 'rush', 'joint', 'areaZone', 'homeSay', 'toHome', 'home']};
const src = v => typeof v === 'function' ? v.toString() : JSON.stringify(v);

// every offer she ever scanned, answered by both. From three places, as where she stood isn't kept
export const run = (L, D, J) => { L.B.load(L, J('offer/base.json')); const res = [], groups = new Map(); D.cards.forEach((c, i) => { const o = L.B.areaOf(L, c.card) || ''; groups.set(o, [...(groups.get(o) || []), i]) }); // one postcode area at a time: loading its map is the slow part
    for(const [o, L1] of groups){ if(o) try{ L.B.setArea(L, o, J(`offer/a_${o}.json`)); L.B.setFlats(o, J(`offer/f_${o}.json`)) }catch(e){ /* no map there */ }
      for(const i of L1) res[i] = [{lat:51.5549, lon:-.1207}, {lat:51.5342, lon:-.1057}, null].map(me => { try{ return L.B.answer(L, {text:D.cards[i].card, me, waits:D.waits, rules:D.rules, now:new Date(D.cards[i].at), ms:L.O.SPEED, ready:true, doors:[], jobs:[]}) }catch(e){ return {crash:e.message} } }) }
    return res };

export function judge(was, now, D, J, {limit = LIMIT, answers} = {}){ const out = [], fail = (c, m) => { out.push([!!c, m]); return c };
  const moved = Object.entries(HERS).flatMap(([k, L]) => L.filter(n => src(was[k][n]) !== src(now[k][n])).map(n => k + '.' + n)); fail(!moved.length, moved.length ? 'needs Luna’s yes, her rules changed: ' + moved.join(', ') : 'her pay rules, zone and what counts as Accept or Skip are untouched');
  // the time guess, on jobs really ridden: closer on the older half and on the newer half, so it isn't a fluke
  const T = (D.timed || []).filter(t => t.real > 0 && t.pred).sort((a, b) => a.at < b.at ? -1 : 1), g = (L, t) => { const p = t.pred, r = L.O.predict({ride1:p.to == null ? null : p.to * 60, wait:p.wait * 60, ride2:p.to == null ? null : p.ride * 60, mi:t.mi, orders:t.orders || 1, extra:!!t.extra, uber:t.uber, k:p.k}); return r ? r.min : null };
  const pairs = T.map(t => [g(was, t), g(now, t), t.real]), timing = src(was.O.predict) !== src(now.O.predict) || src(was.O.REAL) !== src(now.O.REAL) || src(was.O.learnK) !== src(now.O.learnK) || src(was.B.waitReal) !== src(now.B.waitReal) || pairs.some(p => p[0] !== p[1]);
  if(timing){ const err = (L, i) => med(L.filter(p => p[i] != null).map(p => Math.abs(p[2] - p[i]) / p[2])), h = pairs.length >> 1, halves = [pairs.slice(0, h), pairs.slice(h)], pc = v => Math.round(v * 100) + '%';
    if(fail(pairs.length >= limit.timed, `the time guess changed: ${pairs.length} timed jobs to test it on, ${limit.timed} needed`)) fail(pairs.every(p => (p[0] == null) === (p[1] == null)) && halves.every(L => err(L, 1) < err(L, 0)), 'usual error ' + halves.map((L, i) => `${i ? 'newer' : 'older'} half ${pc(err(L, 0))} to ${pc(err(L, 1))}`).join(', ') + ': must be lower in both') }
  else out.push([true, 'the time guess is the same']);
  const [a, b] = answers || [run(was, D, J), run(now, D, J)], word = x => x.crash ? 'crash' : x.ok ? 'go' : x.code === 'call' ? 'call' : x.ok === false ? 'skip' : 'check', seen = x => [x.pay, x.uber_min, x.mi, x.orders, x.extra, x.pickup?.all, x.drop?.text].map(v => JSON.stringify(v ?? null)).join();
  let crash = 0, lost = 0, gained = 0, flips = 0, rules = 0, said = 0; const when = [];
  D.cards.forEach((c, i) => { let k = ''; a[i].forEach((x, j) => { const y = b[i][j], p = word(x), q = word(y); if(q === 'crash') k = 'crash'; else if(p !== q && !k) k = q === 'check' ? 'lost' : p === 'check' || p === 'crash' ? 'gained' : seen(x) === seen(y) && !timing ? 'rules' : 'flips'; else if(!k && x.say !== y.say) k = 'said' });
    if(k === 'crash') crash++; else if(k === 'lost') lost++; else if(k === 'gained') gained++; else if(k === 'rules') rules++; else if(k === 'flips') flips++; else if(k === 'said') said++; if(k) when.push(`${c.at.slice(0, 19)} ${k}`) });
  const n = D.cards.length; fail(n >= limit.cards, `${n} saved offers to test on, ${limit.cards} needed`); fail(!crash, `${crash} crash`); fail(!lost, `${lost} it could answer before and now can't`); fail(!rules, `${rules} read the same but judged differently`); fail(flips <= n * limit.flips, `${flips} changed answer because of the reading or the time, ${Math.floor(n * limit.flips)} at most`);
  return {pass:out.every(x => x[0]), out, when, gained, said, n} }

const need1 = d => ({R:need(join(d, 'next/router.js')), A:need(join(d, 'next/address.js')), N:need(join(d, 'next/names.js')), D:need(join(d, 'next/doors.js')), O:need(join(d, 'next/offer.js')), B:need(join(d, F + 'brain.js'))}), pack = f => JSON.parse(readFileSync(join(here, 'pack', f)));
const main = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if(main && process.argv[2] === '--part'){ const [, , , d, file, out, k, of] = process.argv, D = data(readFileSync(file, 'utf8')); D.cards = D.cards.filter((_, i) => i % of === +k); writeFileSync(out, JSON.stringify(run(need1(d), D, pack))) } // one share of the offers, answered by one version
else if(main){ let code = 1; const dir = mkdtempSync(join(tmpdir(), 'judge-'));
  try{ const D = data(readFileSync(process.argv[2], 'utf8')), pins = [...new Set(read(F + 'server.ts').match(/[0-9a-f]{40}/g))], OLD = process.argv[3] || pins[0]; if(!process.argv[3] && pins.length !== 1) throw new Error('server.ts loads more than one version');
    const strip = s => s.replace(/[0-9a-f]{40}/g, '#'), top = read(F + 'index.ts').match(/[0-9a-f]{40}/)[0], same = strip(git('show', top + ':' + F + 'server.ts')) === strip(read(F + 'server.ts'));
    for(const f of git('ls-tree', '-r', '--name-only', OLD, 'next/', F).split('\n').filter(f => /^next\/[^/]+\.js$|brain\.js$/.test(f))){ mkdirSync(join(dir, dirname(f)), {recursive:true}); writeFileSync(join(dir, f), git('show', OLD + ':' + f)) }
    const N = Math.max(1, Math.min(4, availableParallelism() >> 1)), part = (d, k) => new Promise((yes, no) => { const out = join(dir, `${d === here ? 'new' : 'old'}${k}.json`); execFile(process.execPath, [fileURLToPath(import.meta.url), '--part', d, process.argv[2], out, k, N], e => e ? no(e) : yes(JSON.parse(readFileSync(out, 'utf8')))) });
    const got = await Promise.all([dir, here].flatMap(d => Array.from({length:N}, (_, k) => part(d, k)))), join1 = P => D.cards.map((_, i) => P[i % N][Math.floor(i / N)]);
    const r = judge(need1(dir), need1(here), D, pack, {answers:[join1(got.slice(0, N)), join1(got.slice(N))]}); r.out.unshift([same, same ? 'server.ts only differs in the version it loads' : 'needs Luna’s yes: server.ts itself changed']);
    console.log('Live now: ' + OLD.slice(0, 7)); r.out.forEach(([c, m]) => console.log((c ? 'ok   ' : 'FAIL ') + m)); console.log(`     ${r.gained} of ${r.n} newly answered, ${r.said} only worded differently`); r.when.slice(0, 40).forEach(w => console.log('     ' + w));
    code = r.out.every(x => x[0]) ? 0 : 1; console.log(code ? 'HOLD: not live' : 'PASS') }
  catch(e){ console.log('HOLD: ' + e.message) }finally{ rmSync(dir, {recursive:true, force:true}) } process.exit(code) }
