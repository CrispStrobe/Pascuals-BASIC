// Conformance scenarios: one or more per documented KERNAL jump-table entry
// and per commonly called BASIC ROM entry point / RAM vector.
//
// Every scenario says, in `why`, which outputs are compared and where that
// behaviour is documented (PRG = Commodore 64 Programmer's Reference Guide,
// chapter 5 "BASIC to machine language" / KERNAL entries; Mapping = Mapping
// the Commodore 64, S. Leemon). Only those outputs are compared; everything
// else (internal scratch locations, timing, ROM addresses of internals) is
// free to differ. The scenarios describe behaviour only: no ROM bytes and no
// ROM code are reproduced here.
import { DEV, READY_FLAG, GO_FLAG, DONE, RESULT } from './machine.mjs';
import { LDA, STA, LDAa, JSR, JMP, JMPI, INC, STX, SEI, CLI, BRK, RTS, poke, copy, call, save, handshake, packed, fac, setFac } from './asm.mjs';

const OUT = 0xC810;     // extra outputs written by `post` code
const DATA = 0xC900;    // scenario data (file names, float constants, tables)
const HOOK = 0xCC00;    // hook routines for vector tests

// KERNAL jump table
const K = {
  CINT: 0xFF81, IOINIT: 0xFF84, RAMTAS: 0xFF87, RESTOR: 0xFF8A, VECTOR: 0xFF8D, SETMSG: 0xFF90,
  SECOND: 0xFF93, TKSA: 0xFF96, MEMTOP: 0xFF99, MEMBOT: 0xFF9C, SCNKEY: 0xFF9F, SETTMO: 0xFFA2,
  ACPTR: 0xFFA5, CIOUT: 0xFFA8, UNTLK: 0xFFAB, UNLSN: 0xFFAE, LISTEN: 0xFFB1, TALK: 0xFFB4,
  READST: 0xFFB7, SETLFS: 0xFFBA, SETNAM: 0xFFBD, OPEN: 0xFFC0, CLOSE: 0xFFC3, CHKIN: 0xFFC6,
  CHKOUT: 0xFFC9, CLRCHN: 0xFFCC, CHRIN: 0xFFCF, CHROUT: 0xFFD2, LOAD: 0xFFD5, SAVE: 0xFFD8,
  SETTIM: 0xFFDB, RDTIM: 0xFFDE, STOP: 0xFFE1, GETIN: 0xFFE4, CLALL: 0xFFE7, UDTIM: 0xFFEA,
  SCREEN: 0xFFED, PLOT: 0xFFF0, IOBASE: 0xFFF3,
};
export const KERNAL_ENTRIES = K;

// ---- check constructors ----------------------------------------------------
const hex = (v, w = 2) => '$' + v.toString(16).toUpperCase().padStart(w, '0');
const reg = r => ({ label: r, get: s => s.regs[r], fmt: hex });
const flag = f => ({ label: `${f} flag`, get: s => (s.regs.P >> { C: 0, Z: 1, I: 2, D: 3, V: 6, N: 7 }[f]) & 1 });
const mem = (a, n = 1, label) => ({ label: label || (n === 1 ? hex(a, 4) : `${hex(a, 4)}-${hex(a + n - 1, 4)}`), get: s => s.range(a, n), fmt: v => v.map(x => hex(x)).join(' ') });
const word = (a, label) => ({ label: label || `${hex(a, 4)}/${hex(a + 1, 4)}`, get: s => s.ram(a) | (s.ram(a + 1) << 8), fmt: v => hex(v, 4) });
const masked = (a, m, label) => ({ label: label || `${hex(a, 4)} & ${hex(m)}`, get: s => s.ram(a) & m, fmt: hex });
const dev = (i, m, label) => ({ label, get: s => s.dev[i] & m, fmt: hex });
const vic = (r, m, label) => dev(DEV.vic(r), m, label || `VIC ${hex(r, 4)}${m !== 0xFF ? ' & ' + hex(m) : ''}`);
const screen = (label = 'screen RAM $0400-$07E7') => ({ label, kind: 'screen', get: s => s.screen });
const colour = () => ({ label: 'colour RAM under printed characters', kind: 'colour', get: s => s.screen.map((c, i) => (c === 0x20 ? -1 : s.colour[i])) });
const bool = (label, fn) => ({ label, get: s => !!fn(s), fmt: v => (v ? 'yes' : 'no') });
const value = (label, fn, fmt) => ({ label, get: fn, fmt });
const facChecks = () => [mem(0x61, 5, 'FAC1 exponent+mantissa $61-$65'), masked(0x66, 0x80, 'FAC1 sign $66 bit 7')];
const FAC_WHY = 'Mapping: FAC1 is at $61 (exponent), $62-$65 (mantissa), $66 (sign, bit 7).';

// Common stub fragments
const setlfs = (lfn, dev_, sa) => call(K.SETLFS, { A: lfn, X: dev_, Y: sa });
const setnam = (len, addr = DATA) => call(K.SETNAM, { A: len, X: addr & 0xFF, Y: addr >> 8 });
const open = (lfn, dev_, sa, len = 0) => [...setlfs(lfn, dev_, sa), ...setnam(len), ...call(K.OPEN)];
const clearST = poke(0x90, [0]);
const saveTo = a => save(a);

// ---- scenarios -------------------------------------------------------------
export const scenarios = [];
const add = (entry, addr, sc) => scenarios.push({ entry, addr, ...sc });

// CINT ------------------------------------------------------------------------
add('CINT', K.CINT, {
  name: 'reinitialises VIC and screen editor',
  why: 'PRG: CINT initialises the VIC-II and the screen editor. Compared: border/background colours, $D011 (25 rows, screen on), $D016 (40 columns), $D018 (screen at $0400, upper-case set), sprites off, screen cleared, cursor at home ($D3/$D6), $0288 screen page = 4, $0286 text colour, $0289 keyboard buffer size = 10 (Mapping), and $02A6 PAL/NTSC flag (Mapping: set by the KERNAL at start-up, 1 = PAL; the emulated machine is PAL).',
  stub: { sei: true, pre: [...poke(0xD020, [2]), ...poke(0xD021, [5]), ...poke(0xD011, [0x13]), ...poke(0xD016, [0xC0]), ...poke(0xD018, [0x16]), ...poke(0xD015, [0xFF]),
    ...poke(0x0286, [7]), ...poke(0x0289, [3]), ...poke(0x02A6, [0x55]), ...poke(0x0400, [1, 2, 3]), ...poke(0xD3, [5]), ...poke(0xD6, [7])],
  main: call(K.CINT) },
  checks: [vic(0xD020, 0x0F, 'border $D020'), vic(0xD021, 0x0F, 'background $D021'), vic(0xD011, 0x7F), vic(0xD016, 0x1F), vic(0xD018, 0xFE), vic(0xD015, 0xFF),
    screen(), mem(0xD3, 1, 'cursor column $D3'), mem(0xD6, 1, 'cursor row $D6'), mem(0x0288, 1, 'screen page $0288'), masked(0x0286, 0x0F, 'text colour $0286'), mem(0x0289, 1, 'buffer size $0289'), mem(0x02A6, 1, 'PAL/NTSC $02A6')],
});

// IOINIT ----------------------------------------------------------------------
add('IOINIT', K.IOINIT, {
  name: 'initialises CIAs, SID and the CPU port',
  why: 'PRG: IOINIT initialises all I/O devices. Compared (Mapping, $DC00-$DD0F and $D418): CIA-1 port A/B directions ($FF/$00) and $DC00 = $7F; CIA-1 timer A latch (the 1/60 s jiffy interrupt; PAL machine) and its start bit; CIA-1 interrupt mask = timer A only; CIA-2 port A direction and the VIC bank bits (bank 0); SID volume 0; CPU port bits 0-2 = %111 (BASIC, KERNAL and I/O mapped).',
  stub: { sei: true, pre: [...poke(0xDC0E, [0]), ...poke(0xDC04, [0x34, 0x12]), ...poke(0xDC02, [0x0F]), ...poke(0xDC03, [0xF0]), ...poke(0xDD02, [0x00]), ...poke(0xD418, [0x0F]), ...poke(0xDC0D, [0x7F])],
    main: call(K.IOINIT) },
  checks: [dev(DEV.cia1.DDRA, 0xFF, 'CIA-1 DDRA'), dev(DEV.cia1.DDRB, 0xFF, 'CIA-1 DDRB'), dev(DEV.cia1.PA, 0xFF, 'CIA-1 PA ($DC00)'),
    value('CIA-1 timer A latch', s => s.dev[DEV.cia1.TALO] | (s.dev[DEV.cia1.TAHI] << 8), v => hex(v, 4)), dev(DEV.cia1.CRA, 0x01, 'CIA-1 CRA start bit'), dev(DEV.cia1.IMR, 0x1F, 'CIA-1 interrupt mask'),
    dev(DEV.cia2.DDRA, 0x3F, 'CIA-2 DDRA'), value('CIA-2 PA VIC bank bits', s => s.dev[DEV.cia2.PA] & s.dev[DEV.cia2.DDRA] & 0x03, hex),
    dev(DEV.sidVolume, 0x0F, 'SID volume'), dev(DEV.cpuPort, 0x07, 'CPU port bits 0-2')],
});
add('IOINIT', K.IOINIT, {
  name: 'serial bus lines idle',
  why: 'Mapping ($DD00): bits 3-5 drive the serial ATN/CLOCK/DATA outputs and bit 2 the RS-232 TXD line. After IOINIT the serial outputs must be released (ATN and DATA not asserted) so devices see an idle bus. Compared: CIA-2 port A output bits 3 (ATN out) and 5 (DATA out).',
  stub: { sei: true, pre: [...poke(0xDD00, [0x3F])], main: call(K.IOINIT) },
  checks: [value('CIA-2 PA ATN/DATA out bits', s => s.dev[DEV.cia2.PA] & s.dev[DEV.cia2.DDRA] & 0x28, hex)],
});

// RAMTAS ----------------------------------------------------------------------
add('RAMTAS', K.RAMTAS, {
  name: 'clears pages 0, 2, 3 and sets memory pointers',
  why: 'PRG: RAMTAS clears $0002-$0101 and $0200-$03FF, tests RAM, sets the bottom/top of memory pointers, allocates the cassette buffer and sets the screen base to $0400. Compared: MEMBOT $0281/2 and MEMTOP $0283/4, screen page $0288, cassette buffer pointer $B2/$B3 (= $033C), and whether zero page $02-$FF and $0200-$03FF are otherwise all zero.',
  stub: { sei: true, pre: [...poke(0x0200, [0x11]), ...poke(0x03FF, [0x22]), ...poke(0x0281, [0x44, 0x55, 0x66, 0x77])], main: call(K.RAMTAS) },
  checks: [word(0x0281, 'MEMBOT $0281/2'), word(0x0283, 'MEMTOP $0283/4'), mem(0x0288, 1, 'screen page $0288'), word(0xB2, 'tape buffer $B2/3'),
    bool('rest of $02-$FF zero', s => s.range(2, 254).every((v, i) => v === 0 || [0xB2, 0xB3].includes(i + 2))),
    bool('rest of $0200-$03FF zero', s => s.range(0x200, 0x200).every((v, i) => v === 0 || [0x281, 0x282, 0x283, 0x284, 0x288].includes(i + 0x200)))],
});

// RESTOR / VECTOR / RAM vectors ------------------------------------------------
const VNAMES = ['CINV (IRQ)', 'CBINV (BRK)', 'NMINV (NMI)', 'IOPEN', 'ICLOSE', 'ICHKIN', 'ICKOUT', 'ICLRCH', 'IBASIN (CHRIN)', 'IBSOUT (CHROUT)', 'ISTOP', 'IGETIN', 'ICLALL', 'USRCMD', 'ILOAD', 'ISAVE'];
add('RESTOR', K.RESTOR, {
  name: 'restores the $0314-$0333 vectors',
  why: 'PRG: RESTOR restores the default values of all system vectors used in KERNAL and BASIC routines and interrupts. Compared: IRQ $0314 = $EA31, BRK $0316 = $FE66, NMI $0318 = $FE47 (exact addresses documented by PRG/Mapping and relied upon by programs that chain to them), and that every other vector is restored to its power-on value.',
  stub: { sei: true, pre: poke(0x0314, Array.from({ length: 32 }, (_, i) => (i & 1 ? 0xC7 : i))), main: call(K.RESTOR) },
  checks: [word(0x0314, 'IRQ $0314'), word(0x0316, 'BRK $0316'), word(0x0318, 'NMI $0318'), bool('$031A-$0333 = power-on values', s => s.range(0x031A, 26).every((v, i) => v === s.boot[0x031A + i]))],
});
add('VECTOR', K.VECTOR, {
  name: 'C=1 reads the vectors into a user table',
  why: 'PRG: VECTOR with carry set copies the 32 bytes of RAM vectors ($0314-$0333) to the list at X/Y. Compared: whether the list equals $0314-$0333.',
  stub: { sei: true, main: call(K.VECTOR, { X: DATA & 0xFF, Y: DATA >> 8, C: 1 }) },
  checks: [bool('table = $0314-$0333', s => s.range(DATA, 32).every((v, i) => v === s.ram(0x0314 + i)))],
});
add('VECTOR', K.VECTOR, {
  name: 'C=0 sets the vectors from a user table',
  why: 'PRG: VECTOR with carry clear copies the user list at X/Y into the RAM vectors. Compared: $0314-$0333 equal the list (the list is the current vectors with ILOAD/ISAVE changed).',
  data: s => ({ [DATA]: [...s.boot.slice(0x0314, 0x0330), 0x11, 0xC3, 0x22, 0xC4] }),
  stub: { sei: true, main: call(K.VECTOR, { X: DATA & 0xFF, Y: DATA >> 8, C: 0 }) },
  checks: [bool('$0314-$0333 = table', s => s.range(0x0314, 32).every((v, i) => v === s.ram(DATA + i))), word(0x0330, 'ILOAD $0330'), word(0x0332, 'ISAVE $0332')],
});
add('KERNAL RAM vectors $0314-$0333 (defaults)', 0x0314, {
  name: 'power-on values',
  why: 'Mapping lists the default contents of each RAM vector at $0314-$0333 (e.g. IRQ $EA31, CHROUT $F1CA). Programs read and chain these vectors, and some jump to the documented default targets directly. Compared: each vector value after power-on (one check per vector).',
  stub: { main: call(K.READST) },
  checks: VNAMES.map((n, i) => value(`${n} ${hex(0x0314 + 2 * i, 4)}`, s => s.boot[0x0314 + 2 * i] | (s.boot[0x0315 + 2 * i] << 8), v => hex(v, 4))),
});
add('KERNAL RAM vectors $0314-$0333 (chaining)', 0x0326, {
  name: 'CHROUT vector hook chained to the old value',
  why: 'Mapping: $0326 IBSOUT is the vector through which CHROUT goes; a wedge can save the old value, do its work and jump on. Compared: the hook is entered once per CHROUT call and output still reaches the screen.',
  data: () => ({ [HOOK]: [0x08, ...INC(OUT), 0x28, ...JMPI(HOOK + 0x20)] }),
  stub: { clear: true, sei: true, pre: [...poke(OUT, [0]), ...copy(0x0326, HOOK + 0x20, 2), ...poke(0x0326, [HOOK & 0xFF, HOOK >> 8]), ...CLI],
    main: [...call(K.CHROUT, { A: 0x48 }), ...call(K.CHROUT, { A: 0x49 })] },
  checks: [mem(OUT, 1, 'hook call count'), screen()],
});
add('KERNAL RAM vectors $0314-$0333 (chaining)', 0x0314, {
  name: 'IRQ vector hook chained to the old value',
  why: 'Mapping: $0314 CINV is used by the IRQ handler; a wedge that jumps on to the old value keeps the jiffy clock and keyboard alive. Compared: the hook ran, and the jiffy clock $A2 advanced.',
  data: () => ({ [HOOK]: [...poke(OUT, [1]), ...JMPI(HOOK + 0x20)] }),
  stub: { sei: true, pre: [...poke(OUT, [0]), ...copy(0x0314, HOOK + 0x20, 2), ...poke(0x0314, [HOOK & 0xFF, HOOK >> 8]), ...poke(0xA2, [0]), ...CLI, ...handshake(), ...SEI], main: call(K.READST) },
  host: m => { m.until(() => m.peek(READY_FLAG), 100); m.frames(10); m.poke(GO_FLAG, 1); m.until(() => m.peek(DONE) === 0xA5, 100); },
  checks: [mem(OUT, 1, 'hook ran'), bool('jiffy clock advanced', s => s.ram(0xA2) > 0)],
});
add('KERNAL RAM vectors $0314-$0333 (chaining)', 0x0316, {
  name: 'BRK goes through $0316',
  why: 'PRG/Mapping: a BRK instruction is dispatched through the RAM vector at $0316 (CBINV). Compared: a user routine installed there is entered.',
  data: () => ({ [HOOK]: [...poke(OUT, [0x77]), ...LDA(0xA5), ...STA(DONE), ...JMP(HOOK + 10)] }),
  stub: { sei: true, pre: [...poke(0x0316, [HOOK & 0xFF, HOOK >> 8]), ...CLI, ...BRK] },
  checks: [mem(OUT, 1, 'BRK hook entered')],
});
add('KERNAL RAM vectors $0314-$0333 (chaining)', 0x0318, {
  name: 'NMI (RESTORE key) goes through $0318',
  why: 'PRG/Mapping: an NMI (RESTORE key, CIA-2) is dispatched through the RAM vector at $0318 (NMINV). Compared: a user routine installed there is entered when RESTORE is pressed.',
  data: () => ({ [HOOK]: [...poke(OUT, [0x66]), 0x40 /* RTI */] }),
  stub: { pre: [...poke(OUT, [0]), ...SEI, ...poke(0x0318, [HOOK & 0xFF, HOOK >> 8]), ...CLI, ...handshake()] },
  host: m => { m.until(() => m.peek(READY_FLAG), 100); m.restoreKey(true); m.frames(3); m.restoreKey(false); m.frames(3); m.poke(GO_FLAG, 1); m.until(() => m.peek(DONE) === 0xA5, 50); },
  checks: [mem(OUT, 1, 'NMI hook entered')],
});

// SETMSG ----------------------------------------------------------------------
for (const a of [0x00, 0x40, 0x80, 0xC0])
  add('SETMSG', K.SETMSG, {
    name: `A=${hex(a)}`, why: 'PRG/Mapping: SETMSG stores A in the message control flag $9D (bit 7 = control messages, bit 6 = error messages). Compared: $9D.',
    stub: { main: call(K.SETMSG, { A: a }) }, checks: [mem(0x9D, 1, '$9D')],
  });

// MEMTOP / MEMBOT -------------------------------------------------------------
add('MEMTOP', K.MEMTOP, { name: 'read (C=1)', why: 'PRG: MEMTOP with carry set returns the top of RAM pointer ($0283/4) in X (low) / Y (high). Compared: X, Y.', stub: { main: call(K.MEMTOP, { C: 1 }) }, checks: [reg('X'), reg('Y')] });
add('MEMTOP', K.MEMTOP, { name: 'set (C=0)', why: 'PRG: MEMTOP with carry clear sets the top of RAM pointer from X/Y. Compared: $0283/4.', stub: { main: call(K.MEMTOP, { X: 0x00, Y: 0x90, C: 0 }) }, checks: [word(0x0283, 'MEMTOP $0283/4')] });
add('MEMBOT', K.MEMBOT, { name: 'read (C=1)', why: 'PRG: MEMBOT with carry set returns the bottom of RAM pointer ($0281/2) in X/Y. Compared: X, Y.', stub: { main: call(K.MEMBOT, { C: 1 }) }, checks: [reg('X'), reg('Y')] });
add('MEMBOT', K.MEMBOT, { name: 'set (C=0)', why: 'PRG: MEMBOT with carry clear sets the bottom of RAM pointer from X/Y. Compared: $0281/2.', stub: { main: call(K.MEMBOT, { X: 0x00, Y: 0x10, C: 0 }) }, checks: [word(0x0281, 'MEMBOT $0281/2')] });

// SCNKEY ----------------------------------------------------------------------
for (const [key, nm] of [[0x51, 'Q'], [0x71, 'SHIFT+Q'], [0x33, '3']])
  add('SCNKEY', K.SCNKEY, {
    name: `key ${nm} held, interrupts off`,
    why: 'PRG: SCNKEY scans the keyboard and puts the PETSCII value of a newly pressed key into the keyboard queue. Mapping: $C6 = number of characters in the queue $0277, $CB = matrix code of the current key, $028D = SHIFT/C=/CTRL flag. Compared: $C6, $0277, $CB, $028D.',
    stub: { sei: true, pre: [...poke(0xC6, [0]), ...handshake()], main: call(K.SCNKEY) },
    host: m => { m.until(() => m.peek(READY_FLAG), 100); m.keyDown(key); m.frames(1); m.poke(GO_FLAG, 1); m.until(() => m.peek(DONE) === 0xA5, 50); m.keyUp(key); },
    checks: [mem(0xC6, 1, 'queue count $C6'), mem(0x0277, 1, 'queue $0277'), mem(0xCB, 1, 'matrix code $CB'), mem(0x028D, 1, 'shift flag $028D')],
  });

// SETTMO ------------------------------------------------------------------------
add('SETTMO', K.SETTMO, { name: 'A=$80', why: 'PRG/Mapping: SETTMO stores A in the IEEE timeout flag $0285. Compared: $0285.', stub: { main: call(K.SETTMO, { A: 0x80 }) }, checks: [mem(0x0285, 1, '$0285')] });

// Serial bus with no device present -------------------------------------------
const SER_WHY = 'No serial device is attached (the bus lines are released). PRG/Mapping: the serial routines report errors in the status variable ST ($90); bit 7 = device not present, bit 1 = read timeout, bit 0 = write timeout. Compared: ST after the call, and that the call returns.';
const done = () => bool('call returns', s => s.done);
add('LISTEN', K.LISTEN, { name: 'device 8, absent', why: SER_WHY, stub: { pre: clearST, main: call(K.LISTEN, { A: 8 }) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('TALK', K.TALK, { name: 'device 8, absent', why: SER_WHY, stub: { pre: clearST, main: call(K.TALK, { A: 8 }) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('SECOND', K.SECOND, { name: 'after LISTEN 8, absent', why: SER_WHY, stub: { pre: [...call(K.LISTEN, { A: 8 }), ...clearST], main: call(K.SECOND, { A: 0x6F }) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('TKSA', K.TKSA, { name: 'after TALK 8, absent', why: SER_WHY, notTestable: 'With no device on the bus the original KERNAL waits indefinitely for the device to answer (no time-out), so there is no reference result to compare; the PRG documents no behaviour for this case. Needs an emulated serial device.', stub: { pre: [...call(K.TALK, { A: 8 }), ...clearST], main: call(K.TKSA, { A: 0x6F }) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('CIOUT', K.CIOUT, {
  name: 'LISTEN/SECOND/CIOUT/UNLSN, absent', why: SER_WHY + ' CIOUT holds one byte back; it is sent by the next CIOUT or by UNLSN, so ST is also compared after UNLSN.',
  stub: { pre: [...call(K.LISTEN, { A: 8 }), ...call(K.SECOND, { A: 0x6F }), ...clearST], main: call(K.CIOUT, { A: 0x41 }), post: [...call(K.UNLSN), ...LDAa(0x90), ...STA(OUT)] },
  checks: [done(), mem(0x90, 1, 'ST after CIOUT'), mem(OUT, 1, 'ST after UNLSN')],
});
add('UNLSN', K.UNLSN, { name: 'after LISTEN 8, absent', why: SER_WHY, stub: { pre: [...call(K.LISTEN, { A: 8 }), ...clearST], main: call(K.UNLSN) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('UNTLK', K.UNTLK, { name: 'after TALK 8, absent', why: SER_WHY, stub: { pre: [...call(K.TALK, { A: 8 }), ...clearST], main: call(K.UNTLK) }, checks: [done(), mem(0x90, 1, 'ST $90')] });
add('ACPTR', K.ACPTR, {
  name: 'after TALK/TKSA 8, absent', why: SER_WHY, notTestable: 'With no device on the bus the original KERNAL waits indefinitely for the device to answer (no time-out), so there is no reference result to compare; the PRG documents no behaviour for this case. Needs an emulated serial device.',
  stub: { pre: [...call(K.TALK, { A: 8 }), ...call(K.TKSA, { A: 0x6F }), ...clearST], main: call(K.ACPTR) }, limit: 300,
  checks: [done(), masked(0x90, 0x82, 'ST $90 bits 7,1')],
});

// READST / SETLFS / SETNAM ------------------------------------------------------
add('READST', K.READST, { name: 'ST=$42, device 8', why: 'PRG: READST returns the current I/O status ST ($90) in A (for devices other than RS-232). Compared: A.', stub: { pre: [...poke(0xBA, [8]), ...poke(0x90, [0x42])], main: call(K.READST) }, checks: [reg('A')] });
add('SETLFS', K.SETLFS, { name: 'A=5 X=8 Y=15', why: 'PRG/Mapping: SETLFS stores the logical file number ($B8), device number ($BA) and secondary address ($B9). Compared: $B8, $BA, $B9.', stub: { main: call(K.SETLFS, { A: 5, X: 8, Y: 15 }) }, checks: [mem(0xB8, 1, 'LA $B8'), mem(0xBA, 1, 'FA $BA'), mem(0xB9, 1, 'SA $B9')] });
add('SETNAM', K.SETNAM, { name: 'length 4 at $C900', why: 'PRG/Mapping: SETNAM stores the file name length ($B7) and address ($BB/$BC). Compared: $B7, $BB/$BC.', stub: { main: setnam(4) }, checks: [mem(0xB7, 1, 'FNLEN $B7'), word(0xBB, 'FNADR $BB/C')] });

// OPEN / CLOSE / CHKIN / CHKOUT / CLRCHN / CLALL --------------------------------
const TABLES = [mem(0x98, 1, 'open files $98'), mem(0x0259, 1, 'LAT[0] $0259'), mem(0x0263, 1, 'FAT[0] $0263'), mem(0x026D, 1, 'SAT[0] $026D')];
const ERR = [flag('C'), reg('A')];
const TAB_WHY = 'Mapping: $98 = number of open files; $0259/$0263/$026D = tables of logical file, device and secondary address of the open files; KERNAL errors return carry set and the error number in A (1 too many files, 2 file open, 3 file not open, 5 device not present, 7 not output file, 8 missing file name, 9 illegal device number; PRG).';
add('OPEN', K.OPEN, { name: 'screen (device 3)', why: 'PRG: OPEN opens a logical file. ' + TAB_WHY + ' Compared: carry, file count and table entries.', stub: { pre: [...setlfs(1, 3, 0x0F), ...setnam(0)], main: call(K.OPEN) }, checks: [flag('C'), ...TABLES] });
add('OPEN', K.OPEN, { name: 'same logical file twice', why: TAB_WHY + ' Compared: carry, A (error 2) and file count.', stub: { pre: open(1, 3, 0), main: call(K.OPEN) }, checks: [...ERR, mem(0x98, 1, 'open files $98')] });
add('OPEN', K.OPEN, { name: 'eleventh file', why: TAB_WHY + ' At most ten files can be open. Compared: carry, A (error 1) and file count.', stub: { pre: Array.from({ length: 10 }, (_, i) => open(i + 1, 3, 0)).flat(), main: open(11, 3, 0) }, checks: [...ERR, mem(0x98, 1, 'open files $98')] });
add('OPEN', K.OPEN, { name: 'device 8 with name, absent', why: TAB_WHY + ' ' + SER_WHY + ' Compared: carry, A, ST.', data: () => ({ [DATA]: [0x58] }), stub: { pre: [...clearST, ...setlfs(2, 8, 2), ...setnam(1)], main: call(K.OPEN) }, checks: [done(), ...ERR, mem(0x90, 1, 'ST $90')] });
add('OPEN', K.OPEN, { name: 'serial device 4 without a name', why: TAB_WHY + ' OPEN without a file name sends nothing on the serial bus, so it succeeds even with no device present (the device is first addressed by CHKIN/CHKOUT, which then reports error 5). Compared: carry, ST, file count and the secondary-address table entry.', stub: { pre: clearST, main: open(2, 4, 0) }, checks: [flag('C'), mem(0x90, 1, 'ST $90'), mem(0x98, 1, 'open files $98'), mem(0x026D, 1, 'SAT[0] $026D')] });
add('CLOSE', K.CLOSE, { name: 'open file', why: 'PRG: CLOSE closes the logical file in A. ' + TAB_WHY + ' Compared: carry and file count.', stub: { pre: open(1, 3, 0), main: call(K.CLOSE, { A: 1 }) }, checks: [flag('C'), mem(0x98, 1, 'open files $98')] });
add('CLOSE', K.CLOSE, { name: 'file not open', why: 'PRG: closing a file that is not open is not an error. Compared: carry and file count.', stub: { pre: open(1, 3, 0), main: call(K.CLOSE, { A: 7 }) }, checks: [flag('C'), mem(0x98, 1, 'open files $98')] });
add('CHKIN', K.CHKIN, { name: 'file not open', why: TAB_WHY + ' Compared: carry, A (3).', stub: { main: call(K.CHKIN, { X: 5 }) }, checks: ERR });
add('CHKIN', K.CHKIN, { name: 'screen file', why: 'PRG: CHKIN makes the file in X the input channel. Mapping: $99 = current input device. Compared: carry and $99.', stub: { pre: open(2, 3, 0), main: call(K.CHKIN, { X: 2 }) }, checks: [flag('C'), mem(0x99, 1, 'DFLTN $99')] });
add('CHKIN', K.CHKIN, { name: 'serial device 4, absent', why: TAB_WHY + ' ' + SER_WHY + ' The file is opened without a name (no bus traffic), CHKIN then addresses the device. Compared: carry, A (5), ST.', notTestable: 'With no device on the bus the original KERNAL waits indefinitely inside CHKIN (TALK/TKSA, no time-out), so there is no reference result; needs an emulated serial device.', stub: { pre: [...open(2, 4, 0xFF), ...clearST], main: call(K.CHKIN, { X: 2 }) }, checks: [done(), ...ERR, mem(0x90, 1, 'ST $90')] });
add('CHKOUT', K.CHKOUT, { name: 'file not open', why: TAB_WHY + ' Compared: carry, A (3).', stub: { main: call(K.CHKOUT, { X: 5 }) }, checks: ERR });
add('CHKOUT', K.CHKOUT, { name: 'screen file', why: 'PRG: CHKOUT makes the file in X the output channel. Mapping: $9A = current output device. Compared: carry and $9A.', stub: { pre: open(2, 3, 0), main: call(K.CHKOUT, { X: 2 }) }, checks: [flag('C'), mem(0x9A, 1, 'DFLTO $9A')] });
add('CHKOUT', K.CHKOUT, { name: 'keyboard file', why: TAB_WHY + ' The keyboard (device 0) cannot be an output channel. Compared: carry, A (7).', stub: { pre: open(3, 0, 0), main: call(K.CHKOUT, { X: 3 }) }, checks: ERR });
add('CHKOUT', K.CHKOUT, { name: 'serial device 4, absent', why: TAB_WHY + ' ' + SER_WHY + ' Compared: carry, A (5), ST.', stub: { pre: [...open(2, 4, 0xFF), ...clearST], main: call(K.CHKOUT, { X: 2 }) }, checks: [done(), ...ERR, mem(0x90, 1, 'ST $90')] });
add('CLRCHN', K.CLRCHN, { name: 'after CHKIN/CHKOUT to the screen', why: 'PRG: CLRCHN restores the default channels. Mapping: $99 = 0 (keyboard), $9A = 3 (screen). Compared: $99, $9A.', stub: { pre: [...open(2, 3, 0), ...call(K.CHKIN, { X: 2 }), ...call(K.CHKOUT, { X: 2 }), ...poke(0x9A, [0])], main: call(K.CLRCHN) }, checks: [mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });
add('CLALL', K.CLALL, { name: 'three files open', why: 'PRG: CLALL closes all files and restores the default channels. Compared: $98 = 0, $99, $9A.', stub: { pre: [...open(1, 3, 0), ...open(2, 0, 0), ...open(3, 3, 1), ...call(K.CHKIN, { X: 1 })], main: call(K.CLALL) }, checks: [mem(0x98, 1, 'open files $98'), mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });

// CHRIN / CHROUT / GETIN -------------------------------------------------------
add('CHRIN', K.CHRIN, {
  name: 'keyboard line "AB" + RETURN',
  why: 'PRG: CHRIN from the keyboard reads a whole line through the screen editor (echoing it, with a blinking cursor) and then returns it one character at a time, ending with RETURN ($0D). Compared: the three returned characters and the screen.',
  stub: { clear: true, pre: [...poke(0x0277, [0x41, 0x42, 0x0D]), ...poke(0xC6, [3])], main: [...call(K.CHRIN), ...STA(OUT), ...call(K.CHRIN), ...STA(OUT + 1), ...call(K.CHRIN)], post: [...LDAa(RESULT), ...STA(OUT + 2)] },
  limit: 200,
  checks: [mem(OUT, 3, 'returned characters'), screen()],
});
const chroutCase = (name, bytes, extra = [], why = '') => add('CHROUT', K.CHROUT, {
  name, why: 'PRG: CHROUT sends a character to the output channel (screen). Mapping: $D3 cursor column, $D6 cursor row, $0286 current colour, $C7 reverse flag, $D4 quote mode. Compared: screen RAM, colour RAM under printed characters, cursor position, A/X/Y preserved (programs keep loop counters in X/Y across CHROUT) and carry clear (no error). ' + why,
  stub: { clear: true, pre: [...bytes.slice(0, -1).flatMap(b => call(K.CHROUT, { A: b }))], main: call(K.CHROUT, { A: bytes[bytes.length - 1], X: 0x5A, Y: 0xA5 }) },
  checks: [screen(), colour(), mem(0xD3, 1, 'column $D3'), mem(0xD6, 1, 'row $D6'), reg('A'), reg('X'), reg('Y'), flag('C'), ...extra],
});
const str = s => [...s].map(c => c.charCodeAt(0));
chroutCase('text, RETURN, reverse, colour, cursor keys', [...str('HELLO'), 0x0D, 0x12, ...str('R'), 0x92, 0x1C, ...str('C'), 0x13, 0x11, 0x11, 0x1D, ...str('X')], [masked(0x0286, 0x0F, 'colour $0286'), mem(0xC7, 1, 'reverse $C7')]);
chroutCase('DEL and INST', [...str('ABCD'), 0x9D, 0x9D, 0x14, 0x94, ...str('Z')]);
chroutCase('quote mode shows control codes', [0x22, 0x93, 0x11, 0x22, 0x93, ...str('Q')], [mem(0xD4, 1, 'quote flag $D4')]);
chroutCase('scrolls at the bottom', [...Array.from({ length: 27 }, (_, i) => [0x41 + (i % 26), 0x0D]).flat(), ...str('E')]);
chroutCase('80-column logical line', [...Array.from({ length: 45 }, (_, i) => 0x30 + (i % 10)), 0x0D, ...str('N')], [], 'A logical line spans two screen rows (Mapping: line link table $D9-$F2).');
add('CHROUT', K.CHROUT, {
  name: 'character set switch codes', why: 'Mapping: CHR$(14) switches to the lower-case set ($D018 bit 1 set), CHR$(142) back to upper case; CHR$(8)/CHR$(9) lock/unlock SHIFT+C= ($0291 bit 7). Compared: $D018 and $0291.',
  stub: { pre: [...call(K.CHROUT, { A: 0x0E }), ...call(K.CHROUT, { A: 0x08 })], main: call(K.READST), post: [] },
  checks: [vic(0xD018, 0xFE), masked(0x0291, 0x80, '$0291 bit 7')],
});
add('GETIN', K.GETIN, { name: 'one key queued', why: 'PRG: GETIN takes one character from the keyboard queue (A = 0 if empty). Mapping: $C6 = queue length. Compared: A, $C6.', stub: { sei: true, pre: [...poke(0x0277, [0x51, 0x52]), ...poke(0xC6, [2])], main: call(K.GETIN) }, checks: [reg('A'), mem(0xC6, 1, '$C6'), mem(0x0277, 1, 'next in queue $0277')] });
add('GETIN', K.GETIN, { name: 'queue empty', why: 'PRG: GETIN returns A = 0 when no key is waiting. Compared: A.', stub: { sei: true, pre: poke(0xC6, [0]), main: call(K.GETIN) }, checks: [reg('A')] });

// LOAD / SAVE -------------------------------------------------------------------
const LS_WHY = 'PRG: LOAD/SAVE return carry set and an error number in A on failure (4 file not found, 5 device not present, 8 missing file name, 9 illegal device). Mapping: $90 = ST. ';
const nameX = () => ({ [DATA]: [0x58] });
add('LOAD', K.LOAD, { name: 'device 8, absent', why: LS_WHY + SER_WHY + ' Also compared: the screen (control messages are on, $9D = $80).', data: nameX, stub: { clear: true, pre: [...call(K.SETMSG, { A: 0x80 }), ...clearST, ...setlfs(1, 8, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0x00, Y: 0x10 }) }, limit: 300, checks: [done(), ...ERR, mem(0x90, 1, 'ST $90'), screen()] });
add('LOAD', K.LOAD, { name: 'device 8, no file name', why: LS_WHY + 'Compared: carry, A (8).', stub: { pre: [...setlfs(1, 8, 0), ...setnam(0)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR] });
add('LOAD', K.LOAD, { name: 'device 3 (screen)', why: LS_WHY + 'The screen and keyboard cannot LOAD. Compared: carry, A (9).', data: nameX, stub: { pre: [...setlfs(1, 3, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR] });
add('LOAD', K.LOAD, { name: 'device 0 (keyboard)', why: LS_WHY + 'Compared: carry, A (9).', data: nameX, stub: { pre: [...setlfs(1, 0, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR] });
add('LOAD', K.LOAD, {
  name: 'tape (device 1), RUN/STOP at PRESS PLAY', why: LS_WHY + 'With no datasette button pressed LOAD from tape prints PRESS PLAY ON TAPE and waits; RUN/STOP aborts it (PRG: error 0 = routine terminated by the STOP key). Compared: the screen while waiting, the call returns after RUN/STOP, carry and A.',
  data: nameX, stub: { clear: true, pre: [...call(K.SETMSG, { A: 0x80 }), ...setlfs(1, 1, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) },
  host: (m, st) => { m.frames(60); st.extra.waitScreen = m.screen(); m.keyDown(0x03); m.until(() => m.peek(DONE) === 0xA5, 100); m.keyUp(0x03); },
  checks: [{ label: 'screen while waiting', kind: 'screen', get: s => s.extra.waitScreen }, done(), ...ERR],
});
const saveSetup = (dev_, len) => [...poke(0xFB, [0x00, 0x10]), ...setlfs(1, dev_, 0), ...setnam(len)];
add('SAVE', K.SAVE, { name: 'device 8, absent', why: LS_WHY + SER_WHY + ' Compared: carry, A, ST.', data: nameX, stub: { pre: [...call(K.SETMSG, { A: 0 }), ...clearST, ...saveSetup(8, 1)], main: call(K.SAVE, { A: 0xFB, X: 0x10, Y: 0x10 }) }, limit: 300, checks: [done(), ...ERR, mem(0x90, 1, 'ST $90')] });
add('SAVE', K.SAVE, { name: 'device 8, no file name', why: LS_WHY + 'Compared: carry, A (8).', stub: { pre: saveSetup(8, 0), main: call(K.SAVE, { A: 0xFB, X: 0x10, Y: 0x10 }) }, checks: [done(), ...ERR] });
add('SAVE', K.SAVE, { name: 'device 3 (screen)', why: LS_WHY + 'Compared: carry, A (9).', data: nameX, stub: { pre: saveSetup(3, 1), main: call(K.SAVE, { A: 0xFB, X: 0x10, Y: 0x10 }) }, checks: [done(), ...ERR] });

// Clock -------------------------------------------------------------------------
add('SETTIM', K.SETTIM, { name: 'A=$03 X=$02 Y=$01, interrupts off', why: 'PRG: SETTIM sets the jiffy clock from A (least significant), X, Y (most significant). Mapping: the clock is $A0 (most) - $A2 (least). Compared: $A0-$A2.', stub: { sei: true, main: call(K.SETTIM, { A: 3, X: 2, Y: 1 }) }, checks: [mem(0xA0, 3, 'clock $A0-$A2')] });
add('RDTIM', K.RDTIM, { name: 'clock $01 $02 $03, interrupts off', why: 'PRG: RDTIM returns the jiffy clock in A (least significant), X, Y (most significant). Compared: A, X, Y.', stub: { sei: true, pre: poke(0xA0, [1, 2, 3]), main: call(K.RDTIM) }, checks: [reg('A'), reg('X'), reg('Y')] });
add('UDTIM', K.UDTIM, { name: 'increment', why: 'PRG: UDTIM adds one jiffy to the clock. Mapping: it also records the STOP-key row in $91 ($FF = not pressed). Compared: $A0-$A2, $91.', stub: { sei: true, pre: [...poke(0xA0, [0, 0, 0xFF]), ...poke(0x91, [0])], main: call(K.UDTIM) }, checks: [mem(0xA0, 3, 'clock $A0-$A2'), mem(0x91, 1, 'STOP flag $91')] });
add('UDTIM', K.UDTIM, { name: '24-hour rollover', why: 'Mapping: the jiffy clock is reset to zero after 24 hours ($4F1A00 jiffies). Compared: $A0-$A2.', stub: { sei: true, pre: poke(0xA0, [0x4F, 0x19, 0xFF]), main: call(K.UDTIM) }, checks: [mem(0xA0, 3, 'clock $A0-$A2')] });

// STOP --------------------------------------------------------------------------
add('STOP', K.STOP, { name: 'not pressed', why: 'PRG: STOP returns Z set if RUN/STOP was found pressed by the last UDTIM ($91, Mapping). Compared: Z.', stub: { sei: true, pre: poke(0x91, [0xFF]), main: call(K.STOP) }, checks: [flag('Z')] });
add('STOP', K.STOP, { name: 'pressed', why: 'PRG: if RUN/STOP was pressed STOP returns Z set and restores the default channels (CLRCHN). Compared: Z, $99.', stub: { sei: true, pre: [...poke(0x91, [0x7F]), ...poke(0x99, [3])], main: call(K.STOP) }, checks: [flag('Z'), mem(0x99, 1, 'DFLTN $99')] });

// SCREEN / PLOT / IOBASE ---------------------------------------------------------
add('SCREEN', K.SCREEN, { name: 'size', why: 'PRG: SCREEN returns the screen size, X = columns (40), Y = rows (25). Compared: X, Y.', stub: { main: call(K.SCREEN) }, checks: [reg('X'), reg('Y')] });
add('PLOT', K.PLOT, { name: 'read (C=1)', why: 'PRG: PLOT with carry set returns the cursor row in X and column in Y. Compared: X, Y.', stub: { clear: true, pre: [0x11, 0x11, 0x11, 0x41, 0x42].flatMap(b => call(K.CHROUT, { A: b })), main: call(K.PLOT, { C: 1 }) }, checks: [reg('X'), reg('Y')] });
add('PLOT', K.PLOT, {
  name: 'set (C=0) then print', why: 'PRG: PLOT with carry clear moves the cursor to row X, column Y. Mapping: $D6 row, $D3 column, $D1/$D2 pointer to the current screen line. Compared: $D3, $D6, $D1/$D2 right after the call, and where the next printed character lands.',
  stub: { clear: true, main: call(K.PLOT, { X: 10, Y: 5, C: 0 }), post: [...copy(0xD3, OUT, 1), ...copy(0xD6, OUT + 1, 1), ...copy(0xD1, OUT + 2, 2), ...call(K.CHROUT, { A: 0x5A })] },
  checks: [mem(OUT, 1, 'column $D3'), mem(OUT + 1, 1, 'row $D6'), value('line pointer $D1/2', s => s.ram(OUT + 2) | (s.ram(OUT + 3) << 8), v => hex(v, 4)), screen()],
});
add('IOBASE', K.IOBASE, { name: 'address', why: 'PRG: IOBASE returns the base of the memory-mapped I/O (CIA-1, $DC00) in X (low) / Y (high). Compared: X, Y.', stub: { main: call(K.IOBASE) }, checks: [reg('X'), reg('Y')] });

// Warm start: RUN/STOP + RESTORE, BRK --------------------------------------------
const WARM_CHECKS = [{ label: 'screen text', kind: 'screen', get: s => s.screen }, vic(0xD020, 0x0F, 'border $D020'), vic(0xD021, 0x0F, 'background $D021'), vic(0xD018, 0xFE),
  bool('$0330 ILOAD back to power-on value', s => s.ram(0x0330) === s.boot[0x0330] && s.ram(0x0331) === s.boot[0x0331]), mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A'), bool('BASIC program kept', s => s.ram(0x0801) !== 0 && s.ram(0x0802) === 0x08)];
add('Warm start (RUN/STOP+RESTORE)', 0xFE47, {
  name: 'running program interrupted',
  why: 'PRG/Mapping: RUN/STOP+RESTORE performs a warm start: the vectors are restored (RESTOR), I/O is re-initialised (IOINIT), the screen is re-initialised and cleared (CINT, colours back to the defaults, upper-case set), and BASIC returns to READY. with the program intact. Compared: screen, border/background, $D018, $0330 vector, default channels, program kept.',
  basic: m => { m.type('10 GOTO 10\rPOKE53280,2:POKE53281,0:POKE53272,23:POKE816,1:POKE817,192:RUN\r'); m.frames(10); m.keyDown(0x03); m.frames(3); m.restoreKey(true); m.frames(3); m.restoreKey(false); m.frames(3); m.keyUp(0x03); m.frames(60); },
  checks: WARM_CHECKS,
});
add('Warm start (BRK)', 0xFE66, {
  name: 'BRK in machine code',
  why: 'PRG/Mapping: the default BRK handler ($0316 -> $FE66) performs the same warm start as RUN/STOP+RESTORE. Compared: as for RUN/STOP+RESTORE.',
  basic: m => { m.type('10 REM\rPOKE53280,2:POKE53281,0:POKE53272,23:POKE816,1:POKE817,192:POKE49152,0:SYS49152\r'); m.frames(60); },
  checks: WARM_CHECKS,
});

// ---- BASIC ROM entry points ------------------------------------------------------
// Each is called at its documented C64 address. If that address does not hold
// the routine in the open ROM, the runner also calls the open ROM's own routine
// (found by `label` in build/rom_listado.txt) to tell "missing at the documented
// address" apart from "wrong behaviour".
const B = (entry, addr, label, sc) => add(entry, addr, { label, basicEntry: true, ...sc });
B('LINPRT', 0xBDCD, 'LINPRT', { name: '12345', why: 'Mapping: LINPRT ($BDCD) prints the unsigned integer A (high) / X (low) in decimal (used by LIST for line numbers). Compared: screen.', stub: { clear: true, main: c => call(c, { A: 0x30, X: 0x39 }) }, checks: [screen()] });
B('GIVAYF', 0xB391, 'GIVAYF', { name: '-2', why: 'Mapping: $B391 converts the signed 16-bit integer A (high) / Y (low) into FAC1. ' + FAC_WHY + ' Compared: FAC1.', stub: { main: c => call(c, { A: 0xFF, Y: 0xFE }) }, checks: facChecks() });
B('AYINT', 0xB1BF, 'AYINT', { name: '-1234.0', why: 'Mapping: AYINT ($B1BF) converts FAC1 to a signed integer in $64 (high) / $65 (low). Compared: $64-$65.', stub: { pre: setFac(-1234), main: c => call(c) }, checks: [mem(0x64, 2, '$64-$65')] });
B('QINT', 0xBC9B, 'QINT', { name: '1234.0', why: 'Mapping: QINT ($BC9B) converts FAC1 to a 4-byte signed integer in $62-$65 (high byte first). Compared: $62-$65.', stub: { pre: setFac(1234), main: c => call(c) }, checks: [mem(0x62, 4, '$62-$65')] });
B('INT', 0xBCCC, 'INT', { name: '-3.75', why: 'Mapping: INT ($BCCC) replaces FAC1 by the greatest integer not above it. ' + FAC_WHY + ' Compared: FAC1.', stub: { pre: setFac(-3.75), main: c => call(c) }, checks: facChecks() });
B('MOVFM', 0xBBA2, 'MOVFM', { name: '1.5 from $C900', why: 'Mapping: MOVFM ($BBA2) loads FAC1 from the 5-byte packed number at A (low) / Y (high). ' + FAC_WHY + ' Compared: FAC1.', data: () => ({ [DATA]: packed(1.5) }), stub: { main: c => call(c, { A: 0x00, Y: 0xC9 }) }, checks: facChecks() });
B('MOVMF', 0xBBD4, 'MOVMF', { name: '1234.0 to $C900', why: 'Mapping: MOVMF ($BBD4) stores FAC1, rounded and packed, at X (low) / Y (high). Compared: the 5 bytes stored.', stub: { pre: setFac(1234), main: c => call(c, { X: 0x00, Y: 0xC9 }) }, checks: [mem(DATA, 5, 'packed result')] });
const arith = (entry, addr, label, a, b, what) => B(entry, addr, label, {
  name: `${a} ${what} ${b}`, why: `Mapping: ${entry} (${hex(addr, 4)}) combines FAC1 with the packed number at A (low) / Y (high): ${what === '-' ? 'FAC1 = memory - FAC1' : what === '/' ? 'FAC1 = memory / FAC1' : 'FAC1 = memory ' + what + ' FAC1'}. ${FAC_WHY} Compared: FAC1.`,
  data: () => ({ [DATA]: packed(a) }), stub: { pre: setFac(b), main: c => call(c, { A: 0x00, Y: 0xC9 }) }, checks: facChecks(),
});
arith('FADD', 0xB867, 'FADD', 2.25, 1.5, '+');
arith('FSUB', 0xB850, 'FSUB', 2.25, 1.5, '-');
arith('FMULT', 0xBA28, 'FMULT', 2.25, -1.5, '*');
arith('FDIV', 0xBB0F, 'FDIV', 2.25, 1.5, '/');
B('FCOMP', 0xBC5B, 'FCOMP', { name: '1.5 vs 2.25', why: 'Mapping: FCOMP ($BC5B) compares FAC1 with the packed number at A/Y: A = 0 equal, 1 FAC1 greater, $FF FAC1 smaller. Compared: A.', data: () => ({ [DATA]: packed(2.25) }), stub: { pre: setFac(1.5), main: c => call(c, { A: 0x00, Y: 0xC9 }) }, checks: [reg('A')] });
B('FOUT', 0xBDDD, 'FOUT', {
  name: '-1234.5', why: 'Mapping: FOUT ($BDDD) converts FAC1 to a zero-terminated ASCII string starting at $0100 and returns its address in A (low) / Y (high). Compared: A/Y and the string.',
  stub: { pre: setFac(-1234.5), main: c => call(c) },
  checks: [value('A/Y pointer', s => s.regs.A | (s.regs.Y << 8), v => hex(v, 4)), value('string', s => { let a = s.regs.A | (s.regs.Y << 8), r = ''; for (let i = 0; i < 20 && s.ram(a + i); i++) r += String.fromCharCode(s.ram(a + i)); return r; }, v => JSON.stringify(v))],
});

// ADRAY / USR / CHRGET ---------------------------------------------------------
add('ADRAY1 vector ($0003)', 0x0003, { name: 'FAC 1234 -> A/Y', why: 'Mapping: $0003-$0004 point to the routine that converts FAC1 to a signed integer in A (high) / Y (low). Compared: A, Y (called through the vector).', data: () => ({ [HOOK]: JMPI(0x0003) }), stub: { pre: setFac(1234), main: call(HOOK) }, checks: [reg('A'), reg('Y')] });
add('ADRAY2 vector ($0005)', 0x0005, { name: 'A/Y -2 -> FAC', why: 'Mapping: $0005-$0006 point to the routine that converts the signed integer A (high) / Y (low) to FAC1. ' + FAC_WHY + ' Compared: FAC1.', data: () => ({ [HOOK]: JMPI(0x0005) }), stub: { main: call(HOOK, { A: 0xFF, Y: 0xFE }) }, checks: facChecks() });
add('USR vector ($0310)', 0x0310, {
  name: 'default and redirected',
  why: 'Mapping: $0310 holds a JMP opcode ($4C) and $0311/2 its target, by default a routine that reports ?ILLEGAL QUANTITY; USR(x) passes x in FAC1 and returns FAC1. Compared: $0310, and the screen after PRINT USR(1) with the default vector and after PRINT USR(3) with the vector pointed at a routine that doubles FAC1 (INC $61).',
  data: () => ({ [HOOK]: [...INC(0x61), ...RTS] }),
  basic: (m, st) => { m.type('\x93PRINT USR(1)\r'); m.frames(20); st.extra.dflt = m.screen(120); m.type('\x93POKE785,0:POKE786,204:PRINT USR(3)\r'); m.frames(20); },
  checks: [mem(0x0310, 1, '$0310'), { label: 'screen after PRINT USR(1)', kind: 'screen', get: s => s.extra.dflt }, screen('screen after PRINT USR(3)')],
});
add('CHRGET ($0073)', 0x0073, {
  name: 'scan " 1A:" + 0',
  why: 'Mapping: CHRGET ($0073) advances TXTPTR ($7A/$7B), skips spaces and returns the character in A with carry clear for a digit and Z set for ":" or a zero byte; CHRGOT ($0079) returns the current character again. Compared: A and the C/Z flags of four CHRGET calls and one CHRGOT, and TXTPTR.',
  data: () => ({ [0xCA00]: [0x20, 0x20, 0x31, 0x41, 0x3A, 0x00] }),
  stub: { pre: poke(0x7A, [0xFF, 0xC9]), main: [...[0, 1, 2, 3].flatMap(i => [...JSR(0x0073), ...save(OUT + 4 * i)]), ...JSR(0x0079)] },
  checks: [value('CHRGET A and C/Z flags', s => [0, 1, 2, 3].map(i => [s.ram(OUT + 4 * i), s.ram(OUT + 4 * i + 3) & 0x03]), v => v.map(([a, p]) => `${hex(a)}:${p & 1 ? 'C' : 'c'}${p & 2 ? 'Z' : 'z'}`).join(' ')), reg('A'), flag('Z'), word(0x7A, 'TXTPTR $7A/B')],
});

// BASIC RAM vectors $0300-$030B ---------------------------------------------------
const BV = ['IERROR', 'IMAIN', 'ICRNCH', 'IQPLOP', 'IGONE', 'IEVAL'];
add('BASIC RAM vectors $0300-$030B (defaults)', 0x0300, {
  name: 'power-on values',
  why: 'Mapping lists the default contents of the BASIC vectors $0300-$030B (IERROR $E38B, IMAIN $A483, ICRNCH $A57C, IQPLOP $A71A, IGONE $A7E4, IEVAL $AE86). Programs that wedge BASIC read and chain them; some jump to the documented targets directly. Compared: each value after power-on.',
  stub: { main: call(K.READST) },
  checks: BV.map((n, i) => value(`${n} ${hex(0x0300 + 2 * i, 4)}`, s => s.boot[0x0300 + 2 * i] | (s.boot[0x0301 + 2 * i] << 8), v => hex(v, 4))),
});
{
  // One hook per vector: count the calls (OUT+k), log error numbers (IERROR, X < $80) at $C830, then jump on to the saved old value at $CD00+2k.
  const hooks = {};
  BV.forEach((_, k) => {
    const h = HOOK + 0x20 * k;
    const body = [0x08, 0x48, ...INC(OUT + k)]; // PHP, PHA: the hook keeps A and the flags
    if (k === 0) body.push(0x8A, 0x30, 0x06, /* TXA; BMI +6 */ ...STX(0xC830), ...INC(0xC831));
    body.push(0x68, 0x28, ...JMPI(0xCD00 + 2 * k)); // PLA, PLP
    hooks[h] = body;
  });
  add('BASIC RAM vectors $0300-$030B (chaining)', 0x0300, {
    name: 'all six wedged and chained',
    why: 'Mapping: BASIC goes through IERROR (error/ready, X = error number), IMAIN (main loop), ICRNCH (tokenise a line), IQPLOP (LIST a token), IGONE (execute a statement) and IEVAL (evaluate a term). A wedge saving the old values and jumping on must be entered for each and BASIC must still work. Compared: each hook entered, the error number seen by IERROR for PRINT 1/0 (20, division by zero), and the screen.',
    data: () => hooks,
    stub: { pre: [...poke(OUT, [0, 0, 0, 0, 0, 0]), ...poke(0xC830, [0, 0]), ...copy(0x0300, 0xCD00, 12), ...poke(0x0300, BV.flatMap((_, k) => [(HOOK + 0x20 * k) & 0xFF, (HOOK + 0x20 * k) >> 8]))], ret: true },
    basic: m => { m.until(() => m.peek(DONE) === 0xA5, 100); m.frames(5); m.type('\x93NEW\r10 PRINT 1+2\rLIST\rRUN\rPRINT 1/0\r'); m.frames(30); },
    checks: [...BV.map((n, k) => bool(`${n} hook entered`, s => s.ram(OUT + k) > 0)), mem(0xC830, 1, 'error number seen by IERROR'), screen()],
  });
}

// ---- Documented default targets of the RAM vectors, called directly ----------
// Mapping gives the default value of each vector ($0314-$0333, $0300-$030B,
// $A000/$A002), and programs call those addresses directly (JSR $F1CA, JMP
// $E38B...). The value check above only compares the numbers; these call the
// documented address and compare the documented behaviour of the routine.
const VT = (vec, addr, what) => `default target of ${vec} ${hex(addr, 4)} (${what})`;
const VT_WHY = 'Mapping: the default value of the vector is this address; the routine there is the one the jump-table entry reaches. ';
add(VT('IBSOUT', 0xF1CA, 'CHROUT'), 0xF1CA, { name: 'print "AB"', why: VT_WHY + 'Compared: screen, cursor column, A/X/Y preserved and carry clear.', stub: { clear: true, pre: call(0xF1CA, { A: 0x41 }), main: call(0xF1CA, { A: 0x42, X: 0x5A, Y: 0xA5 }) }, checks: [screen(), mem(0xD3, 1, 'column $D3'), reg('A'), reg('X'), reg('Y'), flag('C')] });
add(VT('IGETIN', 0xF13E, 'GETIN'), 0xF13E, { name: 'one key queued', why: VT_WHY + 'Compared: A, $C6.', stub: { sei: true, pre: [...poke(0x0277, [0x51, 0x52]), ...poke(0xC6, [2])], main: call(0xF13E) }, checks: [reg('A'), mem(0xC6, 1, '$C6')] });
add(VT('IBASIN', 0xF157, 'CHRIN'), 0xF157, {
  name: 'keyboard line "AB" + RETURN', why: VT_WHY + 'Compared: the three returned characters and the screen.',
  stub: { clear: true, pre: [...poke(0x0277, [0x41, 0x42, 0x0D]), ...poke(0xC6, [3])], main: [...call(0xF157), ...STA(OUT), ...call(0xF157), ...STA(OUT + 1), ...call(0xF157)], post: [...LDAa(RESULT), ...STA(OUT + 2)] },
  limit: 200, checks: [mem(OUT, 3, 'returned characters'), screen()],
});
add(VT('IOPEN', 0xF34A, 'OPEN'), 0xF34A, { name: 'screen (device 3)', why: VT_WHY + TAB_WHY + ' Compared: carry and table entries.', stub: { pre: [...setlfs(1, 3, 0x0F), ...setnam(0)], main: call(0xF34A) }, checks: [flag('C'), ...TABLES] });
add(VT('ICLOSE', 0xF291, 'CLOSE'), 0xF291, { name: 'open file', why: VT_WHY + TAB_WHY + ' Compared: carry and file count.', stub: { pre: open(1, 3, 0), main: call(0xF291, { A: 1 }) }, checks: [flag('C'), mem(0x98, 1, 'open files $98')] });
add(VT('ICHKIN', 0xF20E, 'CHKIN'), 0xF20E, { name: 'screen file, and file not open', why: VT_WHY + TAB_WHY + ' Compared: carry and $99 for an open screen file, then carry and A (3) for a file that is not open.', stub: { pre: [...open(2, 3, 0), ...call(0xF20E, { X: 2 }), ...save(OUT)], main: call(0xF20E, { X: 5 }) }, checks: [masked(OUT + 3, 0x01, 'carry, screen file'), mem(0x99, 1, 'DFLTN $99'), ...ERR] });
add(VT('ICKOUT', 0xF250, 'CHKOUT'), 0xF250, { name: 'screen file, and keyboard file', why: VT_WHY + TAB_WHY + ' Compared: carry and $9A for an open screen file, then carry and A (7) for the keyboard.', stub: { pre: [...open(2, 3, 0), ...open(3, 0, 0), ...call(0xF250, { X: 2 }), ...save(OUT)], main: call(0xF250, { X: 3 }) }, checks: [masked(OUT + 3, 0x01, 'carry, screen file'), mem(0x9A, 1, 'DFLTO $9A'), ...ERR] });
add(VT('ICLRCH', 0xF333, 'CLRCHN'), 0xF333, { name: 'after CHKIN/CHKOUT to the screen', why: VT_WHY + 'Compared: $99, $9A.', stub: { pre: [...open(2, 3, 0), ...call(K.CHKIN, { X: 2 }), ...call(K.CHKOUT, { X: 2 }), ...poke(0x9A, [0])], main: call(0xF333) }, checks: [mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });
add(VT('ICLALL', 0xF32F, 'CLALL'), 0xF32F, { name: 'three files open', why: VT_WHY + 'Compared: $98 = 0, $99, $9A.', stub: { pre: [...open(1, 3, 0), ...open(2, 0, 0), ...open(3, 3, 1), ...call(K.CHKIN, { X: 1 })], main: call(0xF32F) }, checks: [mem(0x98, 1, 'open files $98'), mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });
add(VT('ISTOP', 0xF6ED, 'STOP'), 0xF6ED, { name: 'not pressed, then pressed', why: VT_WHY + 'Compared: Z with $91 = $FF (not pressed) and with $91 = $7F (pressed).', stub: { sei: true, pre: [...poke(0x91, [0xFF]), ...call(0xF6ED), ...save(OUT), ...poke(0x91, [0x7F])], main: call(0xF6ED) }, checks: [masked(OUT + 3, 0x02, 'Z, not pressed'), flag('Z')] });
add(VT('ILOAD', 0xF4A5, 'LOAD'), 0xF4A5, { name: 'device 3 (screen)', why: VT_WHY + LS_WHY + 'Compared: carry, A (9).', data: nameX, stub: { pre: [...setlfs(1, 3, 0), ...setnam(1)], main: call(0xF4A5, { A: 0, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR] });
add(VT('ISAVE', 0xF5ED, 'SAVE'), 0xF5ED, { name: 'device 3 (screen)', why: VT_WHY + LS_WHY + 'Compared: carry, A (9).', data: nameX, stub: { pre: [...saveSetup(3, 1)], main: call(0xF5ED, { A: 0xFB, X: 0x10, Y: 0x10 }) }, checks: [done(), ...ERR] });
add('LOAD', K.LOAD, { name: 'VERIFY (A=1), device 3 (screen)', why: LS_WHY + 'LOAD with A = 1 verifies (PRG); the device checks are the same. Compared: carry, A (9).', data: nameX, stub: { pre: [...setlfs(1, 3, 0), ...setnam(1)], main: call(K.LOAD, { A: 1, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR] });

// BASIC cold/warm start vectors and the IERROR target --------------------------
add('BASIC start vectors $A000/$A002', 0xA000, {
  name: 'values', why: 'Mapping: $A000/$A001 hold the BASIC cold start address ($E394) and $A002/$A003 the warm start address ($E37B); cartridges and programs leave to BASIC through JMP ($A000) / JMP ($A002), and some jump to the documented addresses directly. Compared: both values.',
  stub: { main: call(K.READST) },
  checks: [word(0xA000, 'cold start $A000'), word(0xA002, 'warm start $A002')],
});
const sysStub = code => ({ [0xCB00]: code });
add('BASIC warm start ($E37B)', 0xE37B, {
  name: 'JMP $E37B from a SYS', why: 'Mapping: $E37B is the BASIC warm start (the target of $A002): BASIC returns to READY. with the program in memory. Compared: the screen, the default channels and the program kept.',
  data: () => sysStub(JMP(0xE37B)),
  basic: m => { m.type('\x9310 REM\rSYS51968\r'); m.frames(30); },
  checks: [screen(), mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A'), bool('BASIC program kept', s => s.ram(0x0801) !== 0 && s.ram(0x0802) === 0x08)],
});
add('BASIC cold start ($E394)', 0xE394, {
  name: 'JMP $E394 from a SYS', why: 'Mapping: $E394 is the BASIC cold start (the target of $A000): the program is erased and the BASIC pointers are set up again (the start-up banner itself differs between the ROMs and is not compared). Compared: the empty program at $0801, TXTTAB ($2B), VARTAB ($2D) and MEMSIZ ($37).',
  data: () => sysStub(JMP(0xE394)),
  basic: m => { m.type('\x9310 REM\rSYS51968\r'); m.frames(250); },
  checks: [mem(0x0801, 2, 'program end marker $0801'), word(0x2B, 'TXTTAB $2B/C'), word(0x2D, 'VARTAB $2D/E'), word(0x37, 'MEMSIZ $37/8')],
});
add('IERROR default target ($E38B)', 0xE38B, {
  name: 'JMP $E38B with X = 11 (SYNTAX)', why: 'Mapping: $E38B is the default target of IERROR ($0300): it prints the BASIC error whose number is in X and returns to READY. Compared: the screen.',
  data: () => sysStub([0xA2, 0x0B, ...JMP(0xE38B)]),
  basic: m => { m.type('\x93SYS51968\r'); m.frames(30); },
  checks: [screen()],
});

// More BASIC ROM routines commonly called from machine code --------------------
// TXTPTR ($7A/$7B) points at tokenised BASIC text placed at DATA.
const TXT = bytes => () => ({ [DATA]: bytes });
const atText = poke(0x7A, [DATA & 0xFF, DATA >> 8]);
B('STROUT', 0xAB1E, 'STROUT', { name: '"HELLO" at $C900', why: 'Mapping: STROUT ($AB1E) prints the zero-terminated string at A (low) / Y (high). Compared: screen.', data: TXT([0x48, 0x45, 0x4C, 0x4C, 0x4F, 0]), stub: { clear: true, main: c => call(c, { A: 0x00, Y: 0xC9 }) }, checks: [screen()] });
B('FRMNUM', 0xAD8A, 'FRMNUM', { name: 'text "12+3"', why: 'Mapping: FRMNUM ($AD8A) evaluates the numeric expression at TXTPTR into FAC1 (and checks it is numeric). ' + FAC_WHY + ' Compared: FAC1 and TXTPTR after.', data: TXT([0x31, 0x32, 0xAA, 0x33, 0]), stub: { pre: atText, main: c => call(c) }, checks: [...facChecks(), word(0x7A, 'TXTPTR $7A/B')] });
B('CHKCOM', 0xAEFD, 'CHKCOM', { name: 'text ",5"', why: 'Mapping: CHKCOM ($AEFD) checks for a comma at TXTPTR and reads the next character with CHRGET. Compared: A and TXTPTR.', data: TXT([0x2C, 0x35, 0]), stub: { pre: atText, main: c => call(c) }, checks: [reg('A'), word(0x7A, 'TXTPTR $7A/B')] });
B('GETBYT', 0xB79E, 'GETBYT', { name: 'text "200"', why: 'Mapping: GETBYT ($B79E) evaluates the expression at TXTPTR into a byte in X (ILLEGAL QUANTITY above 255). Compared: X and TXTPTR.', data: TXT([0x32, 0x30, 0x30, 0]), stub: { pre: atText, main: c => call(c) }, checks: [reg('X'), word(0x7A, 'TXTPTR $7A/B')] });
B('GETADR', 0xB7F7, 'GETADR', { name: 'FAC 49152', why: 'Mapping: GETADR ($B7F7) converts FAC1 to an unsigned 16-bit integer in $14/$15 (LINNUM), also returned in Y (low) / A (high). Compared: $14/$15, A, Y.', stub: { pre: setFac(49152), main: c => call(c) }, checks: [word(0x14, 'LINNUM $14/5'), reg('A'), reg('Y')] });
const argChecks = () => [mem(0x69, 5, 'ARG exponent+mantissa $69-$6D'), masked(0x6E, 0x80, 'ARG sign $6E bit 7')];
B('CONUPK', 0xBA8C, 'CONUPK', { name: '-2.5 from $C900', why: 'Mapping: CONUPK ($BA8C) loads ARG ($69-$6E) from the 5-byte packed number at A (low) / Y (high). Compared: ARG.', data: () => ({ [DATA]: packed(-2.5) }), stub: { main: c => call(c, { A: 0x00, Y: 0xC9 }) }, checks: argChecks() });
B('MOVFA', 0xBBFC, 'MOVFA', { name: 'ARG 6.0 to FAC', why: 'Mapping: MOVFA ($BBFC) copies ARG into FAC1. ' + FAC_WHY + ' Compared: FAC1.', stub: { pre: poke(0x69, fac(6)), main: c => call(c) }, checks: facChecks() });
B('MOVAF', 0xBC0C, 'MOVAF', { name: 'FAC -0.75 to ARG', why: 'Mapping: MOVAF ($BC0C) copies FAC1, rounded, into ARG. Compared: ARG.', stub: { pre: setFac(-0.75), main: c => call(c) }, checks: argChecks() });

// KERNAL I/O errors restore the default channels ---------------------------------
const ERR_CH_WHY = 'Mapping: a KERNAL I/O error (carry set, error number in A) also restores the default channels, as CLRCHN does ($99 = 0 keyboard, $9A = 3 screen). The input and output channels are first set to an open screen file. Compared: carry, A, $99, $9A.';
const toScreen = [...open(2, 3, 0), ...call(K.CHKIN, { X: 2 }), ...call(K.CHKOUT, { X: 2 })];
add('CHKOUT', K.CHKOUT, { name: 'file not open, channels redirected', why: ERR_CH_WHY, stub: { pre: toScreen, main: call(K.CHKOUT, { X: 5 }) }, checks: [...ERR, mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });
add('OPEN', K.OPEN, { name: 'same logical file twice, channels redirected', why: ERR_CH_WHY, stub: { pre: toScreen, main: open(2, 3, 0) }, checks: [...ERR, mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });
add('LOAD', K.LOAD, { name: 'device 3, channels redirected', why: ERR_CH_WHY, data: nameX, stub: { pre: [...toScreen, ...setlfs(1, 3, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) }, checks: [done(), ...ERR, mem(0x99, 1, 'DFLTN $99'), mem(0x9A, 1, 'DFLTO $9A')] });

// IERROR: the error number in X ---------------------------------------------------
add('BASIC RAM vectors $0300-$030B (chaining)', 0x0300, {
  name: 'IERROR hook sees the error number',
  why: 'Mapping: BASIC enters IERROR ($0300) with the error number in X (10 NEXT WITHOUT FOR, 11 SYNTAX, 17 UNDEF\'D STATEMENT...). A wedge on IERROR logs X and jumps on. Compared: the numbers seen for NEXT, an undefined GOTO and a syntax error (calls with X >= $80, which mean READY, are not logged), and the screen.',
  data: () => ({ [HOOK]: [0x48, 0x8A, 0x30, 0x09, 0xAC, 0x34, 0xC8, 0x99, 0x31, 0xC8, 0xEE, 0x34, 0xC8, 0x68, ...JMPI(0xCD00)] }),
  // PHA; TXA; BMI +9 (X >= $80: no error, READY); LDY $C834; STA $C831,Y; INC $C834; PLA; JMP ($CD00)
  stub: { pre: [...poke(0xC831, [0, 0, 0, 0]), ...copy(0x0300, 0xCD00, 2), ...poke(0x0300, [HOOK & 0xFF, HOOK >> 8])], ret: true },
  basic: m => { m.until(() => m.peek(DONE) === 0xA5, 100); m.frames(5); m.type('\x93NEXT\rGOTO 9\rPRINT )\r'); m.frames(30); },
  checks: [mem(0xC831, 3, 'error numbers seen by IERROR'), screen()],
});

// ---- Round 2: more BASIC and KERNAL addresses that programs call ------------
// Chosen from what real programs SYS/JSR/JMP into (asm6502 and c64-basic
// corpora): the BASIC error/ready exits, the parser helpers, PTRGET, FIN,
// the trigonometric group, RND, $E1D4 (SYS57812"NAME",8,1), the cursor
// entries $E50C/$E510, LOAD at $F4A7 and SAVE at $F5EA with the pointers
// already set, and the KERNAL "I/O ERROR #n" message.
const sysRun = (code, typed = '\x93SYS51968\r', frames = 40) => ({ data: () => sysStub(code), basic: m => { m.type(typed); m.frames(frames); } });
const textAt = (bytes, back = 0) => ({ data: TXT(bytes), pre: poke(0x7A, [(DATA - back) & 0xFF, (DATA - back) >> 8]) });
B('ERROR', 0xA437, 'ERROR', { name: 'JMP $A437 with X = 22 (TYPE MISMATCH)', why: 'Mapping: $A437 is BASIC\'s error entry (it jumps through IERROR, $0300) with the error number in X. Compared: the screen.', ...sysRun([0xA2, 22, ...JMP(0xA437)]), checks: [screen()] });
B('READY', 0xA474, 'READY', { name: 'JMP $A474 from a SYS', why: 'Mapping: $A474 prints READY. and enters the main loop. Compared: the screen.', ...sysRun(JMP(0xA474)), checks: [screen()] });
B('LNKPRG', 0xA533, 'LNKPRG', { name: 'relink a program with broken links', why: 'Mapping: $A533 (LINKPRG) rebuilds the line links of the BASIC program from TXTTAB. Compared: the program bytes $0801-$0820 after the call.', basic: m => { m.type('\x93NEW\r10 PRINT\r20 REM AB\r'); m.frames(5); m.poke(0x0801, [0x55, 0x55]); m.poke(0xCB00, [...JSR(0xA533), ...RTS]); m.type('SYS51968\r'); m.frames(20); }, checks: [mem(0x0801, 32, 'program $0801-$0820')] });
B('CRDO', 0xAAD7, 'CRDO', { name: 'after "AB"', why: 'Mapping: $AAD7 prints a carriage return (to the current output). Compared: cursor row and column.', stub: { clear: true, pre: [...call(K.CHROUT, { A: 0x41 }), ...call(K.CHROUT, { A: 0x42 })], main: c => call(c) }, checks: [mem(0xD6, 1, 'row $D6'), mem(0xD3, 1, 'column $D3')] });
B('FRMEVL', 0xAD9E, 'FRMEVL', { name: 'text "2*3+1"', why: 'Mapping: $AD9E evaluates any expression at TXTPTR into FAC1 (numeric) and sets VALTYP ($0D). ' + FAC_WHY + ' Compared: FAC1, VALTYP, TXTPTR.', data: TXT([0x32, 0xAC, 0x33, 0xAA, 0x31, 0]), stub: { pre: atText, main: c => call(c) }, checks: [...facChecks(), mem(0x0D, 1, 'VALTYP $0D'), word(0x7A, 'TXTPTR $7A/B')] });
B('CHKCLS', 0xAEF7, 'CHKCLS', { name: 'text ")5"', why: 'Mapping: $AEF7 checks for ")" at TXTPTR and reads the next character. Compared: A, TXTPTR.', data: TXT([0x29, 0x35, 0]), stub: { pre: atText, main: c => call(c) }, checks: [reg('A'), word(0x7A, 'TXTPTR $7A/B')] });
B('CHKOPN', 0xAEFA, 'CHKOPN', { name: 'text "(5"', why: 'Mapping: $AEFA checks for "(" at TXTPTR and reads the next character. Compared: A, TXTPTR.', data: TXT([0x28, 0x35, 0]), stub: { pre: atText, main: c => call(c) }, checks: [reg('A'), word(0x7A, 'TXTPTR $7A/B')] });
B('SNERR', 0xAF08, 'SNERR', { name: 'JMP $AF08', why: 'Mapping: $AF08 reports ?SYNTAX ERROR (used by BASIC extensions). Compared: the screen.', ...sysRun(JMP(0xAF08)), checks: [screen()] });
B('PTRGET', 0xB08B, 'PTRGET', { name: 'variable "AB"', why: 'Mapping: $B08B (PTRGET) reads a variable name at TXTPTR, finds or creates the variable and returns its address in A (low) / Y (high), also in VARPNT ($47/$48); the name is left in $45/$46. Compared: $45/$46, the returned address relative to VARTAB, TXTPTR.', data: TXT([0x41, 0x42, 0]), stub: { pre: atText, main: c => call(c) }, checks: [mem(0x45, 2, 'VARNAM $45/6'), value('A/Y - VARTAB', s => ((s.regs.A | (s.regs.Y << 8)) - (s.ram(0x2D) | (s.ram(0x2E) << 8))) & 0xFFFF, v => String(v)), word(0x7A, 'TXTPTR $7A/B')] });
B('FCERR', 0xB248, 'FCERR', { name: 'JMP $B248', why: 'Mapping: $B248 reports ?ILLEGAL QUANTITY ERROR. Compared: the screen.', ...sysRun(JMP(0xB248)), checks: [screen()] });
B('GTBYTC', 0xB79B, 'GTBYTC', { name: 'text ",77"', why: 'Mapping: $B79B reads the next character (CHRGET) and evaluates a byte expression into X (as GETBYT, $B79E). Compared: X, TXTPTR.', data: TXT([0x2C, 0x37, 0x37, 0]), stub: { pre: atText, main: c => call(c) }, checks: [reg('X'), word(0x7A, 'TXTPTR $7A/B')] });
B('FIN', 0xBCF3, 'FIN', { name: 'text "1.5E3"', why: 'Mapping: $BCF3 (FIN) converts the number at TXTPTR to FAC1; it is entered after CHRGET with the first character in A. ' + FAC_WHY + ' Compared: FAC1, TXTPTR.', data: TXT([0x31, 0x2E, 0x35, 0x45, 0x33, 0]), stub: { pre: poke(0x7A, [(DATA - 1) & 0xFF, (DATA - 1) >> 8]), main: c => [...JSR(0x0073), ...JSR(c)] }, checks: [...facChecks(), word(0x7A, 'TXTPTR $7A/B')] });
const fn1 = (entry, addr, label, x) => B(entry, addr, label, { name: `FAC ${x}`, why: `Mapping: ${entry} (${hex(addr, 4)}) replaces FAC1 by ${entry}(FAC1). ${FAC_WHY} Compared: FAC1.`, stub: { pre: setFac(x), main: c => call(c) }, checks: facChecks() });
fn1('RND', 0xE097, 'RND', 1);
fn1('COS', 0xE264, 'COS', 0.5);
fn1('SIN', 0xE26B, 'SIN', 0.5);
fn1('TAN', 0xE2B4, 'TAN', 0.5);
fn1('ATN', 0xE30E, 'ATN', 0.5);
add('LOAD/SAVE parameters ($E1D4)', 0xE1D4, { name: 'text "AB",8,1', why: 'Mapping: $E1D4 reads the LOAD/SAVE parameters "name",device,secondary from the BASIC text (programs do SYS57812"NAME",8,1 before calling LOAD or SAVE) and sets them as SETNAM/SETLFS do. Compared: $B7 (name length), the name bytes, $BA (device), $B9 (secondary), TXTPTR.', data: TXT([0x22, 0x41, 0x42, 0x22, 0x2C, 0x38, 0x2C, 0x31, 0]), stub: { pre: atText, main: call(0xE1D4) }, checks: [mem(0xB7, 1, 'FNLEN $B7'), value('name', s => { const a = s.ram(0xBB) | (s.ram(0xBC) << 8); return s.range(a, s.ram(0xB7)); }, v => JSON.stringify(v)), mem(0xBA, 1, 'FA $BA'), mem(0xB9, 1, 'SA $B9'), word(0x7A, 'TXTPTR $7A/B')] });
add('Cursor position ($E50C/$E510)', 0xE50C, { name: 'X = 5, Y = 10', why: 'Mapping: $E50C sets the cursor to row X, column Y (the setting half of PLOT). Compared: $D6, $D3, the line pointer $D1/$D2.', stub: { clear: true, main: call(0xE50C, { X: 5, Y: 10 }) }, checks: [mem(0xD6, 1, 'row $D6'), mem(0xD3, 1, 'column $D3'), word(0xD1, 'line $D1/2')] });
add('Cursor position ($E50C/$E510)', 0xE510, { name: 'POKE 214,7: POKE 211,3', why: 'Mapping: $E510 sets the cursor from $D6 (row) and $D3 (column) (POKE214,R:POKE211,C:SYS58640). Compared: $D6, $D3, the line pointer $D1/$D2.', stub: { clear: true, pre: [...poke(0xD6, [7]), ...poke(0xD3, [3])], main: call(0xE510) }, checks: [mem(0xD6, 1, 'row $D6'), mem(0xD3, 1, 'column $D3'), word(0xD1, 'line $D1/2')] });
add('LOAD', K.LOAD, { name: 'X/Y kept in $C3/$C4', why: 'Mapping: LOAD stores the load address X/Y in $C3/$C4 before going through ILOAD (a wedge on $0330 reads it there). Compared: $C3/$C4, carry, A (device 3: 9).', data: nameX, stub: { pre: [...setlfs(1, 3, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0x34, Y: 0x12 }) }, checks: [word(0xC3, '$C3/$C4'), ...ERR] });
add('LOAD', 0xF4A7, { name: '$F4A7 with $93 set, device 3', why: 'Mapping: $F4A7 is LOAD after the A -> $93 store (SYS62631 after POKE147,0). Compared: carry, A (9).', data: nameX, stub: { pre: [...setlfs(1, 3, 0), ...setnam(1), ...poke(0x93, [0])], main: call(0xF4A7) }, checks: [done(), ...ERR] });
add('SAVE', K.SAVE, { name: 'pointers kept in $C1/$C2 and $AE/$AF', why: 'Mapping: SAVE leaves the start (from the zero-page pointer in A) in $C1/$C2 and the end+1 (X/Y) in $AE/$AF before going through ISAVE. Compared: $C1/$C2, $AE/$AF, carry, A (device 3: 9).', data: nameX, stub: { pre: saveSetup(3, 1), main: call(K.SAVE, { A: 0xFB, X: 0x20, Y: 0x10 }) }, checks: [word(0xC1, '$C1/$C2'), word(0xAE, '$AE/$AF'), ...ERR] });
add('SAVE', 0xF5EA, { name: '$F5EA with the pointers set, device 3', why: 'Mapping: $F5EA continues SAVE through ISAVE with the pointers already in $C1/$C2 and $AE/$AF (SYS62954 after the POKEs). Compared: carry, A (9).', data: nameX, stub: { pre: [...saveSetup(3, 1), ...poke(0xC1, [0, 0x10, ]), ...poke(0xAE, [0x20, 0x10])], main: call(0xF5EA) }, checks: [done(), ...ERR] });
add('SETMSG', K.SETMSG, { name: 'error messages on ($40): LOAD device 3', why: 'PRG: with bit 6 of the message flag set ($9D, SETMSG $40) the KERNAL prints "I/O ERROR #n" on an I/O error. Compared: the screen, carry, A.', data: nameX, stub: { clear: true, pre: [...call(K.SETMSG, { A: 0x40 }), ...setlfs(1, 3, 0), ...setnam(1)], main: call(K.LOAD, { A: 0, X: 0, Y: 0x10 }) }, checks: [screen(), ...ERR] });
B('NEWSTT', 0xA7AE, 'NEWSTT', { name: 'JMP $A7AE after SYS', why: 'Mapping: $A7AE (NEWSTT) carries on with the next BASIC statement; a SYS routine can leave through it. Compared: the screen after SYS51968:PRINT"OK" with the routine ending in JMP $A7AE.', ...sysRun(JMP(0xA7AE), '\x93SYS51968:PRINT"OK"\r'), checks: [screen()] });
