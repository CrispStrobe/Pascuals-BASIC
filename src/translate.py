#!/usr/bin/env python3
"""Traductor MACRO-10 -> ca65 v2. Macros calcadas de los DEFINE originales del fuente."""
import re, sys
SRC, OUT = "m6502_cbm.asm", "basic_cbm.s"
C64 = True  # target: BASIC en $A000, continuacion en $E000

PRELUDE = r"""; ============================================================
; Prologo ca65 - macros transcritas 1:1 de los DEFINE del fuente
; MIT de Microsoft (lineas 77-149, 1030, 1166 del aplanado CBM).
; ============================================================
.feature string_escapes
.macro LDAI v
 lda #<(v)
.endmacro
.macro LDXI v
 ldx #<(v)
.endmacro
.macro LDYI v
 ldy #<(v)
.endmacro
.macro CMPI v
 cmp #<(v)
.endmacro
.macro CPXI v
 cpx #<(v)
.endmacro
.macro CPYI v
 cpy #<(v)
.endmacro
.macro ADCI v
 adc #<(v)
.endmacro
.macro SBCI v
 sbc #<(v)
.endmacro
.macro ANDI v
 and #<(v)
.endmacro
.macro ORAI v
 ora #<(v)
.endmacro
.macro EORI v
 eor #<(v)
.endmacro
.macro LDADY p
 lda (p),y
.endmacro
.macro STADY p
 sta (p),y
.endmacro
.macro ADCDY p
 adc (p),y
.endmacro
.macro SBCDY p
 sbc (p),y
.endmacro
.macro CMPDY p
 cmp (p),y
.endmacro
.macro JMPD p
 jmp (p)
.endmacro
.macro LDWD p
 lda p
 ldy 1+(p)
.endmacro
.macro STWD p
 sta p
 sty 1+(p)
.endmacro
.macro LDWDI v
 lda #<(v)
 ldy #>(v)
.endmacro
.macro LDWX p
 lda p
 ldx 1+(p)
.endmacro
.macro STWX p
 sta p
 stx 1+(p)
.endmacro
.macro LDWXI v
 lda #<(v)
 ldx #>(v)
.endmacro
.macro LDXY p
 ldx p
 ldy 1+(p)
.endmacro
.macro STXY p
 stx p
 sty 1+(p)
.endmacro
.macro LDXYI v
 ldx #<(v)
 ldy #>(v)
.endmacro
.macro PSHWD p
 lda 1+(p)
 pha
 lda p
 pha
.endmacro
.macro PULWD p
 pla
 sta p
 pla
 sta 1+(p)
.endmacro
.macro CLR p
 lda #0
 sta p
.endmacro
.macro COM p
 lda p
 eor #255
 sta p
.endmacro
.macro INCW p
 .local sk
 inc p
 bne sk
 inc 1+(p)
sk:
.endmacro
.macro JEQ t
 bne *+5
 jmp t
.endmacro
.macro JNE t
 beq *+5
 jmp t
.endmacro
.macro BCCA t
 bcc t
.endmacro
.macro BCSA t
 bcs t
.endmacro
.macro BEQA t
 beq t
.endmacro
.macro BNEA t
 bne t
.endmacro
.macro BMIA t
 bmi t
.endmacro
.macro BPLA t
 bpl t
.endmacro
.macro BVCA t
 bvc t
.endmacro
.macro BVSA t
 bvs t
.endmacro
.macro SKIP1
 .byte $24
.endmacro
.macro SKIP2
 .byte $2C
.endmacro
.macro ADR v
 .word v
.endmacro
.macro DT s
 .byte s
.endmacro
.macro DC s
 .repeat .strlen(s)-1, i
 .byte .strat(s,i)
 .endrepeat
 .byte .strat(s,.strlen(s)-1) | $80
.endmacro
.macro DCI s
 Q .set Q+1
 DC s
.endmacro
.macro DCE s
 Q .set Q+2
 DC s
.endmacro
.macro ACRLF
 .byte 13,10
.endmacro
.macro SYNCHK v
 lda #v
 jsr SYNCHR
.endmacro
; ============================================================
"""

text = open(SRC, encoding="latin-1").read()

# [C64] Pantalla de arranque al estilo C64. El banner del upstream MIT
# (REALIO=3, generado por flatten.py) es:
#     DT"### COMMODORE BASIC ###" + CR + CR + null
# Se reescribe aqui, en la capa de traduccion, sin tocar el upstream:
#   - CR inicial: linea en blanco encima del titulo.
#   - "### COMMODORE BASIC ###" -> nombre propio del proyecto (no se usa la
#     marca registrada de Commodore).
#   - " 64K RAM SYSTEM  " antes del null: queda en la misma linea que el
#     numero de bytes libres (que el arranque imprime justo despues), igual
#     que en el C64 real.
text = text.replace(
    '\tDT"### COMMODORE BASIC ###"\n\tEXP\t^O15\n\tEXP\t^O15\n\n\n\t0',
    '\tEXP\t^O15\n'
    '\tDT"       **** PASCUAL\'S BASIC ****"\n'
    '\tEXP\t^O15\n'
    '\tEXP\t^O15\n'
    '\tDT" 64K RAM SYSTEM  "\n'
    '\t0')

# [C64] " BASIC BYTES FREE" en vez de " BYTES FREE", como el C64 real. WORDS
# se imprime justo despues del numero de bytes libres en el arranque.
text = text.replace(
    'WORDS:\tDT" BYTES FREE"',
    'WORDS:\tDT" BASIC BYTES FREE"')

lines = text.splitlines()

# --- pasada 1: contar asignaciones por simbolo ---
ASSIGN = re.compile(r"^\s*([A-Za-z$.][A-Za-z0-9$.]*)\s*(==|=)\s*([^;\n]*)")
counts = {}
for ln in lines:
    m = ASSIGN.match(ln)
    if m:
        counts[m.group(1)] = counts.get(m.group(1), 0) + 1
multi = {s for s, c in counts.items() if c > 1}

def fix_ident(s):
    colon = s.endswith(":")
    name = s[:-1] if colon else s
    name = name[:6]  # MACRO-10: solo 6 caracteres significativos
    name = name.replace("$", "S_").replace(".", "_")
    return name + (":" if colon else "")

def fix_expr(e):
    lits = []
    def stash(m):
        lits.append("'" + m.group(1) + "'")
        return "\x01" + str(len(lits) - 1) + "\x01"
    e = re.sub(r'"(.)"', stash, e)
    e = re.sub(r"\^O([0-7]+)", lambda m: str(int(m.group(1), 8)), e)
    e = re.sub(r"\^D(\d+)", r"\1", e)
    e = e.replace("<", "(").replace(">", ")")
    e = e.replace("!", "|")
    e = re.sub(r"(?<![\w])\.(?=\+|\-|\s|$)", "*", e)  # '.' = PC actual
    e = re.sub(r"[A-Za-z$.][A-Za-z0-9$.]*", lambda m: fix_ident(m.group(0)), e)
    e = re.sub("\x01(\\d+)\x01", lambda m: lits[int(m.group(1))], e)
    return e

def split_comment(line):
    inq = False
    for i, c in enumerate(line):
        if c == '"':
            inq = not inq
        elif c == ";" and not inq:
            return line[:i], line[i:]
    return line, ""


RADIX = [10]
def conv_bare_octal(e):
    def f(m):
        tok = m.group(0)
        if any(c in "89" for c in tok):
            return tok  # no puede ser octal: dejar y avisar fuera
        return str(int(tok, 8))
    return re.sub(r"(?<![\w$#.])\d+\b", f, e)

KNOWN = set("""ADC AND ASL BCC BCS BEQ BIT BMI BNE BPL BRK BVC BVS CLC CLD CLI CLV CMP CPX CPY
DEC DEX DEY EOR INC INX INY JMP JSR LDA LDX LDY LSR NOP ORA PHA PHP PLA PLP ROL ROR RTI RTS SBC SEC SED
SEI STA STX STY TAX TAY TSX TXA TXS TYA LDAI LDXI LDYI CMPI CPXI CPYI ADCI SBCI ANDI ORAI EORI LDADY
STADY ADCDY SBCDY CMPDY JMPD LDWD STWD LDWDI LDWX STWX LDWXI LDXY STXY LDXYI PSHWD PULWD CLR COM INCW
JEQ JNE BCCA BCSA BEQA BNEA BMIA BPLA BVCA BVSA SKIP1 SKIP2 ADR DT DC DCI DCE ACRLF SYNCHK""".split())
out = [PRELUDE, "Q .set 0\n"]
i = 0
warn = []
DROP = re.compile(r"^\s*(TITLE|SUBTTL|SEARCH|SALL|PAGE|XLIST|LIST|PRINTX|NLIST|PURGE|\.X?CREF)(?!:)\b")

while i < len(lines):
    raw = lines[i].replace("\f", "")
    line = raw.rstrip()
    s = line.strip()

    # bloques COMMENT <delim> ... <delim>
    m = re.match(r"^\s*COMMENT\s+(\S)", s)
    if m:
        delim = m.group(1)
        out.append("; [COMMENT]")
        i += 1
        while i < len(lines) and delim not in lines[i]:
            out.append("; " + lines[i].replace("\f", ""))
            i += 1
        out.append("; [/COMMENT]")
        i += 1
        continue

    # bloques DEFINE: saltar hasta cerrar <...> (sustituidos por el prologo)
    if re.match(r"^\s*DEFINE\b", s):
        depth = 0
        started = False
        while i < len(lines):
            for c in lines[i]:
                if c == "<":
                    depth += 1
                    started = True
                elif c == ">":
                    depth -= 1
            i += 1
            if started and depth <= 0:
                break
        out.append("; [DEFINE original sustituido por macro del prologo]")
        continue

    if not s:
        out.append("")
        i += 1
        continue
    mrad = re.match(r"^\s*RADIX\s+(\d+)", s)
    if mrad:
        RADIX[0] = int(mrad.group(1))
        out.append("; [m10] " + s)
        i += 1
        continue
    if DROP.match(s):
        out.append("; [m10] " + s)
        i += 1
        continue

    line = re.sub(r"^([A-Za-z$._][A-Za-z0-9$._]*):!", r"\1:", line)
    code, comment = split_comment(line)
    if not code.strip():
        out.append(line)
        i += 1
        continue

    m = re.match(r"^\s*ORG\s+(.*)$", code)
    if m:
        dest = fix_expr(m.group(1).strip())
        if C64 and dest == "0":
            dest = "3"
            comment = ";[C64] ZP desde $03: $00-$02 es el puerto del 6510 (USRPOK ahi destruia el banking) " + comment
        out.append(".org " + dest + "  " + comment)
        i += 1
        continue

    code = re.sub(r"^([A-Za-z$.][A-Za-z0-9$.]*)::",
                  lambda m: fix_ident(m.group(1)) + ":", code)

    if C64 and re.match(r"^ATN:", code):
        out.append("")
        out.append(".org $E000  ;[C64] continuacion del BASIC en ROM del KERNAL (como hizo Commodore)")
    mlab = re.match(r"^\s*([A-Za-z$._][A-Za-z0-9$._]*):\s*$", code)
    if mlab:
        out.append(fix_ident(mlab.group(1)) + ":  " + comment)
        i += 1
        continue
    m = ASSIGN.match(code)
    if m:
        name = fix_ident(m.group(1))
        op = ".set" if m.group(1) in multi else "="
        rhs = m.group(3).strip()
        if C64 and name == "ROMLOC":
            rhs = "40960"  ; comment = ";[C64] BASIC en $A000 " + comment
        if C64 and name == "RAMLOC":
            rhs = "2048"  ; comment = ";[C64] texto BASIC en $0801; $0400 es la pantalla " + comment
        if RADIX[0] == 8:
            rhs = conv_bare_octal(rhs)
        out.append(f"{name} {op} {fix_expr(rhs)}  {comment}")
        i += 1
        continue

    mdata = re.match(r"^(\s*[A-Za-z$._][A-Za-z0-9$._]*:)?\s*([-\d^<(\"][^;]*)$", code)
    if mdata and not re.match(r"^\s*[A-Za-z]", mdata.group(2)):
        lbl = fix_ident((mdata.group(1) or "").strip())
        d = mdata.group(2).strip().rstrip(",")
        if RADIX[0] == 8:
            d = conv_bare_octal(d)
        out.append(f"{lbl}\t.byte {fix_expr(d)} {comment}")
        i += 1
        continue
    m = re.match(r"^([A-Za-z$._][A-Za-z0-9$._]*:)?\s*([A-Za-z][A-Za-z0-9]*)"
                 r"\s*(\"[^\"]*\")?\s*(.*)$", code)
    if not m:
        warn.append((i + 1, raw))
        out.append("; [??] " + raw)
        i += 1
        continue
    label = fix_ident(m.group(1) or "")
    mnem = m.group(2)
    strarg = m.group(3) or ""
    rest = (m.group(4) or "").strip()
    U = mnem.upper()

    if U == "BLOCK" and rest:
        r = conv_bare_octal(rest) if RADIX[0] == 8 else rest
        out.append(f"{label}\t.res {fix_expr(r)} {comment}")
        i += 1
        continue
    if U == "EXP" and (rest or strarg):
        r = conv_bare_octal(rest) if RADIX[0] == 8 else rest
        out.append(f"{label}\t.byte {fix_expr(r)} {comment}")
        i += 1
        continue
    if U == "REPEAT":
        mr = re.match(r"([^,]+),\s*<(.*)>", rest)
        if mr:
            n = fix_expr(conv_bare_octal(mr.group(1)) if RADIX[0]==8 else mr.group(1))
            out.append(f"{label}\t.repeat {n}")
            out.append(f"\t{mr.group(2).strip()}")
            out.append("\t.endrepeat")
            i += 1
            continue
    if U not in KNOWN and not rest and not strarg and U not in ("XWD","END","EXP","BLOCK","REPEAT"):
        out.append(f"{label}\t.byte {fix_ident(mnem)} {comment}")
        i += 1
        continue
    if U == "END":
        out.append("; [m10] END")
        i += 1
        continue
    if mnem.upper() == "XWD":
        out.append(f"{label}\t.byte $A9 ; [m10 XWD] {comment}")
        i += 1
        continue
    if strarg and U in ("DT", "DCI", "DCE", "DC"):
        out.append(f"{label}\t{mnem} {strarg} {comment}")
        i += 1
        continue
    if strarg:
        rest = (strarg + " " + rest).strip()
    rest = rest.rstrip(",").strip()
    if rest:
        if RADIX[0] == 8:
            rest = conv_bare_octal(rest)
        out.append(f"{label}\t{mnem}\t{fix_expr(rest)}\t{comment}")
    else:
        out.append(f"{label}\t{mnem}\t{comment}")
    i += 1

result = "\n".join(out) + "\n"
# Fixups documentados: desviaciones minimas del original por limites de rango
# en el layout traducido (la tecnica JEQ es la del propio fuente).
# [C64] vectores de arranque en $A000: los cartuchos salen al BASIC
# con JMP ($A000) (frio) o JMP ($A002) (caliente); el C64 real los tiene
result = result.replace(".org ROMLOC  ",
    ".org ROMLOC  \n\t.word $E394  ;[C64] vector frio ($A000): en $E394 hay JMP INIT (kernal.s)\n\t.word $E37B  ;[C64] vector caliente ($A002): en $E37B hay JMP READY")

# [C64] redirigir el despacho de OPEN/CLOSE a nuestros parsers (kernal.s),
# que parsean los argumentos antes de llamar a la primitiva del kernal.
# El MS puro los mandaba crudos al kernal sin parsear (-> syntax error).
result = result.replace("CQOPEN=^O177700", "CQOPEN=BOPEN  ; [C64] parser BASIC")
result = result.replace("CQCLOS=^O177703", "CQCLOS=BCLOSE  ; [C64] parser BASIC")
# por si el octal ya se convirtio a decimal ($FFC0=65472, $FFC3=65475):
import re as _re
result = _re.sub(r"CQOPEN\s*=\s*65472", "CQOPEN = BOPEN", result)
result = _re.sub(r"CQCLOS\s*=\s*65475", "CQCLOS = BCLOSE", result)
result = _re.sub(r"CQLOAD\s*=\s*65493", "CQLOAD = BLOAD", result)
result = _re.sub(r"CQSAVE\s*=\s*65496", "CQSAVE = BSAVE", result)
result = _re.sub(r"CQVERF\s*=\s*65499", "CQVERF = BVERIFY", result)
# [C64] la variable ST del BASIC lee CQSTAT; nuestro KERNAL guarda el
# estado de E/S en $90 (KSTATUS=144), no en $96 (150). Alinear ambos.
result = result.replace("CQSTAT=^O226", "CQSTAT=^O220")
result = _re.sub(r"CQSTAT\s*=\s*150", "CQSTAT = 144", result)
# [C64] TI/TI$ leen el reloj en CQTIMR (3 bytes big-endian). Apuntarlo al
# reloj jiffy del KERNAL en $A0-$A2 (KTIME), que la IRQ incrementa a 60Hz.
# GETTIM lee 5 bytes desde CQTIMR-2 ($9E); $9E/$9F los limpia RAMTAS y nadie
# los reescribe, asi que la mantissa alta queda en 0 y el valor = jiffies.
result = result.replace("CQTIMR=^O215", "CQTIMR=^O240")
result = _re.sub(r"CQTIMR\s*=\s*141", "CQTIMR = 160", result)


result = result.replace("FPWRT:\tBEQ\tEXP\t",
                        "FPWRT:\tJEQ\tEXP\t; [fixup: rama original fuera de rango en este layout]")
if C64:
    # (Retirado: un delta antiguo hacia que INLIN tratara $14 como
    # retroceso. El editor del KERNAL ya borra en pantalla, asi que INLIN
    # solo ve $14 cuando es un caracter de verdad: un DEL incrustado en una
    # cadena (INST y DEL en comillas) o un byte de un fichero en INPUT#.
    # Con el delta, INPUT# de "AB"+CHR$(20)+"CD" daba "ACD" en vez de los
    # 5 caracteres del C64.)
    # Delta C64: el sondeo de RAM del PET corta en $8000 (32K). En C64 el
    # limite natural es $A000 (la propia ROM hace fallar el test), pero
    # mantenemos un tope explicito por robustez.
    result = result.replace(
        "LOOPMM:\tINC\tLINNUM\t\n\tBNE\tLOOPM1\t\n\tINC\tLINNUM+1\t\n\n\tBMI\tUSEDEC",
        "LOOPMM:\tINC\tLINNUM\t\n\tBNE\tLOOPM1\t\n\tINC\tLINNUM+1\t\n"
        "\tLDA\tLINNUM+1\t;[C64] tope en $A000, no $8000\n"
        "\tCMPI\t160\n"
        "\tBCS\tUSEDEC")
    # Delta C64: SYS delegaba en el KERNAL del PET ($FFDE); en C64 necesita
    # manejador propio (KSYS, en kernal.s, usa FRMNUM/GETADR del BASIC).
    result = result.replace("\tADR\t(CQSYS-1)\t",
                            "\tADR\t(KSYS-1)\t;[C64] manejador SYS propio ")
    # Delta C64: eliminar el candado anti-volcado de PEEK (devolvia 0 para
    # direcciones en ROM). En el C64 leer ROM y E/S por PEEK es universal.
    result = result.replace(
        "\tCMPI\tROMLOC/256\t;IF WITHIN BASIC,\n\tBCC\tGETCON\t\n\tCMPI\tLASTWR/256\t\n\tBCC\tDOSGFL\t;GIVE HIM ZERO FOR AN ANSWER.",
        "\t;[C64] candado anti-PEEK de ROM eliminado")
    # Delta C64: vector USR en el $0310 estandar (POKE 785/786), no en ZP.
    result = result.replace("USRPOK:\tJMP\tFCERR\t;SET UP ORIG BY INIT.",
                            "USRPOK = 784 ;[C64] vector USR en $0310 estandar")
    # Delta C64: pagina cero del BASIC en las direcciones documentadas del
    # C64 (mapas de memoria publicos, nivel A/B de docs/PROCEDENCIA.md):
    # $03 ADRAY1, $05 ADRAY2, $07 CHARAC, $08 ENDCHR, $0B COUNT, $0C DIMFLG,
    # $0D VALTYP, $0E INTFLG, $0F GARBFL, $10 SUBFLG, $11 INPFLG, $12 TANSGN,
    # $13 CHANNL, $14 LINNUM ... $2B TXTTAB, $2D VARTAB ... $37 MEMSIZ ...
    # $73 CHRGET, $7A TXTPTR, $8B RNDX. Desde LINNUM el orden del fuente ya
    # coincide con el del C64; solo cambia el bloque bajo de banderas:
    #  - ADRAY1/ADRAY2: vectores documentados (FAC -> entero en A/Y y entero
    #    en A/Y -> FAC) para rutinas en codigo maquina; INIT los rellena.
    #  - CNTWFL (^O del fuente) pasa a $09, que en el C64 es un temporal de
    #    TAB; $0A (VERCK en el C64) queda reservado.
    #  - LINWID/NCMWID se eliminan: solo INIT los escribia (nadie los lee;
    #    el "no nulos para CHEAD" era para BUF en pagina cero, y aqui
    #    BUF=$0200 con BUF-3/BUF-4 puestos a 1 por INIT).
    def _rep(viejo, nuevo):
        global result
        assert result.count(viejo) == 1, viejo
        result = result.replace(viejo, nuevo)
    _rep("CHARAC:\t.res 1 ;A DELIMITING CHARACTER.",
         "ADRAY1:\t.res 2 ;[C64] vector FAC -> entero en A/Y ($03)\n"
         "ADRAY2:\t.res 2 ;[C64] vector entero en A/Y -> FAC ($05)\n"
         "CHARAC:\t.res 1 ;A DELIMITING CHARACTER.")
    _rep("ENDCHR:\t.res 1 ;THE OTHER DELIMITING CHARACTER.",
         "ENDCHR:\t.res 1 ;THE OTHER DELIMITING CHARACTER.\n"
         "CNTWFL:\t.res 1 ;[C64] SUPPRESS OUTPUT FLAG ($09)\n"
         "\t.res 1 ;[C64] $0A reservado (VERCK en el C64)")
    _rep("CNTWFL:\t.res 1 ;SUPPRESS OUTPUT FLAG.",
         "\t;[C64] CNTWFL movido a $09")
    _rep("LINWID:\t.byte LINLEN ;LENGTH OF LINE (WIDTH).\n",
         "\t;[C64] LINWID eliminado (solo se escribia)\n")
    _rep("NCMWID:\t.byte NCMPOS ;POSITION BEYOND WHICH THERE ARE\n",
         "\t;[C64] NCMWID eliminado (solo se escribia)\n")
    _rep("\tLDAI\tLINLEN\t;THESE MUST BE NON-ZERO SO CHEAD WILL\n"
         "\tSTA\tLINWID\t;WORK AFTER MOVING A NEW LINE IN BUF\n"
         "\t\t\t\t;INTO THE PROGRAM\n"
         "\tLDAI\tNCMPOS\t\n"
         "\tSTA\tNCMWID\t\n",
         "\tJSR\tINIADR\t;[C64] vectores ADRAY1/ADRAY2\n")
    # [BW] LASTWR: ".res 100" es la pila temporal de la version en RAM del
    # fuente (ROMSW=0); en ROM nadie la usa (el PEEK que la citaba ya no esta),
    # y eran 100 ceros en $E175-$E1D8. Se quita para dejar sitio al final de
    # la continuacion en $E000.
    _rep("LASTWR:  \n\t.res 100 ;SPACE FOR TEMP STACK.\n",
         "LASTWR:  ;[BW] sin la pila temporal de la version en RAM\n")
    # Las rutinas nuevas van al final de la continuacion en $E000 (el tramo
    # $A000 acaba en el bloque de identificacion de $BFF0, ver mas abajo).
    result = result.rstrip("\n") + (
         "\n;[C64] INIT: vectores ADRAY1/ADRAY2 (FACAY: al final del tramo $A000)\n"
         "INIADR:\tLDWDI\tFACAY\t\n"
         "\tSTWD\tADRAY1\t\n"
         "\tLDWDI\tGIVAYF\t\n"
         "\tSTWD\tADRAY2\t\n"
         "\tRTS\t\n")
    # [BW] Bloque de identificacion de la ROM del BASIC, en una posicion fija
    # (formato estable, README "Identifying the ROM"): en $BFF0 (desplazamiento
    # $1FF0 del fichero) "PBAS" y la version terminada en NUL (PB_VERSION, en
    # version.s). Los emuladores reconocen asi cualquier version. Nadie lee ni
    # llama a estos bytes; el ensamblado falla si el codigo llega a $BFF0.
    _rep("\n.org $E000  ;[C64]",
         "\n.assert * <= $BFF0, error, \"BASIC: el tramo $A000 pisa el bloque de identificacion de $BFF0\"\n"
         ".res $BFF0 - *, 0\n"
         "PBASID:\t.byte \"PBAS\", PB_VERSION, 0\t;[BW] identificacion (README)\n"
         "\n.org $E000  ;[C64]")
    # [BW] Vectores del BASIC en RAM, $0300-$030B (Mapping the C64): IERROR
    # (error, X = numero), IMAIN (bucle principal), ICRNCH (tokenizar la
    # linea), IQPLOP (LIST de un token, A = byte con sus flags), IGONE
    # (ejecutar una sentencia) e IEVAL (evaluar un termino). El BASIC entra
    # en cada rutina por JMP (vector), y INIT los pone apuntando al cuerpo
    # de la rutina, asi que un programa puede engancharlos y encadenar.
    for _lab, _vec, _old in (
            ("ERROR", 768, "ERROR:  \n"),
            ("MAIN", 770, "MAIN:\tJSR\tINLIN\t"),
            ("CRUNCH", 772, "CRUNCH:\tLDX\tTXTPTR\t"),
            ("QPLOP", 774, "QPLOP:\tBPL\tPLOOP\t"),
            ("GONE", 776, "GONE:\tJSR\tCHRGET\t"),
            ("EVAL", 778, "EVAL:\tCLR\tVALTYP\t")):
        _rep(_old, _lab + ":\tJMP\t(" + str(_vec) + ")\t;[BW] vector en RAM\n"
             + _lab + "V" + _old[len(_lab):])
    result = result.rstrip("\n") + (
         "\n;[BW] valores iniciales de $0300-$030B (los copia INIADR)\n"
         "BVECS:\t.word $E38B, $A483, $A57C, $A71A, $A7E4, $AE86\t;[BW] valores documentados: JMP a ERRORV, MAINV, CRUNCHV, QPLOPV, GONEV, EVALV\n")
    _rep("\tSTWD\tADRAY2\t\n\tRTS\t\n",
         "\tSTWD\tADRAY2\t\n"
         "\tLDXI\t11\t;[BW] vectores del BASIC $0300-$030B\n"
         "INIVEC:\tLDA\tBVECS,X\t\n"
         "\tSTA\t768,X\t\n"
         "\tDEX\t\n"
         "\tBPL\tINIVEC\t\n"
         "\tRTS\t\n")
    # Sitio para esos JMP en el tramo $A000: las constantes PI/2, 2*PI y 1/4
    # de SIN/COS/TAN (datos, solo se usan por su direccion) pasan al final
    # de la continuacion en $E000.
    _consts = ("PI2:\t.byte 129 ;PI/2\n\t.byte 73 \n\t.byte 15 \n\t.byte 219-ADDPRC \n\t.byte 162 \n"
               "TWOPI:\t.byte 131 ;2*PI.\n\t.byte 73 \n\t.byte 15 \n\t.byte 219-ADDPRC \n\t.byte 162 \n"
               "FR4:\t.byte 127 ;1/4\n\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n")
    _rep(_consts, ";[BW] PI2, TWOPI y FR4: al final de la continuacion en $E000\n")
    result = result.rstrip("\n") + "\n" + _consts
    # [BW] Constantes de coma flotante de 5 bytes que solo se usan por su
    # direccion (LDWDI): salen del tramo $A000 para dejar sitio a los
    # puntos de entrada en direcciones fijas. FONE y FHALF (con ZERO) van al
    # final de la continuacion en $E000; el resto, a huecos del KERNAL
    # (kernal.s, buscar "[BW] constante de BASIC").
    _fpk = {}
    _fpk['FONE'] = 'FONE:\t.byte 129 ; 1.0\n\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n'
    _fpk['FHALF'] = 'FHALF:\t.byte 128 ;1/2\n\t.byte 0 \nZERO:\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n'
    _fpk['SQRHLF'] = 'SQRHLF:\t.byte 128 ; SQR(0.5)\n\t.byte 53 \n\t.byte 4 \n\t.byte 243 \n\t.byte 52 \n'
    _fpk['SQRTWO'] = 'SQRTWO:\t.byte 129 ; SQR(2.0)\n\t.byte 53 \n\t.byte 4 \n\t.byte 243 \n\t.byte 52 \n'
    _fpk['NEGHLF'] = 'NEGHLF:\t.byte 128 ; -1/2\n\t.byte 128 \n\t.byte 0 \n\t.byte 0 \n\t.byte 0 \n'
    _fpk['LOG2'] = 'LOG2:\t.byte 128 ; LN(2)\n\t.byte 49 \n\t.byte 114 \n\n\t.byte 23 \n\t.byte 248 \n'
    _fpk['LOGEB2'] = 'LOGEB2:\t.byte 129 ;LOG(E) BASE 2.\n\t.byte 56 \n\t.byte 170 \n\t.byte 59 \n\t.byte 41 \n'
    _fpk['NZMIL'] = 'NZMIL:\t.byte 158 ; 10^9\n\t.byte 110 \n\t.byte 107 \n\t.byte 40 \n\t.byte 0 \n'
    _fpk['NZ0999'] = 'NZ0999:\t.byte 155 ; 99999999.9499\n\t.byte 62 \n\t.byte 188 \n\t.byte 31 \n\t.byte 253 \n'
    _rep("N32768:\t.byte 144,128,0,0 ;-32768.\n", ";[BW] N32768: constante movida (kernal.s, $FFF6)\n")
    for _l, _b in _fpk.items():
        _rep(_b, ";[BW] " + _l + ": constante movida (ver arriba)\n")
    result = result.rstrip("\n") + "\n" + _fpk['FONE'] + _fpk['FHALF']
    # [BW] SINCON (coeficientes de SIN y, tras ellos, los bytes que lee
    # MRCHR desde SINCON+30): datos que solo se usan por su direccion. La
    # tabla entera (41 bytes, sin cambiar su orden) pasa a un hueco del
    # KERNAL (kernal.s, "SINCON") para dejar sitio en el tramo $A000 a los
    # puntos de entrada en direcciones fijas.
    _i = result.index("SINCON:\t.byte 5 ;DEGREE-1.\n")
    _j = result.index("; [m10] PAGE\n; [m10] SUBTTL\tARCTANGENT FUNCTION.", _i)
    result = result[:_i] + ";[BW] SINCON: tabla movida al KERNAL (kernal.s)\n" + result[_j:]
    # [BW] LOGCN2 (polinomio de LOG, 21 bytes, solo por su direccion): igual.
    _i = result.index("LOGCN2:\t.byte 3 ;DEGREE-1\n")
    _j = result.index("\n", result.index("\t.byte 32", _i)) + 1
    result = result[:_i] + ";[BW] LOGCN2: tabla movida al KERNAL (kernal.s)\n" + result[_j:]
    # [BW] EXPCON (polinomio de EXP, 41 bytes, solo por su direccion): igual.
    _i = result.index("EXPCON:\t.byte 7 ;DEGREE-1\n")
    _j = result.index("\nEXP:", _i) + 1
    result = result[:_i] + ";[BW] EXPCON: tabla movida al KERNAL (kernal.s)\n" + result[_j:]
    # [BW] "ife addprc,<...>" (en minusculas en el fuente) no lo trata el
    # aplanado y dejaba en la ROM la tabla expcon de la version de 4 bytes
    # (ADDPRC=0): 29 bytes que nadie usa (EXP usa EXPCON). Se quita.
    _i = result.index("expcon:\t.byte 6 ; degree -1.\n")
    _j = result.index("\t.byte 129 ; 1.0\n", _i)
    _j = result.index("\n", result.index("\t.byte 0", result.index("\t.byte 0", result.index("\t.byte 0", _j) + 1) + 1)) + 1
    result = result[:_i] + ";[BW] expcon (ADDPRC=0, sin uso) quitada\n" + result[_j:]
    # [BW] El texto "?EXTRA IGNORED" (con CR LF y el cero final; solo se
    # usa por su direccion, con STROUT): igual (kernal.s, EXIGNT).
    _rep('EXIGNT:\tDT "?EXTRA IGNORED" \n\tACRLF\t\n\t.byte 0 \n',
         ";[BW] EXIGNT: texto movido al KERNAL (kernal.s)\n")
    # [BW] Puntos de entrada documentados de la aritmetica del BASIC (Mapping
    # the C64): aqui las rutinas quedan mas abajo que en el C64, asi que en
    # cada direccion documentada se pone un JMP a la rutina (BFIX, definido
    # al principio del fuente). Si el codigo anterior sigue de largo, BFIX
    # salta por encima (over=1). Cada BFIX esta en el ultimo limite de
    # instruccion antes de su direccion; si el codigo se mueve, el ensamblado
    # falla en el .assert del macro. Los que no caben en la ROM (FSUB, QINT,
    # INT, LINPRT, FOUT) faltan.
    # br (opcional): si los flags se conocen ahi, el salto por encima es una
    # rama de 2 bytes (p. ej. bmi tras LDA #255) en vez de JMP.
    result = (".macro BFIX dir, dest, over, br\n"
              " .if over\n"
              "  .ifblank br\n"
              "   .assert * + 3 <= dir, error, \"BFIX: no cabe el salto\"\n"
              "   jmp :+\n"
              "  .else\n"
              "   .assert * + 2 <= dir, error, \"BFIX: no cabe la rama\"\n"
              "   br :+\n"
              "  .endif\n"
              " .else\n"
              "  .assert * <= dir, error, \"BFIX: el codigo anterior pasa de la direccion fija\"\n"
              " .endif\n"
              " .if dir - * > 0\n"
              "  .res dir - *, $EA\n"
              " .endif\n"
              " jmp dest\n"
              " .if over\n"
              ":\n"
              " .endif\n"
              ".endmacro\n") + result
    # (los BFIX se ponen al final del script, ver "[BW] BFIX" abajo)
    # Delta C64: posicion de impresion (POS, TAB, coma) = columna del cursor
    # del editor ($D3, 211). El 198 del fuente era la del PET; en el C64 es
    # el contador del bufer de teclado, y POS(0) devolvia 0.
    _rep("TRMPOS = 198  ", "TRMPOS = 211  ;[C64] columna del cursor ($D3) ")
    # Delta C64: LINPRT (LIST, " IN nn", BREAK IN, bytes libres) imprime el
    # numero sin el espacio del signo, como el C64: "10 PRINT", no
    # " 10 PRINT". FOUT empieza con Y=0, asi que el signo cae en LOFBUF
    # ($FF, justo antes de FBUFFR en $0100) y la cadena devuelta (FBUFFR)
    # empieza en la primera cifra. El comentario del propio fuente en LIST
    # ("PRINT AS INT WITHOUT LEADING SPACE") ya pedia esto.
    # Delta C64: tras leer una linea de la pantalla no se imprime otro
    # retorno: el editor del KERNAL ya lo hace al entregar el RETURN. Con
    # los dos, cada linea tecleada (programa, orden directa, INPUT) dejaba
    # una linea en blanco debajo, cosa que el C64 no hace.
    _rep("\t\t;SETUP POINTER.\n\n\tLDA\tCHANNL\t;NO CRDO IF NOT TERMINAL.\n"
         "\tBNE\tPRTRTS\t\nCRDO:",
         "\t\t;SETUP POINTER.\n\n\tRTS\t;[C64] el editor ya avanzo de linea\n"
         "CRDO:")
    # Delta C64: el C64 separa el mensaje de "ERROR" con dos espacios
    # ("?SYNTAX  ERROR", "?FILE OPEN  ERROR"); comprobado en VICE con la ROM
    # original como caja negra.
    _rep('ERR:\tDT " ERROR" ', 'ERR:\tDT "  ERROR" ;[C64] dos espacios ')
    # Delta C64: fin de linea de PRINT/PRINT#/CMD. El fuente manda siempre
    # CR+LF; el C64 manda solo CR y anade el LF unicamente cuando el fichero
    # logico es 128 o mayor (Programmer's Reference Guide, nivel A). En
    # pantalla no cambia nada. A sigue valiendo 10 antes del EORI, como antes.
    # Comprobado en VICE con la ROM original como caja negra:
    # OPEN2..:PRINT#2,"AB" deja "AB"+CR; con el fichero 130, "AB"+CR+LF.
    _rep("GOCR:\tLDAI\t13\t;X AND Y MUST BE PRESERVED.\n"
         "\tJSR\tOUTDO\t\n\tLDAI\t10\t\n\tJSR\tOUTDO\t\nCRFIN:",
         "GOCR:\tLDAI\t13\t;X AND Y MUST BE PRESERVED.\n"
         "\tJSR\tOUTDO\t\n\tLDAI\t10\t\n"
         "\tBIT\tCHANNL\t;[C64] LF solo si el fichero logico es >= 128\n"
         "\tBPL\tCRFIN\t\n\tJSR\tOUTDO\t\nCRFIN:")
    # Delta C64: ERROR cierra el canal con CLRCHN antes de imprimir el
    # mensaje, pero CLRCHN no conserva X (interfaz publica: "registros
    # afectados A, X") y X es el codigo de error. Con un canal serie activo
    # (INPUT# en modo directo, ?BAD DATA en INPUT#...) salia el mensaje del
    # indice 0, "?NEXT WITHOUT FOR". El C64 da el mensaje correcto
    # (comprobado en VICE con la ROM original: INPUT#15,A en directo da
    # ?ILLEGAL DIRECT), asi que se guarda X alrededor de la llamada.
    _rep("\tJSR\tCQCCHN\t;CLOSE IT.\n",
         "\tTXA\t;[C64] CLRCHN destruye X, que es el codigo de error\n"
         "\tPHA\t\n\tJSR\tCQCCHN\t;CLOSE IT.\n\tPLA\t\n\tTAX\t\n")
    _rep("\tJSR\tFLOATC\t\n\tJSR\tFOUT\t\nSTROU2:",
         "\tJSR\tFLOATC\t\n"
         "\tLDYI\t0\t;[C64] signo en LOFBUF: sin espacio delante\n"
         "\tJSR\tFOUTC\t\nSTROU2:")
if C64:
    # [BW fork] READ: the DATA search (DATLOP/NOWLIN) compared the byte right
    # after a ":" with the DATA token, so a space in between ("10 READ A$:
    # DATA X") was not recognised and READ ended in ?OUT OF DATA. The C64
    # finds DATA there, as it does for every other statement (the interpreter
    # skips spaces before a statement keyword). Skip spaces before the test.
    _rep("NOWLIN:\tLDADY\tTXTPTR\t;HOW IS IT?\n\tTAX\t\n",
         "NOWLIN:\tLDADY\tTXTPTR\t;HOW IS IT?\n"
         "\tCMPI\t32\t;[BW] skip spaces before the statement\n"
         "\tBNE\tDATSKP\t\n"
         "\tINY\t\n"
         "\tBNE\tNOWLIN\t;always (a line is shorter than 256 bytes)\n"
         "DATSKP:\tTAX\t\n")
    # [BW fork] PTRGET returns a pointer to a constant zero, instead of
    # creating the variable, when it is called from the expression evaluator
    # (ISVAR). The source recognises that caller by the LOW byte of the return
    # address only, so any other JSR PTRGET whose return address has the same
    # low byte is mistaken for it: READ's variable is then never created and
    # READ/INPUT silently store nothing. The READ fix above moves code so that
    # INLOOP lands exactly there ($xx42). Compare the high byte as well.
    _rep("\tBNE\tNOTEVL\t;NO, CARRY ON.\n",
         "\tBNE\tNOTEVL\t;NO, CARRY ON.\n"
         "\tTSX\t;[BW] also compare the high byte of the return address\n"
         "\tLDA\t258,X\t\n"
         "\tCMPI\t(ISVRET-1)/256\t\n"
         "\tBNE\tNOTEVL\t\n")
    # ...which puts FINPTR out of reach of this branch (same JEQ technique
    # as the FPWRT fixup above).
    _rep("\tBEQ\tFINPTR\t;THAT'S IT ! THAT'S IT !\n",
         "\tJEQ\tFINPTR\t;THAT'S IT ! THAT'S IT ! [BW: range]\n")
    # [BW fork] The source's RUN/STOP test calls the KERNAL STOP routine
    # ($FFE1) and expected it to leave for BASIC's STOP itself. The documented
    # C64 STOP returns to its caller with Z=1 (machine-code programs call it
    # too), so BASIC now goes through KBSTOP (src/kernal.s): STOP via $FFE1,
    # then BREAK when it reports the key.
    _rep("ISCNTC = 65505  ", "ISCNTC = KBSTOP  ;[BW] $FFE1, then BREAK")
    # [BW fork] RND(0): the source seeds RND(0) from the PET's VIA timers at
    # CQHTIM = $E844, which on the C64 is KERNAL ROM, so every RND(0) gave
    # the same number. Documented C64 behaviour: RND(0) takes its value from
    # the free-running hardware timers/clock, so successive calls differ.
    # Seed from CIA1 timer A (low $DC04 / high $DC05, the jiffy timer), the
    # CIA1 time-of-day tenths ($DC08) and the low byte of the jiffy clock.
    _rep("\tLDA\tCQHTIM\t\n\tSTA\tFACHO\t\n"
         "\tLDA\tCQHTIM+4\t\n\tSTA\tFACMOH\t\n"
         "\tLDA\tCQHTIM+1\t\n\tSTA\tFACMO\t\n"
         "\tLDA\tCQHTIM+5\t\n\tSTA\tFACLO\t\n",
         "\tLDA\t56324\t;[BW] CIA1 timer A low ($DC04)\n\tSTA\tFACHO\t\n"
         "\tLDA\t56328\t;[BW] CIA1 TOD tenths ($DC08)\n\tSTA\tFACMOH\t\n"
         "\tLDA\t56325\t;[BW] CIA1 timer A high ($DC05)\n\tSTA\tFACMO\t\n"
         "\tLDA\tCQTIMR+2\t;[BW] jiffy clock low byte ($A2)\n\tSTA\tFACLO\t\n")
# [C64] Banner de arranque: ver la reescritura al estilo C64 al inicio del
# script (sobre el texto crudo, justo tras leer el fuente). Alli se cambia la
# marca registrada de Commodore por el nombre propio, se anade la linea en
# blanco superior y el "64K RAM SYSTEM".
# [C64] Mensajes de error LARGOS: sustituir la impresion de los 2 chars
# del codigo de error (NF/SN/...) por una llamada a KERRMSG (en kernal.s),
# que imprime el texto completo desde una tabla de punteros indexada por el
# mismo X (offset en ERRTAB). ERRTAB se conserva intacto (sus posiciones
# definen los indices de error ERRNF/ERRSN/...). Comportamiento observable
# del C64 (nivel B). Libera bytes en la ROM del BASIC (12 -> 3).
result = result.replace(
    "\tLDA\tERRTAB,X\t;GET FIRST CHR OF ERR MSG.\n"
    "\tJSR\tOUTDO\t;OUTPUT IT.\n"
    "\tLDA\tERRTAB+1,X\t;GET SECOND CHR.\n"
    "\tJSR\tOUTDO\t;OUTPUT IT.\n",
    "\tJSR\tKERRMSG\t;[C64] mensaje de error largo desde el KERNAL\n")

# [BW] IERROR ($0300) con el numero de error del C64 en X (Mapping: 10 NEXT
# WITHOUT FOR ... 27 UNDEF'D FUNCTION; 1-9 los del KERNAL; $80 o mas = sin
# error, a READY). Este BASIC usa por dentro el desplazamiento en su tabla
# (0, 2, ... 34; numero = desplazamiento / 2 + 10). ERROR convierte antes
# de saltar por el vector (ERRNV) y el destino por defecto, $E38B, convierte
# de vuelta (ERRCV). Asi un programa que engancha IERROR ve el numero del
# C64, y uno que hace LDX #11: JMP ($0300) saca ?SYNTAX ERROR.
_errcv = ("ERRCV:\tTXA\t;[BW] numero de error del C64 -> desplazamiento\n"
          "\tBMI\tERRCVR\t;$80-$FF: sin error\n"
          "\tCMPI\t10\t\n"
          "\tBCC\tERRCVK\t;1-9: errores del KERNAL (KIOERR)\n"
          "\tSBCI\t10\t\n"
          "\tASL\tA\t\n"
          "\tTAX\t\n"
          "\tJMP\tERRORV\t\n"
          "ERRCVR:\tJMP\tREADY\t\n"
          "ERRCVK:\tJMP\tKIOERR\t\n")
if C64:
    _rep("ERROR:\tJMP\t(768)\t;[BW] vector en RAM\n",
         "ERROR:\tJMP\tERRNV\t;[BW] numero del C64 en X y por el vector ($0300)\n")
    _rep("\n.assert * <= $BFF0, error,",
         "\n;[C64] destino de ADRAY1: FAC -> entero con signo en A (alto) / Y (bajo)\n"
         "FACAY:\tJSR\tAYINT\t;[BW] (aqui desde la continuacion en $E000, por espacio)\n"
         "\tLDA\tFACMO\t\n"
         "\tLDY\tFACLO\t\n"
         "\tRTS\t\n"
         "\nERRNV:\tTXA\t;[BW] desplazamiento (par) -> numero de error del C64\n"
         "\tLSR\tA\t\n"
         "\tADCI\t10\t;(C=0: el desplazamiento es par)\n"
         "\tTAX\t\n"
         "ERRNVJ:\tJMP\t(768)\t;IERROR ($A437, ERROR del C64, salta aqui)\n"
         "\n.assert * <= $BFF0, error,")

# [BW] LINPRT ($BDCD) y FOUT ($BDDD) caen dentro de la tabla de potencias
# de diez (FOUTBL) de esta ROM. Tras el RTS de FPWRRT, antes de la tabla, van
# los dos JMP en sus direcciones y, en el hueco, datos que solo se usan por
# su direccion: las constantes de RND (RMULZC/RADDZC). En el fuente son de
# 4 bytes y FMULT/FADD leen 5: el quinto salia del byte siguiente (104 y el
# JSR de RND, 32). [BW] Con el quinto byte a 0, como en el C64, RND(1) da la
# misma serie que el C64 (.185564016 tras el arranque).
if C64:
    _rep('TRYAGN:\tDT "?REDO FROM START" \n\tACRLF\t\n\t.byte 0 \n',
         ";[BW] TRYAGN: texto movido al final de la continuacion en $E000\n")
    _rep("RMULZC:\t.byte 152 \n\t.byte 53 \n\t.byte 68 \n\t.byte 122 \n"
         "RADDZC:\t.byte 104 \n\t.byte 40 \n\t.byte 177 \n\t.byte 70 \n",
         ";[BW] RMULZC/RADDZC: movidas delante de FOUTBL (huecos de LINPRT/FOUT)\n")
    # [BW] (ronda 2) TRYAGN y ERRCV pasan al final de la continuacion en $E000:
    # el tramo $A000 necesita el sitio para mas puntos de entrada.
    result = (result.rstrip("\n") + "\n"
              'TRYAGN:\tDT "?REDO FROM START" \n\tACRLF\t\n\t.byte 0 \n' + _errcv)
    _rep("FPWRRT:\tRTS\t;ALL DONE.\n",
         "FPWRRT:\tRTS\t;ALL DONE.\n"
         "SQRHLF:\t.byte 128,53,4,243,52\t;[BW] SQR(0.5) (desde la isla de $E1C0, por espacio)\n"
         "SQRTWO:\t.byte 129,53,4,243,52\t;[BW] SQR(2.0)\n"
         "\tBFIX\t$BDCD, LINPRT, 0\t;[BW] punto de entrada documentado\n"
         "RMULZC:\t.byte 152,53,68,122,0\t;[BW] (aqui por espacio)\n"
         "RADDZC:\t.byte 104,40,177,70,0\t;[BW] 5 bytes con el ultimo a 0\n"
         "\tBFIX\t$BDDD, FOUT, 0\t;[BW] punto de entrada documentado\n")

# [BW] Sitio en el tramo $A000 (ronda 2):
#  - ERRTAB, los codigos de dos letras del MS ("NF", "SN"...), ya no se
#    imprimen (los mensajes largos salen del KERNAL, KERRMSG): DCE solo
#    cuenta (Q, los desplazamientos ERRNF...) y no emite los 36 bytes.
#  - INIT ya no busca el final de la RAM escribiendo en ella: toma el tope
#    de MEMTOP ($FF99, $0283/$0284, que pone RAMTAS), como el C64. Mismo
#    resultado ($A000, 38911 BYTES FREE), sin recorrer 38 KB al arrancar.
if C64:
    _rep(".macro DCE s\n Q .set Q+2\n DC s\n.endmacro\n",
         ".macro DCE s\n Q .set Q+2\t;[BW] sin bytes: ERRTAB ya no se imprime\n.endmacro\n")
    _i = result.index("\tLDYI\tRAMLOC/256\t\n")
    _j = result.index("USEDEF:  ;HIGHEST ADDRESS.\n", _i)
    result = (result[:_i]
              + "\tSEC\t;[BW] tope de la memoria: MEMTOP del KERNAL, como el C64\n"
              "\tJSR\t65433\t;MEMTOP ($FF99): X/Y = $0283/$0284\n"
              "\tTXA\t\n"
              + result[_j:])

# [BW] RND como en el C64: INIT copia la semilla entera (5 bytes, RNDX a
# RNDX+4; el fuente copiaba 4 y RNDX+4 quedaba a 0) y las constantes de RND
# son de 5 bytes (abajo). RND(1) tras el arranque da .185564016, como el C64.
if C64:
    _rep("\tLDXI\tRNDX+4-CHRGET\t\n", "\tLDXI\tRNDX+5-CHRGET\t;[BW] semilla de 5 bytes\n")

# [BW] FCERR delante de BSERR (mismo codigo, orden cambiado: cada entrada
# carga su numero de error y salta a ERRGO3; el SKIP2 salta la otra carga).
# Asi el BNE FCERR de NONONO sigue a su alcance con PTRGET ($B08B) delante.
if C64:
    _rep("BSERR:\tLDXI\tERRBS\t;GET BAD SUB ERROR NUMBER.\n\tSKIP2\t\n"
         "FCERR:\tLDXI\tERRFC\t;TOO BIG. \"FUNCTION CALL\" ERROR.\n",
         "FCERR:\tLDXI\tERRFC\t;TOO BIG. \"FUNCTION CALL\" ERROR.\n\tSKIP2\t\n"
         "BSERR:\tLDXI\tERRBS\t;GET BAD SUB ERROR NUMBER.\n")

# [BW] BFIX: se aplican lo ultimo, sobre el texto final (las anclas son
# lineas del basic_cbm.s generado, incluidas las que cambian los pasos de
# arriba).
if C64:
    for _bfix, _antes, _despues in (
            ('\tBFIX\t$A437, ERRNVJ, 1\t;[BW] punto de entrada documentado',
             'CRDONE:\tSTA\tBUF-3,Y\t;SO THAT IF THIS IS A DIR STATEMENT\n',
             '\t\t\t\t;ITS END WILL LOOK LIKE END OF PROGRAM.\n\tDEC\tTXTPTR+1\t;;[resuelto: BUFPAG=2 (CBM), BUF=$0200, BUF-1=$01FF cruza pagina -> DEC necesario]\n'),
            ('\tBFIX\t$A474, READY, 1\t;[BW] punto de entrada documentado',
             'FLINRT:\tCLC\t;C MAY BE HIGH.\n',
             'FLNRTS:\tRTS\t;RETURN TO CALLER.\n'),
            ('\tBFIX\t$A483, MAINV, 1\t;[BW] punto de entrada documentado',
             '\tINY\t\n',
             '\tSTADY\tTXTTAB\t\n'),
            ('\tBFIX\t$A533, LNKPRG, 1\t;[BW] punto de entrada documentado',
             '\tANDI\t127\t\n',
             'PLOOP:\tJSR\tOUTDO\t;PRINT CHAR.\n'),
            ('\tBFIX\t$A57C, CRUNCHV, 1\t;[BW] punto de entrada documentado',
             '\tBPL\tRESCR1\t;NO, CONTINUE PASSING.\n',
             '\tBMI\tRESRCH\t\n'),
            ('\tBFIX\t$A71A, QPLOPV, 1\t;[BW] punto de entrada documentado',
             "\tSTA\tFORPNT+1\t;MAKE SURE THE VARIABLE'S PNTR\n",
             '\t\t\t\t;NEVER GETS MATCHED.\n\tJSR\tFNDFOR\t;GO PAST ALL THE "FOR" ENTRIES.\n'),
            ('\tBFIX\t$A7AE, NEWSTT, 1\t;[BW] punto de entrada documentado',
             '\tJSR\tLINGET\t\n',
             '\tCMPI\t44\t;IS IT A COMMA?\n'),
            ('\tBFIX\t$A7E4, GONEV, 1\t;[BW] punto de entrada documentado',
             '\tROL\tLINNUM+1\t\n',
             '\tLDA\tLINNUM\t\n'),
            ('\tBFIX\t$AAD7, CRDO, 0\t;[BW] punto de entrada documentado',
             '\tJMP\tSTRDN2\t\n',
             'NUMINS:\tJSR\tFIN\t\n'),
            ('\tBFIX\t$AB1E, STROUT, 1\t;[BW] punto de entrada documentado',
             '\tLDADY\tTXTPTR\t;GET HIGH BYTE OF LINE NUMBER.\n',
             '\tSTA\tDATLIN\t\n'),
            ('\tBFIX\t$AD8A, FRMNUM, 1\t;[BW] punto de entrada documentado',
             '\tLDYI\t0\t\n',
             '\tLDADY\tFACMO\t;FETCH HIGH.\n'),
            ('\tBFIX\t$AD9E, FRMEVL, 1\t;[BW] punto de entrada documentado',
             '\tBIT\tFACLO\t;AN ARRAY?\n',
             '\tBPL\tGOMOVF\t;YES.\n'),
            ('\tBFIX\t$AE86, EVALV, 1\t;[BW] punto de entrada documentado',
             '\tLDAI\t255\t;GET A MINUS 1 FOR NEGATIVES.\n',
             'STASGN:\tSTA\tFACSGN\t;KEEP FOR LATER.\n'),
            ('\tbne\t:+\t;[BW] salta las tres entradas documentadas\n\tBFIX\t$AEF7, CHKCLS, 0\n\tBFIX\t$AEFA, CHKOPN, 0\n\tBFIX\t$AEFD, CHKCOM, 0\n:',
             '\tLDAI\t255\t;SET [VALTYP]=255 (STRING !).\n',
             '\tSTA\tVALTYP\t\n'),
            ('\tBFIX\t$AF08, SNERR, 1, beq\t;[BW] punto de entrada documentado',
             '\tBNEA\tTURNON\t;ALWAYS GOES.\n',
             "NOTSTR:\tCMPI\t'%'\t;INTEGER VARIABLE?\n"),
            ('\tBFIX\t$B08B, PTRGET, 1\t;[BW] punto de entrada documentado',
             '\tLDADY\tLOWTR\t\n',
             '\tADC\tLOWTR+1\t\n'),
            ('\tBFIX\t$B1BF, AYINT, 1\t;[BW] punto de entrada documentado',
             '\tCLC\t\n',
             '\tTXA\t\n'),
            ('\tBFIX\t$B248, FCERR, 0\t;[BW] punto de entrada documentado',
             "\tJMP\tCHKNUM\t;MAKE SURE IT'S NOT A STRING AND RETURN.\n",
             "\nFNDOER:\tJSR\tGETFNM\t;GET THE FUNCTION'S NAME.\n"),
            ('\tBFIX\t$B391, GIVAYF, 1\t;[BW] punto de entrada documentado',
             '\tSTY\tGRBPNT\t;BOTH BYTES SET TO ZERO (FIX BUG)\n',
             '\tLDWX\tSTREND\t\n'),
            ('\tjmp\t:+\t;[BW] salta las dos entradas documentadas\n\tBFIX\t$B79B, GTBYTC, 0\n\tBFIX\t$B79E, GETBYT, 0\n:',
             '\tADC\tARGMO\t\n',
             '\tSTA\tFACMO\t\n'),
            ('\tBFIX\t$B7F7, GETADR, 1\t;[BW] punto de entrada documentado',
             '\tCOM\tFACMO\t\n',
             '\tCOM\tFACLO\t\n'),
            ('\tBFIX\t$B850, FSUB, 1\t;[BW] punto de entrada documentado',
             '\tROR\t2,X\t\n',
             '\tROR\t3,X\t\n'),
            ('\tBFIX\t$B867, FADD, 0\t;[BW] punto de entrada documentado',
             "LOGERR:\tJMP\tFCERR\t;CAN'T TOLERATE NEG OR ZERO.\n",
             'LOG1:\tLDA\tFACEXP\t;GET EXPONENT INTO ACCA.\n'),
            ('\tBFIX\t$BA28, FMULT, 1\t;[BW] punto de entrada documentado',
             '\tLDADY\tINDEX1\t\n',
             '\tSTA\tFACMO\t\n'),
            ('\tBFIX\t$BA8C, CONUPK, 0\t;[BW] punto de entrada documentado',
             '\tRTS\t\n',
             '\n\t;MOVE FAC INTO ARG.\nMOVAF:\tJSR\tROUND\t\n'),
            ('\tBFIX\t$BB0F, FDIV, 1, bne\t;[BW] punto de entrada documentado',
             '\tLDAI\t127\t\n',
             '\tCMP\tFACOV\t\n'),
            ('\tBFIX\t$BBA2, MOVFM, 1, beq\t;[BW] punto de entrada documentado',
             '\tBNE\tFINE\t;NO.\n',
             '\t;HERE TO CHECK FOR SIGN OF EXP.\n\tJSR\tCHRGET\t;YES. GET ANOTHER.\n'),
            ('\tBFIX\t$BBD4, MOVMF, 1\t;[BW] punto de entrada documentado',
             'FINDP:\tROR\tDPTFLG\t\n',
             '\tBIT\tDPTFLG\t\n'),
            ('\tBFIX\t$BBFC, MOVFA, 0\t;[BW] punto de entrada documentado',
             '\tRTS\t\n',
             'NEGXQS:\tJMP\tNEGOP\t;OTHERWISE, NEGATE AND RETURN.\n'),
            ('\tBFIX\t$BC0C, MOVAF, 1\t;[BW] punto de entrada documentado',
             '\tINC\tDECCNT\t\n',
             'FINDG1:\tJSR\tMUL10\t\n'),
            ('\tBFIX\t$BC5B, FCOMP, 0\t;[BW] punto de entrada documentado',
             '\t.byte 253 \n',
             ';[BW] NZMIL: constante movida (ver arriba)\n\t;ENTRY TO LINPRT.\nINPRT:\tLDWDI\tINTXT\t\n'),
            ('\tBFIX\t$BC9B, QINT, 1, beq\t;[BW] punto de entrada documentado',
             '\tLDAI\t0\t\n',
             '\tCPXI\t128\t;IS NUMBER .LT. 1.0 ?\n'),
            ('\tBFIX\t$BCCC, INT, 1\t;[BW] punto de entrada documentado',
             'FOUT38:\tJSR\tMUL10\t;MAKE IT BIGGER.\n',
             '\tDEC\tDECCNT\t\n'),
            ('\tBFIX\t$BCF3, FIN, 1\t;[BW] punto de entrada documentado',
             '\tTAX\t;PUT INTO ACCX.\n',
             '\tLDAI\t2\t;NO E NOTATION.\n'),
            ('\tBFIX\t$E097, RND, 1\t;[BW] punto de entrada documentado',
             '\tSTA\tUSRPOK\t\n',
             '\tLDWDI\tFCERR\t\n'),
            ):
        _rep(_antes + _despues, _antes + _bfix + "\n" + _despues)

open(OUT, "w").write(result)
print(f"avisos: {len(warn)}")
for w in warn[:10]:
    print("  L%d: %s" % w)
