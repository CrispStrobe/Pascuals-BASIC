// C64 machine wrapper for the conformance harness, on the floooh/chips C64
// core (Brickwright's bw-chips Wasm build, env BW_CHIPS = its directory).
//
// One Emscripten module instance per ROM set: the machine is booted once,
// the whole Wasm heap is snapshotted, and every scenario starts from a copy
// of that snapshot, so scenarios cannot leak state into each other.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RESULT = 0xC800;      // A, X, Y, P, S stored by the stub epilogue
export const DONE = 0xC8FF;        // $A5 once the stub has finished
export const READY_FLAG = 0xC8F0;  // stub -> host: waiting for the host
export const GO_FLAG = 0xC8F1;     // host -> stub: carry on
export const STUB = 0xC000;

// Snapshot layout of bw_dev_state (see bw-chips.c).
export const DEV = {
  vic: r => r - 0xD000,            // $D000..$D02E -> 0..46
  cpuPort: 48,
  vicBank: 49,
  cia1: { PA: 50, DDRA: 51, PB: 52, DDRB: 53, TALO: 54, TAHI: 55, TBLO: 56, TBHI: 57, CRA: 58, CRB: 59, IMR: 60 },
  cia2: { PA: 61, DDRA: 62, PB: 63, DDRB: 64, TALO: 65, TAHI: 66, TBLO: 67, TBHI: 68, CRA: 69, CRB: 70, IMR: 71 },
  sidVolume: 92,
};

async function loadCore() {
  const dir = process.env.BW_CHIPS;
  const { default: create } = await import(pathToFileURL(path.join(dir, 'bw-chips.mjs')).href);
  return create();
}

// roms: { kernal, basic, chargen } file paths
export async function bootMachine(roms, bootFrames = 200) {
  const M = await loadCore();
  const put = f => { const b = fs.readFileSync(f); const p = M._malloc(b.length); M.HEAPU8.set(b, p); return [p, b.length]; };
  const h = M._bw_create(2, ...put(roms.kernal), ...put(roms.basic), ...put(roms.chargen), 44100);
  if (!h) throw new Error(M.UTF8ToString(M._bw_last_error()));
  const devBuf = M._malloc(96);
  for (let i = 0; i < bootFrames; i++) M._bw_exec(h, 20000);
  const snap = M.HEAPU8.slice();
  const m = {
    M, h,
    restore() {
      if (M.HEAPU8.length !== snap.length) throw new Error('Wasm heap grew; cannot restore snapshot');
      M.HEAPU8.set(snap);
    },
    frames(n = 1) { for (let i = 0; i < n; i++) M._bw_exec(h, 20000); },
    peek: a => M._bw_mem_read(h, a),
    peekw: a => M._bw_mem_read(h, a) | (M._bw_mem_read(h, a + 1) << 8),
    poke(a, bytes) { (Array.isArray(bytes) ? bytes : [bytes]).forEach((v, i) => M._bw_mem_write(h, a + i, v & 0xFF)); },
    range: (a, n) => Array.from({ length: n }, (_, i) => M._bw_mem_read(h, a + i)),
    // Screen RAM ($0400 + n bytes). The blinking cursor inverts the character
    // under it at a random phase, so that cell is returned with bit 7 clear
    // (cursor position: line pointer $D1/$D2 + column $D3).
    screen(n = 1000) {
      const scr = m.range(0x0400, n);
      const at = m.peekw(0xD1) + m.peek(0xD3) - 0x0400;
      if (at >= 0 && at < n) scr[at] &= 0x7F;
      return scr;
    },
    dev() { M._bw_dev_state(h, devBuf, 96); return Array.from(M.HEAPU8.subarray(devBuf, devBuf + 96)); },
    reg: i => M._bw_cpu_reg(h, i),
    keyDown(k) { M._bw_key_down(h, k); },
    keyUp(k) { M._bw_key_up(h, k); },
    restoreKey(down) { M._bw_c64_restore(h, down ? 1 : 0); },
    // Type through the KERNAL keyboard buffer ($0277, count at $C6).
    type(str) {
      const codes = [...str.replace(/\n/g, '\r')].map(c => c.charCodeAt(0));
      while (codes.length) {
        for (let g = 0; m.peek(0xC6) && g < 500; g++) m.frames(1);
        const chunk = codes.splice(0, 10);
        m.poke(0x0277, chunk);
        m.poke(0xC6, chunk.length);
        m.frames(2);
      }
      for (let g = 0; m.peek(0xC6) && g < 500; g++) m.frames(1);
    },
    sys(addr) { M._bw_c64_basic_sys(h, addr); },
    // Runs frames until pred() holds; returns true, or false after `limit` frames.
    until(pred, limit = 300) {
      for (let i = 0; i < limit; i++) { if (pred()) return true; m.frames(1); }
      return pred();
    },
  };
  return m;
}
