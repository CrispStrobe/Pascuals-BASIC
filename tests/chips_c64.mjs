// Minimal harness: boots the ROMs on the floooh/chips C64 core (Brickwright's
// bw-chips Wasm build), types into the KERNAL keyboard buffer and reads the
// screen. Used by test_bw_fixes.mjs.
//
//   BW_CHIPS=<dir holding bw-chips.mjs>  CHARGEN=<4 KB character ROM>
//   ROMDIR=<dir with basic_c64.bin + kernal_c64.bin>  (default: build/ or bin/)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function romDir() {
  if (process.env.ROMDIR) return process.env.ROMDIR;
  for (const d of ['build', 'bin']) if (fs.existsSync(path.join(ROOT, d, 'kernal_c64.bin'))) return path.join(ROOT, d);
  throw new Error('no ROMs: run ./build.sh or set ROMDIR');
}

let M = null;
async function core() {
  if (M) return M;
  if (!process.env.BW_CHIPS) throw new Error('set BW_CHIPS to the directory holding bw-chips.mjs');
  const { default: create } = await import(pathToFileURL(path.join(process.env.BW_CHIPS, 'bw-chips.mjs')).href);
  M = await create();
  return M;
}

const sc2a = c => { c &= 0x7F; return c === 0 ? '@' : c <= 26 ? String.fromCharCode(64 + c) : c < 64 ? String.fromCharCode(c) : '#'; };

export async function boot() {
  const M = await core();
  const dir = romDir();
  const put = f => { const b = fs.readFileSync(f); const p = M._malloc(b.length); M.HEAPU8.set(b, p); return [p, b.length]; };
  if (!process.env.CHARGEN) throw new Error('set CHARGEN to a 4 KB character ROM');
  const h = M._bw_create(2, ...put(path.join(dir, 'kernal_c64.bin')), ...put(path.join(dir, 'basic_c64.bin')), ...put(process.env.CHARGEN), 44100);
  if (!h) throw new Error(M.UTF8ToString(M._bw_last_error()));
  const m = {
    h, M,
    frames(n) { for (let i = 0; i < n; i++) M._bw_exec(h, 20000); },
    peek: a => M._bw_mem_read(h, a),
    screen() {
      const rows = [];
      for (let r = 0; r < 25; r++) { let s = ''; for (let c = 0; c < 40; c++) s += sc2a(M._bw_mem_read(h, 0x0400 + r * 40 + c)); rows.push(s.replace(/ +$/, '')); }
      return rows;
    },
    text() { return m.screen().join('\n'); },
    // Type through the KERNAL keyboard buffer ($0277, count in $C6), at most
    // 10 characters at a time, waiting for the editor to drain it.
    type(str) {
      const codes = [...str.replace(/\n/g, '\r')].map(c => c.charCodeAt(0));
      while (codes.length) {
        for (let guard = 0; M._bw_mem_read(h, 0xC6) && guard < 500; guard++) m.frames(1);
        const chunk = codes.splice(0, 10);
        chunk.forEach((c, i) => M._bw_mem_write(h, 0x0277 + i, c));
        M._bw_mem_write(h, 0xC6, chunk.length);
        m.frames(2);
      }
      for (let guard = 0; M._bw_mem_read(h, 0xC6) && guard < 500; guard++) m.frames(1);
    },
    clear() { m.type('\x93'); m.frames(3); },
    // Waits until the last non-empty screen row is READY. (max `limit` frames).
    waitReady(limit = 3000) {
      for (let i = 0; i < limit; i += 5) {
        m.frames(5);
        const rows = m.screen().filter(r => r.trim());
        const last = rows[rows.length - 1] || '';
        if (last === 'READY.' && rows.length > 1) return true;
      }
      return false;
    },
    // NEW, type the program, RUN, wait for READY.; returns the screen text
    // after the RUN line.
    run(program, limit) {
      m.type('NEW\r'); m.waitReady(200);
      m.clear();
      for (const line of program.trim().split('\n')) m.type(line.trim() + '\r');
      m.clear();
      m.type('RUN\r');
      m.waitReady(limit);
      const rows = m.screen();
      const i = rows.findIndex(r => r === 'RUN');
      return rows.slice(i + 1).filter(r => r.trim()).join('\n');
    },
    joystick(mask1, mask2) { M._bw_joystick(h, mask1, mask2); },
    destroy() { M._bw_destroy(h); },
  };
  m.frames(150);
  return m;
}
