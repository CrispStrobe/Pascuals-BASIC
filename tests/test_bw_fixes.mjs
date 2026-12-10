// Tests for the Brickwright fork's fixes (READ/DATA after ": ", RND(0),
// $DC00 after the keyboard scan) plus a small BASIC regression set, run on
// the floooh/chips C64 core.
//
//   BW_CHIPS=<dir with bw-chips.mjs> CHARGEN=<chargen.bin> node tests/test_bw_fixes.mjs [filter]
import { boot } from './chips_c64.mjs';

const filter = process.argv[2] || '';
const cases = [];
const test = (name, fn) => cases.push({ name, fn });

const m = await boot();

// ---------------- boot ----------------
test('boot banner', () => {
  const t = m.text();
  return [/\*\*\*\* PASCUAL'S BASIC \*\*\*\*/.test(t) && /64K RAM SYSTEM  38911 BASIC BYTES FREE/.test(t) && /READY\./.test(t), t];
});

// ---------------- fix a: READ finds DATA after ": " ----------------
const readCases = [
  ['READ A$: DATA X', '10 READ A$: DATA X\n20 PRINT "R=";A$', 'R=X'],
  ['READ A$:DATA X (no space)', '10 READ A$:DATA X\n20 PRINT "R=";A$', 'R=X'],
  ['READ A,B:  DATA 3, 4 (two spaces)', '10 READ A,B:  DATA 3, 4\n20 PRINT "S=";A+B', 'S= 7'],
  ['DATA after PRINT ": "', '10 READ A: PRINT "A=";A: DATA 5', 'A= 5'],
  ['DATA 1: DATA 2', '10 DATA 1: DATA 2\n20 READ A,B: PRINT "AB=";A;B', 'AB= 1  2'],
  ['DATA on later lines', '10 READ A$,B$,C\n20 PRINT A$;B$;C\n30 DATA "HI",THERE\n40 DATA  -2.5', 'HITHERE-2.5'],
  ['RESTORE', '10 READ A: RESTORE: READ B: PRINT "AB=";A;B\n20 DATA 9', 'AB= 9  9'],
  ['loop over DATA', '10 FOR I=1 TO 4: READ X: S=S+X: NEXT: PRINT "S=";S: END\n20 DATA 1,2\n30 GOTO 10: DATA 3,4', 'S= 10'],
  ['READ into new variables after an expression', '10 X=Q+1: READ Q,R: PRINT "QR=";Q;R;X: DATA 6,7', 'QR= 6  7  1'],
  ['OUT OF DATA still reported', '10 READ A,B: DATA 1', '?OUT OF DATA  ERROR IN 10'],
];
for (const [name, prog, want] of readCases)
  test(`READ/DATA: ${name}`, () => { const out = m.run(prog); return [out.includes(want) && (want.startsWith('?') || !/ERROR/.test(out)), out]; });

// ---------------- fix b: RND(0) varies ----------------
test('RND(0) gives varying values in [0,1)', () => {
  const out = m.run(`10 DIM A(19): FOR I=0 TO 19: A(I)=RND(0): FOR J=1 TO I*3: NEXT J,I
20 N=0: B=0: FOR I=0 TO 19: IF A(I)<0 OR A(I)>=1 THEN B=B+1
30 FOR J=0 TO I-1: IF A(J)=A(I) THEN N=N+1
40 NEXT J,I: PRINT "DUP";N;"BAD";B`);
  const r = /DUP (\d+) {1,2}BAD (\d+)/.exec(out.replace(/\s+/g, ' '));
  return [r && Number(r[1]) <= 2 && Number(r[2]) === 0, out];
});
test('RND(0) in direct mode differs between calls', () => {
  m.clear(); m.type('PRINT RND(0)\r'); m.waitReady(); m.frames(7); m.type('PRINT RND(0)\r'); m.waitReady();
  const vals = m.screen().filter(r => /^ \.?\d/.test(r));
  return [vals.length === 2 && vals[0] !== vals[1], vals.join(' | ')];
});
test('RND(-1) reseeds, RND(1) sequence repeats', () => {
  const out = m.run('10 X=RND(-3): A=RND(1): B=RND(1)\n20 X=RND(-3): C=RND(1): D=RND(1)\n30 PRINT A=C AND B=D; A<>B; A>0 AND A<1');
  return [/^ ?-1 +-1 +-1/.test(out), out];
});
test('RND(1) values in [0,1) and spread', () => {
  const out = m.run('10 L=1: H=0: FOR I=1 TO 200: R=RND(1): IF R<L THEN L=R\n20 IF R>H THEN H=R\n30 NEXT: PRINT L<.05; H>.95; L>=0; H<1');
  return [/^ ?-1 +-1 +-1 +-1/.test(out), out];
});

// ---------------- fix c: $DC00 after the keyboard scan ----------------
test('PEEK(56320) = 127 with no joystick', () => {
  m.clear(); m.type('PRINT PEEK(56320)\r'); m.waitReady();
  const t = m.text();
  return [/^ 127$/m.test(t), t.split('\n').filter(r => r.trim()).join(' | ')];
});
test('joystick port 2 reads through PEEK(56320)', () => {
  const got = [];
  for (const [mask, want] of [[1, 126], [2, 125], [4, 123], [8, 119], [16, 111], [0, 127]]) {
    m.joystick(0, mask); m.frames(2);
    m.clear(); m.type('PRINT PEEK(56320)\r'); m.waitReady();
    const v = (m.text().match(/^ (\d+)$/m) || [])[1];
    got.push(`${mask}:${v}`);
    if (Number(v) !== want) { m.joystick(0, 0); return [false, got.join(' ')]; }
  }
  return [true, got.join(' ')];
});
test('joystick read in a running program (WAIT-free loop)', () => {
  m.joystick(0, 8);
  const out = m.run('10 J=0: FOR I=1 TO 50: J=J OR (127-(PEEK(56320) AND 127)): NEXT: PRINT "J=";J');
  m.joystick(0, 0);
  return [/J= 8\b/.test(out), out];
});
test('keyboard still works after the scan change', () => {
  m.clear(); m.type('PRINT "KEYS OK";2+3\r'); m.waitReady();
  return [/KEYS OK 5/.test(m.text()), m.text().split('\n').filter(r => r.trim()).join(' | ')];
});

// ---------------- upstream #1: LOAD"X",8,1 sets 45/46 in direct mode ----------------
// The disk is replaced by a stub on the ILOAD vector ($0330) that "loads"
// nothing and returns the end address in X/Y with C=0, as LOAD does. That is
// enough to exercise what BASIC's LOAD does after the KERNAL LOAD (VARTAB,
// relink, CLR), which is where the bug was.
const LOADPROG = `10 A=1: B=2: C$="XYZ"
20 DIM D(20)
30 FOR I=0 TO 20: D(I)=I: NEXT
40 GOSUB 100: PRINT "DONE";A+B+D(20)
50 END
100 PRINT "SUB";: RETURN`;
const vartab = () => m.peek(45) + 256 * m.peek(46);
const ILOAD = [m.peek(0x0330), m.peek(0x0331)];
const unStub = () => ILOAD.forEach((b, i) => m.M._bw_mem_write(m.h, 0x0330 + i, b));
function loadStub(end) {
  // LDX #<end : LDY #>end : CLC : RTS at $C000, ILOAD -> $C000
  [0xA2, end & 255, 0xA0, end >> 8, 0x18, 0x60].forEach((b, i) => m.M._bw_mem_write(m.h, 0xC000 + i, b));
  m.M._bw_mem_write(m.h, 0x0330, 0x00); m.M._bw_mem_write(m.h, 0x0331, 0xC0);
}
function typedProgram() {
  m.type('NEW\r'); m.waitReady(200); m.clear();
  for (const line of LOADPROG.split('\n')) m.type(line + '\r');
  const end = vartab();
  const bytes = []; for (let a = 0x0801; a < end; a++) bytes.push(m.peek(a));
  m.type('NEW\r'); m.waitReady(200);
  bytes.forEach((b, i) => m.M._bw_mem_write(m.h, 0x0801 + i, b));
  return end;
}
for (const sa of ['', ',1', ',2'])
  test(`#1 LOAD"X",8${sa} in direct mode sets 45/46 to the end of the load`, () => {
    const end = typedProgram();
    loadStub(end);
    m.clear(); m.type(`LOAD"X",8${sa}\r`); m.waitReady();
    const vt = vartab();
    m.clear(); m.type('RUN\r'); m.waitReady();
    const out = m.text().split('\n').filter(r => r.trim()).join(' | ');
    m.type('NEW\r'); m.waitReady(200); unStub();
    return [vt === end && /SUBDONE 23/.test(out) && !/ERROR/.test(out), `end=${end} 45/46=${vt} | ${out}`];
  });
test('#1 LOAD"X",8,1 in a program leaves 45/46 alone and goes on', () => {
  loadStub(0xC123);
  const out = m.run('10 V=PEEK(45)+256*PEEK(46): IF A=0 THEN A=1: LOAD"X",8,1\n20 PRINT "AFTER";A;V=PEEK(45)+256*PEEK(46)');
  unStub();
  return [/AFTER 1 -1/.test(out) && !/ERROR/.test(out), out];
});

// ---------------- upstream #2: STOP ($FFE1) leaves $DC00 alone ----------------
test('#2 $DC00 after STOP, at rest and after POKE 56320,255 (issue program)', () => {
  const out = m.run(`10 for i=0 to 14:read b:poke 49408+i,b:next
20 data 169,255,141,0,220,32,225,255,173,0,220,141,0,192,96
30 sys 49408:print "after stop:";peek(49152)
40 print "idle read:";peek(56320)
50 poke 56320,255:print "basic:";peek(56320)`.toUpperCase());
  // Line 50 races with the keyboard scan in the IRQ, which selects row 7
  // ($7F) 60 times a second on a stock C64 too, so it is checked below by
  // counting rather than by one read.
  return [/AFTER STOP: 255/.test(out) && /IDLE READ: 127/.test(out) && /BASIC: (255|127)/.test(out), out];
});
test('#2 POKE 56320,255 then PEEK(56320) in BASIC reads 255 unless an IRQ intervenes', () => {
  // Before the fix every read gave the keyboard row (0, later 127): BASIC
  // calls STOP between statements. Now only the 60 Hz scan can intervene
  // (stock ROMs on the same core: about 80 of 100; these ROMs: about 50).
  const out = m.run('10 FOR I=1 TO 100: POKE 56320,255: IF PEEK(56320)=255 THEN N=N+1\n20 NEXT: PRINT "N=";N');
  const n = Number((/N= (\d+)/.exec(out) || [])[1]);
  return [n >= 25, out];
});
test('#2 RUN/STOP still breaks a running program', () => {
  m.type('NEW\r'); m.waitReady(200); m.clear();
  m.type('10 GOTO 10\r'); m.type('RUN\r'); m.frames(20);
  m.M._bw_key_down(m.h, 0x03); m.frames(10); m.M._bw_key_up(m.h, 0x03);
  const ok = m.waitReady(300);
  const t = m.text().split('\n').filter(r => r.trim()).join(' | ');
  return [ok && /BREAK IN 10/.test(t), t];
});

// ---------------- upstream #4: ID blocks at fixed offsets ----------------
// "PBAS" at $BFF0 (offset $1FF0 of basic_c64.bin) and "PKRN" at $E1C0
// (offset $01C0 of kernal_c64.bin), each followed by a NUL-terminated ASCII
// version (README, "Identifying the ROM").
for (const [name, base, id] of [['BASIC', 0xBFF0, 'PBAS'], ['KERNAL', 0xE1C0, 'PKRN']])
  test(`#4 ${name} ID block "${id}" + version at $${base.toString(16).toUpperCase()}`, () => {
    let s = '';
    for (let a = base; a < base + 32; a++) { const b = m.peek(a); if (!b) break; s += String.fromCharCode(b); }
    const v = s.slice(4);
    return [s.startsWith(id) && /^[\x21-\x7E]{1,11}$/.test(v) && m.peek(base + s.length) === 0, JSON.stringify(s)];
  });

// ---------------- graphics characters typed inside quotes ----------------
// A stock C64 stores C=+key graphics as PETSCII $A0-$BF (they show as screen
// codes $60-$7F, which the line reader must map back to $A0-$BF, not
// $E0-$FF), keeps C=+* ($DF), C=+- ($DC) and the SHIFT symbol graphics
// ($DB, $DD, $C0, $A9, $BA), and reads pi back as $FF.
function quotedLine(keys, buf) {
  m.type('NEW\r'); m.waitReady(200); m.clear();
  m.type('10 A$="');
  for (const [mods, k] of keys) {
    mods.forEach(x => m.M._bw_key_down(m.h, x)); m.frames(4);
    m.M._bw_key_down(m.h, k); m.frames(4); m.M._bw_key_up(m.h, k); m.frames(2);
    mods.forEach(x => m.M._bw_key_up(m.h, x)); m.frames(3);
  }
  if (buf) { buf.forEach((c, i) => m.M._bw_mem_write(m.h, 0x0277 + i, c)); m.M._bw_mem_write(m.h, 0xC6, buf.length); m.frames(5); }
  m.type('"\r'); m.frames(5);
  const b = []; for (let a = 0x0809; a < 0x0820; a++) { const v = m.peek(a); if (v === 0x22 || !v) break; b.push(v); }
  m.type('NEW\r'); m.waitReady(200);
  return b.map(v => v.toString(16).toUpperCase()).join(' ');
}
const CBM = 0x0F;
test('C= graphics keys inside quotes are stored as on the C64', () => {
  const got = quotedLine([[[CBM], 0x41], [[CBM], 0x56], [[CBM], 0x2A], [[CBM], 0x2D], [[CBM], 0x40], [[CBM], 0x2B]]);
  return [got === 'B0 BE DF DC A4 A6', got];   // C=+A C=+V C=+* C=+- C=+@ C=++
});
test('graphics characters from the keyboard buffer inside quotes', () => {
  const got = quotedLine([], [0xB0, 0xBF, 0xDF, 0xDB, 0xDD, 0xDE, 0xC0, 0xA9, 0xBA]);
  return [got === 'B0 BF DF DB DD FF C0 A9 BA', got];
});
test('LIST shows pi typed inside quotes as pi', () => {
  m.type('NEW\r'); m.waitReady(200); m.clear();
  m.type('10 A$="'); m.M._bw_mem_write(m.h, 0x0277, 0xDE); m.M._bw_mem_write(m.h, 0xC6, 1); m.frames(5); m.type('"\r');
  m.clear(); m.type('LIST\r'); m.waitReady();
  const row = [...Array(120)].map((_, c) => m.peek(0x0400 + c));
  const ok = row.indexOf(0x5E) > 0;   // screen code $5E = pi
  m.type('NEW\r'); m.waitReady(200);
  return [ok, row.slice(40, 60).map(v => v.toString(16)).join(' ')];
});

// ---------------- BASIC RAM vectors $0300-$030B ----------------
// IERROR IMAIN ICRNCH IQPLOP IGONE IEVAL: BASIC enters each routine through
// its vector, so a wedge that counts its calls and jumps on to the old value
// sees every one of them, and BASIC keeps working.
test('BASIC vectors $0300-$030B: all six can be wedged and chained', () => {
  const W = 0xC000, CNT = 0xC0F0, OLD = 0xC0E0;
  for (let k = 0; k < 6; k++) {
    const h = W + 16 * k;
    // PHP PHA INC CNT+k PLA PLP JMP (OLD+2k)
    [0x08, 0x48, 0xEE, (CNT + k) & 255, (CNT + k) >> 8, 0x68, 0x28, 0x6C, (OLD + 2 * k) & 255, (OLD + 2 * k) >> 8]
      .forEach((b, i) => m.M._bw_mem_write(m.h, h + i, b));
    m.M._bw_mem_write(m.h, CNT + k, 0);
    m.M._bw_mem_write(m.h, OLD + 2 * k, m.peek(0x0300 + 2 * k));
    m.M._bw_mem_write(m.h, OLD + 2 * k + 1, m.peek(0x0301 + 2 * k));
  }
  const saved = [...Array(12)].map((_, i) => m.peek(0x0300 + i));
  for (let k = 0; k < 6; k++) { m.M._bw_mem_write(m.h, 0x0300 + 2 * k, (W + 16 * k) & 255); m.M._bw_mem_write(m.h, 0x0301 + 2 * k, (W + 16 * k) >> 8); }
  const out = m.run('10 PRINT "V";1+2\n20 LIST 10');
  m.clear(); m.type('PRINT 1/0\r'); m.waitReady();
  const err = m.text().split('\n').filter(r => r.trim()).join(' | ');
  const n = [...Array(6)].map((_, k) => m.peek(CNT + k));
  saved.forEach((b, i) => m.M._bw_mem_write(m.h, 0x0300 + i, b));
  const inRom = saved.every((b, i) => i % 2 === 0 || b >= 0xA0);
  return [n.every(c => c > 0) && /V 3/.test(out) && /10 PRINT "V";1\+2/.test(out) && /DIVISION BY ZERO/.test(err) && inRom,
    `calls ${n.join(' ')} | ${out.replace(/\n/g, ' | ')} | ${err}`];
});

// ---------------- maths after the constants moved ----------------
// The 5-byte constants of LOG/SQR/EXP/FOUT live in free gaps now and the
// documented entry points ($B1BF AYINT, $B391 GIVAYF, $B867 FADD, $BA28
// FMULT, $BB0F FDIV, $BBA2 MOVFM, $BBD4 MOVMF, $BC5B FCOMP) are trampolines.
// Expected text: the original ROMs on the same core.
test('maths: LOG SQR EXP SIN COS TAN ATN and number output', () => {
  const out = m.run(`10 PRINT LOG(2);SQR(2);EXP(1);LOG(10)
20 PRINT 1E9;123456789;999999999;99999999.9;1E10
30 PRINT .5+.5;INT(2.5);-1/2;SQR(.5);2^.5
40 PRINT SIN(1);COS(1);TAN(1);ATN(1);EXP(-1)
50 PRINT 1/3;100000;12345.678;-0.001;3E-5;-32768;INT(-32768.5)`);
  const want = ' .693147181  1.41421356  2.71828183  2.3\n0258509\n 1E+09  123456789  999999999  99999999.9\n  1E+10\n 1  2 -.5  .707106781  1.41421356\n .841470985  .540302306  1.55740772  .78\n5398163  .367879441\n .333333333  100000  12345.678 -1E-03  3\nE-05 -32768 -32769\nREADY.';
  return [out === want, out];
});
test('documented maths entry points called by SYS', () => {
  // GIVAYF ($B391) with A/Y = 0/100 -> FAC; MOVMF ($BBD4) -> $C100;
  // MOVFM ($BBA2) from $C100; FMULT ($BA28) by the copy -> 10000; AYINT ($B1BF)
  const code = [0xA9, 0, 0xA0, 100, 0x20, 0x91, 0xB3, 0xA2, 0x00, 0xA0, 0xC1, 0x20, 0xD4, 0xBB,
    0xA9, 0x00, 0xA0, 0xC1, 0x20, 0xA2, 0xBB, 0xA9, 0x00, 0xA0, 0xC1, 0x20, 0x28, 0xBA, 0x20, 0xBF, 0xB1,
    0xA5, 0x64, 0x8D, 0x10, 0xC1, 0xA5, 0x65, 0x8D, 0x11, 0xC1, 0x60];
  code.forEach((b, i) => m.M._bw_mem_write(m.h, 0xC000 + i, b));
  const out = m.run('10 SYS 49152: PRINT PEEK(49424)*256+PEEK(49425)');
  return [/^ 10000$/m.test(out), out];
});

// ---------------- general regressions ----------------
const progs = [
  ['FOR/NEXT with STEP', '10 FOR I=10 TO 1 STEP -3: PRINT I;: NEXT: PRINT', ' 10  7  4  1'],
  ['nested loops', '10 FOR I=1 TO 3: FOR J=1 TO 3: S=S+I*J: NEXT J,I: PRINT "S=";S', 'S= 36'],
  ['strings', '10 A$="HELLO": B$=MID$(A$,2,3)+LEFT$(A$,1)+RIGHT$(A$,2)\n20 PRINT B$;LEN(B$);ASC(A$);CHR$(65);STR$(12);VAL("3.5")*2', 'ELLHLO 6  72 A 12 7'],
  ['string arrays + concatenation', '10 DIM N$(3): FOR I=0 TO 3: N$(I)=CHR$(65+I)+"X": NEXT\n20 FOR I=3 TO 0 STEP -1: T$=T$+N$(I): NEXT: PRINT T$', 'DXCXBXAX'],
  ['2-D arrays', '10 DIM A(4,4): FOR I=0 TO 4: FOR J=0 TO 4: A(I,J)=I*J: NEXT J,I\n20 PRINT A(3,4)+A(4,4)', ' 28'],
  ['integer variables', '10 A%=7.9: B%=-7.9: PRINT A%;B%;A%/2', ' 7 -8  3.5'],
  ['GOSUB/RETURN', '10 GOSUB 100: GOSUB 100: PRINT "N=";N: END\n100 N=N+1: GOSUB 200: RETURN\n200 N=N*10: RETURN', 'N= 110'],
  ['ON GOTO / IF THEN', '10 FOR I=1 TO 3: ON I GOTO 20,30,40\n20 PRINT "A";: GOTO 50\n30 PRINT "B";: GOTO 50\n40 PRINT "C";\n50 NEXT: IF I=4 THEN PRINT "!"', 'ABC!'],
  ['DEF FN + math', '10 DEF FN F(X)=X*X+1: PRINT FN F(3); INT(-2.5); ABS(-4); SQR(16);\n20 PRINT INT(SIN(0)*100)', ' 10 -3  4  4  0'],
  ['PEEK/POKE RAM', '10 POKE 49152,123: PRINT PEEK(49152)', ' 123'],
  ['TI advances', '10 T=TI: FOR I=1 TO 300: NEXT: PRINT TI>T', '-1'],
];
for (const [name, prog, want] of progs)
  test(`BASIC: ${name}`, () => { const out = m.run(prog); return [out.includes(want) && !/ERROR/.test(out), out]; });

let fail = 0, n = 0;
for (const { name, fn } of cases) {
  if (filter && !name.includes(filter)) continue;
  n++;
  let ok, info;
  try { [ok, info] = fn(); } catch (e) { ok = false; info = e.stack; }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '\n     ' + String(info).replace(/\n/g, '\n     ')}`);
  if (!ok) fail++;
}
console.log(`\n${n - fail}/${n} passed`);
m.destroy();
process.exit(fail ? 1 : 0);
