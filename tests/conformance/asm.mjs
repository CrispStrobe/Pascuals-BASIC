// Tiny 6502 byte helpers for the conformance stubs (hand-assembled; no
// external assembler needed). All of this is generic 6502 code written for
// the harness, not taken from any ROM.
import { RESULT, DONE, READY_FLAG, GO_FLAG } from './machine.mjs';

const lo = a => a & 0xFF, hi = a => (a >> 8) & 0xFF;
export const LDA = v => [0xA9, v & 0xFF];
export const LDX = v => [0xA2, v & 0xFF];
export const LDY = v => [0xA0, v & 0xFF];
export const LDAa = a => [0xAD, lo(a), hi(a)];
export const STA = a => [0x8D, lo(a), hi(a)];
export const STX = a => [0x8E, lo(a), hi(a)];
export const STY = a => [0x8C, lo(a), hi(a)];
export const INC = a => [0xEE, lo(a), hi(a)];
export const JSR = a => [0x20, lo(a), hi(a)];
export const JMP = a => [0x4C, lo(a), hi(a)];
export const JMPI = a => [0x6C, lo(a), hi(a)];
export const SEI = [0x78], CLI = [0x58], CLC = [0x18], SEC = [0x38], RTS = [0x60], BRK = [0x00, 0xEA];
export const PHP = [0x08], PLA = [0x68], TSX = [0xBA];

// LDA #v / STA addr for every byte: sets RAM from inside the stub.
export const poke = (addr, bytes) => bytes.flatMap((v, i) => [...LDA(v), ...STA(addr + i)]);
// Copy n bytes from src to dst (unrolled).
export const copy = (src, dst, n) => Array.from({ length: n }, (_, i) => [...LDAa(src + i), ...STA(dst + i)]).flat();
// Load registers / carry and JSR.
export function call(addr, r = {}) {
  const b = [];
  if (r.A !== undefined) b.push(...LDA(r.A));
  if (r.X !== undefined) b.push(...LDX(r.X));
  if (r.Y !== undefined) b.push(...LDY(r.Y));
  if (r.C === 0) b.push(...CLC);
  if (r.C === 1) b.push(...SEC);
  b.push(...JSR(addr));
  return b;
}
// Store A, X, Y, P at addr..addr+3 (P via PHP/PLA, so A is stored first).
export const save = addr => [...PHP, ...STA(addr), ...STX(addr + 1), ...STY(addr + 2), ...PLA, ...STA(addr + 3)];
// Tell the host we are waiting, then spin until it writes GO_FLAG.
export const handshake = () => [...LDA(1), ...STA(READY_FLAG), 0xAD, lo(GO_FLAG), hi(GO_FLAG), 0xF0, 0xFB];
// Mark the scenario as finished and spin.
export const finish = base => { const b = [...LDA(0xA5), ...STA(DONE)]; return [...b, ...JMP(base + 0)]; };

// Builds the stub at `base`: [sei] [clear screen] pre, main call, save, post, done marker.
export function stub(base, { sei = false, clear = false, pre = [], main = null, post = [], ret = false }) {
  const b = [];
  if (sei) b.push(...SEI);
  if (clear) b.push(...call(0xFFD2, { A: 0x93 }));
  b.push(...pre);
  if (main) b.push(...main, ...save(RESULT), ...TSX, ...STX(RESULT + 4));
  b.push(...post);
  b.push(...LDA(0xA5), ...STA(DONE));
  if (ret) { b.push(...RTS); return b; }
  const loop = base + b.length;
  b.push(...JMP(loop));
  return b;
}

// Microsoft 6502 floating point, as documented for the C64 (Mapping the
// C64, FAC1 at $61-$66): 5-byte packed memory format and the unpacked FAC.
function split(x) {
  if (x === 0) return { exp: 0, m: [0, 0, 0, 0], neg: false };
  const neg = x < 0; let a = Math.abs(x); let e = 0;
  while (a >= 1) { a /= 2; e++; }
  while (a < 0.5) { a *= 2; e--; }
  let mant = Math.round(a * 2 ** 32);
  const m = [mant >>> 24 & 0xFF, mant >>> 16 & 0xFF, mant >>> 8 & 0xFF, mant & 0xFF];
  return { exp: e + 128, m, neg };
}
export const packed = x => { const s = split(x); return [s.exp, (s.m[0] & 0x7F) | (s.neg ? 0x80 : 0), s.m[1], s.m[2], s.m[3]]; };
export const fac = x => { const s = split(x); return [s.exp, ...s.m, s.neg ? 0xFF : 0x00]; };
// Stub code that puts x into FAC1 ($61-$66) and clears the rounding byte $70.
export const setFac = x => [...poke(0x61, fac(x)), ...poke(0x70, [0])];
