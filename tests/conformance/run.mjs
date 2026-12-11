// Differential conformance harness: runs every scenario of scenarios.mjs on
// the original Commodore ROMs and on this project's ROMs (both on the
// floooh/chips C64 core) and compares only the documented outputs.
//
//   C64_REAL_ROMS=<dir with the original KERNAL/BASIC/character ROM images>
//   BW_CHIPS=<dir holding bw-chips.mjs>
//   ROMDIR=<dir with kernal_c64.bin + basic_c64.bin>   (default: build/ or bin/)
//   node tests/conformance/run.mjs [--report] [--strict] [filter]
//
// --report rewrites docs/CONFORMANCE.md. --strict exits 1 if anything differs.
// Without C64_REAL_ROMS or BW_CHIPS the harness prints "skip" and exits 0.
// The original ROMs are only read at run time; nothing from them is stored
// in this repository (the report holds observed behaviour, not ROM content).
import fs from 'node:fs';
import path from 'node:path';
import { bootMachine, RESULT, DONE, STUB } from './machine.mjs';
import { stub } from './asm.mjs';
import { scenarios, KERNAL_ENTRIES } from './scenarios.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const args = process.argv.slice(2);
const REPORT = args.includes('--report');
const STRICT = args.includes('--strict');
const filter = args.find(a => !a.startsWith('--')) || '';

if (!process.env.C64_REAL_ROMS || !process.env.BW_CHIPS) {
  console.log('skip: set C64_REAL_ROMS (directory with the original C64 ROM images) and BW_CHIPS (directory with bw-chips.mjs)');
  process.exit(0);
}

function realRoms(dir) {
  const files = fs.readdirSync(dir);
  const pick = re => { const f = files.find(n => re.test(n)); if (!f) throw new Error(`no ${re} in ${dir}`); return path.join(dir, f); };
  return { kernal: pick(/kernal/i), basic: pick(/basic/i), chargen: pick(/char/i) };
}
function openRoms() {
  let dir = process.env.ROMDIR;
  if (!dir) for (const d of ['build', 'bin']) if (fs.existsSync(path.join(ROOT, d, 'kernal_c64.bin'))) { dir = path.join(ROOT, d); break; }
  if (!dir) throw new Error('no ROMs: run ./build.sh or set ROMDIR');
  return { dir, kernal: path.join(dir, 'kernal_c64.bin'), basic: path.join(dir, 'basic_c64.bin'), chargen: path.join(ROOT, 'bin', 'chargen.bin') };
}
// Labels of the open ROM build (to find BASIC routines that are not at their documented address).
function openLabels(dir) {
  const lst = path.join(dir, 'rom_listado.txt');
  const out = {};
  if (!fs.existsSync(lst)) return out;
  for (const ln of fs.readFileSync(lst, 'latin1').split('\n')) {
    const m = /^00([0-9A-F]{4})r?\s+\d\s+(?:[0-9A-F]{2}\s)*\s*([A-Za-z_][A-Za-z0-9_]*):/.exec(ln);
    if (m && !(m[2] in out)) out[m[2]] = parseInt(m[1], 16);
  }
  return out;
}

const hex = (v, w = 2) => '$' + v.toString(16).toUpperCase().padStart(w, '0');
const sc2a = c => { const r = c & 0x80 ? '~' : ''; c &= 0x7F; return r + (c === 0 ? '@' : c <= 26 ? String.fromCharCode(64 + c) : c < 64 ? String.fromCharCode(c) : c === 0x60 ? ' ' : '#'); };
const rowText = (scr, r) => scr.slice(r * 40, r * 40 + 40).map(c => { const t = sc2a(c); return t.length > 1 ? t[1].toLowerCase() : t; }).join('').replace(/ +$/, '');

function runOn(m, sc, addr) {
  m.restore();
  const st = { extra: {}, boot: m.boot };
  if (sc.data) for (const [a, bytes] of Object.entries(sc.data({ boot: m.boot }))) m.poke(+a, bytes);
  if (sc.stub) {
    const s = { ...sc.stub, main: typeof sc.stub.main === 'function' ? sc.stub.main(addr) : sc.stub.main };
    m.poke(STUB, stub(STUB, s));
    m.sys(STUB);
  }
  if (sc.host) sc.host(m, st);
  else if (sc.basic) sc.basic(m, st);
  else m.until(() => m.peek(DONE) === 0xA5, sc.limit || 150);
  const ram = m.range(0, 0x10000);
  st.done = ram[DONE] === 0xA5;
  st.regs = { A: ram[RESULT], X: ram[RESULT + 1], Y: ram[RESULT + 2], P: ram[RESULT + 3], S: ram[RESULT + 4] };
  st.ram = a => ram[a & 0xFFFF];
  st.range = (a, n) => ram.slice(a, a + n);
  st.screen = m.screen();
  st.colour = m.range(0xD800, 1000).map(v => v & 0x0F);
  st.dev = m.dev();
  return st;
}

function compare(sc, a, b) {
  return sc.checks.map(ch => {
    const va = ch.get(a), vb = ch.get(b);
    const same = JSON.stringify(va) === JSON.stringify(vb);
    let detail = '';
    if (!same) {
      if (ch.kind === 'screen') {
        const rows = [];
        for (let r = 0; r < Math.ceil(va.length / 40) && rows.length < 3; r++) {
          const ta = rowText(va, r), tb = rowText(vb, r);
          if (JSON.stringify(va.slice(r * 40, r * 40 + 40)) !== JSON.stringify(vb.slice(r * 40, r * 40 + 40))) rows.push(`row ${r}: real "${ta}" / open "${tb}"`);
        }
        detail = rows.join('; ');
      } else if (ch.kind === 'colour') {
        detail = `${va.filter((v, i) => v !== vb[i]).length} cells differ`;
      } else {
        const f = ch.fmt || (v => JSON.stringify(v));
        detail = `real ${f(va)} / open ${f(vb)}`;
      }
    }
    return { label: ch.label, same, detail };
  });
}

// ---- run ------------------------------------------------------------------
const real = realRoms(process.env.C64_REAL_ROMS);
const own = openRoms();
const labels = openLabels(own.dir);
const t0 = Date.now();
const boot = async roms => { const m = await bootMachine(roms); m.restore(); m.boot = m.range(0, 0x10000); return m; };
const mReal = await boot(real);
const mOpen = await boot(own);

const results = [];
for (const sc of scenarios) {
  const id = `${sc.entry}: ${sc.name}`;
  if (filter && !id.toLowerCase().includes(filter.toLowerCase())) continue;
  const a = runOn(mReal, sc, sc.addr);
  const b = runOn(mOpen, sc, sc.addr);
  const checks = compare(sc, a, b);
  const res = { sc, checks, ok: checks.every(c => c.same) };
  if (!res.ok && sc.basicEntry && labels[sc.label] !== undefined && labels[sc.label] !== sc.addr) {
    const alt = compare(sc, a, runOn(mOpen, sc, labels[sc.label]));
    res.alt = { addr: labels[sc.label], ok: alt.every(c => c.same), fails: alt.filter(c => !c.same).map(c => c.label) };
  }
  results.push(res);
  if (sc.notTestable) { res.nt = true; console.log(`n/t  ${id} (${checks.filter(c => !c.same).map(c => `${c.label}: ${c.detail}`).join('; ') || 'same'})`); continue; }
  console.log(`${res.ok ? 'same' : 'DIFF'} ${id}${res.ok ? '' : '\n     ' + checks.filter(c => !c.same).map(c => `${c.label}: ${c.detail}`).join('\n     ')}${res.alt ? `\n     (open ROM's ${sc.label} at ${hex(res.alt.addr, 4)}: ${res.alt.ok ? 'all checks match' : 'still differs: ' + res.alt.fails.join(', ')})` : ''}`);
}

// ---- per-entry verdicts -----------------------------------------------------
const entries = new Map();
for (const r of results) {
  if (!entries.has(r.sc.entry)) entries.set(r.sc.entry, { entry: r.sc.entry, addr: r.sc.addr, results: [] });
  entries.get(r.sc.entry).results.push(r);
}
for (const e of entries.values()) {
  const all = e.results.filter(r => !r.nt).flatMap(r => r.checks);
  e.match = all.filter(c => c.same).length; e.total = all.length;
  e.verdict = !e.total ? 'not testable' : e.match === e.total ? 'pass' : e.match === 0 ? 'fail' : 'partial';
  // A BASIC routine that is not at its documented address fails whatever
  // single outputs happen to agree: a program calling that address breaks.
  if (e.results.some(r => r.alt)) e.verdict = 'fail';
}
const listAll = [...entries.values()];
const list = listAll.filter(e => e.total);
const score = list.reduce((s, e) => s + (e.verdict === 'pass' ? 1 : e.verdict === 'partial' ? 0.5 : 0), 0);
const count = v => list.filter(e => e.verdict === v).length;
const nt = listAll.length - list.length;
const summary = `${score} / ${list.length} (${(100 * score / Math.max(1, list.length)).toFixed(1)}%): ${count('pass')} pass, ${count('partial')} partial, ${count('fail')} fail${nt ? `; ${nt} not testable (not scored)` : ''}`;
console.log(`\nscore ${summary}  [${((Date.now() - t0) / 1000).toFixed(0)} s]`);

// Entry points that are not exercised at all, and why (nothing is dropped silently).
const NOT_TESTABLE = [
  ['LOAD/SAVE/VERIFY data transfer (disk, tape)', 'No 1541 drive and no datasette are emulated in this harness; only the documented error/status behaviour with no device present (and the tape PRESS PLAY prompt) is compared.'],
  ['ACPTR/CIOUT/TKSA/SECOND with a device answering', 'Needs a serial-bus device; only the documented ST status with no device present is compared.'],
  ['RS-232 (device 2) paths of OPEN/CHKIN/CHKOUT/GETIN/READST', 'Not implemented by this KERNAL (see README) and not exercised.'],
  ['Other BASIC ROM routines (e.g. LOG $B9EA, EXP $BFED, SQR $BF71, NEGOP $BFB4, SNGFLT $B3A2, FADDT/FMULTT, STRLIT/GETSPA, LINGET, the INPUT/PRINT internals)', 'Not at their C64 addresses in this ROM (both ROMs are full; each entry costs a JMP of 3-8 bytes) and not exercised. The routines scored above are; they were chosen by how often real programs call them (asm6502 and c64-basic corpora).'],
  ['Tape internals ($F76A, $F7EA, $F84A, $F867 ...) and the serial-bus internals', 'This KERNAL\'s tape and IEC code is its own (only LOAD/SAVE/VERIFY and the jump table behave as documented); not exercised.'],
];

if (REPORT) {
  if (filter) { console.error('--report needs the full run (no filter)'); process.exit(2); }
  const esc = s => String(s).replace(/\|/g, '\\|');
  const kernalOrder = Object.keys(KERNAL_ENTRIES);
  const L = [];
  L.push('# KERNAL / BASIC conformance report', '');
  L.push('Generated by `node tests/conformance/run.mjs --report` (do not edit by hand).', '');
  L.push('Each scenario calls a documented KERNAL jump-table entry, BASIC ROM entry point or RAM vector from a small machine-code stub (or types a BASIC line), on the original Commodore ROMs (KERNAL 901227-03, BASIC 901226-01) and on this project\'s ROMs, both on the floooh/chips C64 core (PAL). Only the outputs that the *Commodore 64 Programmer\'s Reference Guide* (PRG) or *Mapping the Commodore 64* document for that entry are compared; the "Compared" column of each scenario says which and why. The original ROMs are read at run time from `C64_REAL_ROMS` and nothing from them is stored here: this report records observed behaviour only.', '');
  L.push('Verdict per entry: **pass** = every compared output matches in every scenario, **fail** = none matches (or, for a BASIC routine, it is not at its documented address), **partial** otherwise. Score: pass = 1, partial = 0.5, fail = 0. A scenario marked *not testable* is still run and its outcome listed, but it is not scored (the reason is given); an entry with only such scenarios is not scored.', '');
  L.push(`**Score: ${summary}.**`, '');
  L.push('| Entry | Address | Result | Matching checks | Differences |', '|---|---|---|---|---|');
  const sorted = [...listAll].sort((a, b) => {
    const ka = kernalOrder.indexOf(a.entry), kb = kernalOrder.indexOf(b.entry);
    return (ka < 0 ? 1000 : ka) - (kb < 0 ? 1000 : kb);
  });
  for (const e of sorted) {
    const diffs = e.results.filter(r => !r.nt).flatMap(r => r.checks.filter(c => !c.same).map(c => `${r.sc.name}: ${c.label}`));
    const ntr = e.results.filter(r => r.nt);
    if (ntr.length) diffs.push(...ntr.map(r => `${r.sc.name}: not testable (see below)`));
    const alt = e.results.find(r => r.alt);
    let note = diffs.length ? diffs.slice(0, 4).join('; ') + (diffs.length > 4 ? `; +${diffs.length - 4} more` : '') : '';
    if (alt) note = `not at the documented address; the routine at ${hex(alt.alt.addr, 4)} in this build ${alt.alt.ok ? 'behaves the same' : 'still differs'}. ` + note;
    L.push(`| ${esc(e.entry)} | ${hex(e.addr, 4)} | ${e.verdict} | ${e.total ? `${e.match}/${e.total}` : '-'} | ${esc(note)} |`);
  }
  L.push('', '## Not exercised', '', '| Area | Reason |', '|---|---|');
  for (const [a, r] of NOT_TESTABLE) L.push(`| ${a} | ${r} |`);
  L.push('', '## Scenarios', '');
  for (const e of sorted) {
    L.push(`### ${e.entry} (${hex(e.addr, 4)}): ${e.verdict}`, '');
    for (const r of e.results) {
      L.push(`- **${r.sc.name}**: ${r.nt ? 'not testable' : r.ok ? 'same' : 'differs'}. Compared: ${r.sc.why}`);
      if (r.nt) L.push(`  - not testable: ${r.sc.notTestable}`);
      for (const c of r.checks.filter(c => !c.same)) L.push(`  - ${c.label}: ${c.detail}`);
      if (r.alt) L.push(`  - this build's ${r.sc.label} at ${hex(r.alt.addr, 4)}: ${r.alt.ok ? 'all compared outputs match' : 'differs in ' + r.alt.fails.join(', ')}`);
    }
    L.push('');
  }
  fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'CONFORMANCE.md'), L.join('\n'));
  console.log('wrote docs/CONFORMANCE.md');
}
process.exit(STRICT && list.some(e => e.verdict !== 'pass') ? 1 : 0);
