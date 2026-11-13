#!/usr/bin/env python3
"""Bus serie (IEC) de extremo a extremo en VICE.

Un C64 con las ROMs de este repositorio (bin/) y la ROM libre de la 1541
(tests/vice/dos1541_libre.bin) en la unidad 8, en modo true drive. Nada
propietario. Un programa BASIC ejercita el bus por la unidad 8 y despues se
comprueba el disco con c1541 y la salida en pantalla:

- canal 15: estado de arranque y errores (62 FILE NOT FOUND);
- PRINT# / INPUT# sobre un SEQ (500 lecturas comprobando cada registro y ST);
- GET# byte a byte sobre un USR con los 200 valores 0..199 (incluido el 0);
- fin de linea de PRINT#: solo CR con ficheros < 128, CR+LF con >= 128;
- tiempos medidos con el TOD del CIA1 (TI no avanza con las IRQ
  desactivadas): 200 GET# y 20 GET# a un fichero inexistente;
- en modo directo: SAVE, VERIFY, LOAD, LOAD"$" + LIST, FILE NOT FOUND y
  DEVICE NOT PRESENT (unidad 9 ausente).

Requiere x64sc, c1541 y xvfb-run. Uso: python3 tests/vice/test_bus_vice.py
(o tests/run_vice.sh). Variables: PB_BIN (ROMs a probar, por defecto bin/),
C64_PORT (puerto del monitor de VICE), C64_WORK (carpeta de trabajo).
"""
import os, sys, shutil

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from vice_c64 import C64, c1541

PORT = int(os.environ.get('C64_PORT', '6680'))
WORK = os.environ.get('C64_WORK', '/tmp/pb_bus_vice')

# Cada linea cabe en las 80 columnas del editor de pantalla (comprobado abajo).
PROGRAMA = [
    '1 PRINTCHR$(147):OPEN15,8,15',
    '2 INPUT#15,E,E$,T,U:PRINT"#A";E',
    '3 OPEN2,8,2,"DATOS,S,W":FORI=1TO50:PRINT#2,"R"+MID$(STR$(I),2):NEXT',
    '4 CLOSE2:INPUT#15,E,E$,T,U:PRINT"#B";E',
    '5 G=0:B=0:X=0:FORP=1TO10:OPEN2,8,2,"DATOS,S,R":FORI=1TO50:INPUT#2,A$',
    '6 IFA$="R"+MID$(STR$(I),2)THENG=G+1:GOTO8',
    '7 B=B+1',
    '8 IFST<>0ANDNOT(I=50ANDST=64)THENX=X+1',
    '9 NEXT:CLOSE2:NEXT:PRINT"#C";G;B;X',
    '10 OPEN3,8,3,"BIN,U,W":FORI=0TO199:PRINT#3,CHR$(I);:NEXT:CLOSE3',
    '11 OPEN3,8,3,"BIN,U,R":K=0:FORI=0TO199:GET#3,A$',
    '12 IFASC(A$+CHR$(0))=ITHENK=K+1',
    '13 NEXT:PRINT"#D";K;ST:CLOSE3',
    '14 OPEN130,8,4,"LF,S,W":PRINT#130,"AB":CLOSE130',
    '15 OPEN4,8,4,"NOEXISTE,S,R":INPUT#15,E,E$,T,U:PRINT"#E";E:CLOSE4',
    '16 POKE56334,PEEK(56334)OR128:POKE56331,0:POKE56330,0',
    '17 POKE56329,0:POKE56328,0',
    '18 OPEN2,8,2,"NADA":GOSUB90:A=Z:FORI=1TO20:GET#2,A$:NEXT:W=ST',
    '19 GOSUB90:CLOSE2:PRINT"#F";Z-A;W',
    '20 OPEN2,8,2,"BIN,U,R":GOSUB90:A=Z:FORI=1TO200:GET#2,A$:NEXT',
    '21 GOSUB90:CLOSE2:PRINT"#G";Z-A',
    '22 CLOSE15:PRINT"#.FIN":END',
    '90 H=PEEK(56331):M=PEEK(56330):U=PEEK(56329):D=PEEK(56328)',
    '91 Z=((INT(M/16)*10+(MAND15))*60+INT(U/16)*10+(UAND15))*10+D:RETURN',
]
assert all(len(l) <= 76 for l in PROGRAMA), 'linea BASIC demasiado larga'

# Limites de tiempo en decimas de segundo de tiempo emulado (TOD). Medido el
# 25 oct 2026: 200 GET# = 55 (antes de KATNDLY con espera de respuesta: 79);
# 20 GET# a un fichero inexistente = 12-14 (antes de la espera corta tras el
# EOI: 194). Los limites dejan margen y siguen separando las dos versiones.
LIMITE_200_GET = 70
LIMITE_20_NOEXISTE = 30

oks = []


def check(nombre, cond, extra=''):
    oks.append(bool(cond))
    print('[%s] %s %s' % ('OK' if cond else 'FALLO', nombre, extra))


def ultimas(c, n=8):
    return [r for r in c.screen() if r.strip()][-n:]


def directo(c, orden, espera_ready=60):
    """Teclea una orden en modo directo y espera al READY. siguiente."""
    antes = c.screen()
    c.type(orden + '\n')
    for _ in range(espera_ready):
        c.run(1)
        filas = c.screen()
        if filas != antes and filas and any(r.startswith('READY.') for r in filas[-4:]):
            break
    return ultimas(c)


def main():
    if os.path.isdir(WORK):
        shutil.rmtree(WORK)
    os.makedirs(WORK)
    d = os.path.join(WORK, 'd.d64')
    c1541(d, '-format', 'bus,01', 'd64', d)
    c = C64(WORK, d, port=PORT)
    res = {}
    try:
        for linea in PROGRAMA:
            c.type(linea + '\n')
        c.type('RUN\n')
        c.esperar('#.FIN', 300)
        for r in c.screen():
            if len(r) > 1 and r[0] == '#' and r[1] != '.':
                res[r[1]] = r[2:].split()
        print('\n'.join(r for r in c.screen() if r.strip()))

        # --- modo directo ---
        c.type('PRINTCHR$(147)\n')
        c.run(1)
        s = directo(c, 'SAVE"PROG",8')
        check('SAVE"PROG",8 vuelve a READY sin error',
              not any('ERROR' in r for r in s), s)
        s = directo(c, 'VERIFY"PROG",8')
        check('VERIFY"PROG",8 da OK', any(r.strip() == 'OK' for r in s), s)
        s = directo(c, 'LOAD"NADA",8')
        check('LOAD de un fichero inexistente da ?FILE NOT FOUND',
              any('FILE NOT FOUND' in r for r in s), s)
        s = directo(c, 'OPEN1,9,15,"I"')
        check('OPEN a la unidad 9 ausente da ?DEVICE NOT PRESENT',
              any('DEVICE NOT PRESENT' in r for r in s), s)
        directo(c, 'CLOSE1')
        c.type('NEW\n')
        c.run(1)
        s = directo(c, 'LOAD"PROG",8')
        check('LOAD"PROG",8 carga sin error',
              not any('ERROR' in r for r in s), s)
        s = directo(c, 'LIST 2')
        check('el programa cargado es el grabado',
              any(r.startswith('2 INPUT#15,E,E$,T,U') for r in s), s)
        c.type('PRINTCHR$(147)\n')
        c.run(1)
        directo(c, 'LOAD"$",8')
        s = directo(c, 'LIST')
        nombres = ' '.join(s)
        check('LOAD"$",8 + LIST muestra el directorio',
              all('"%s"' % n in nombres for n in ('DATOS', 'BIN', 'LF', 'PROG'))
              and 'BLOCKS FREE' in nombres, s)
    finally:
        c.close()

    # --- resultados del programa ---
    def campo(k):
        return res.get(k, [])

    check('canal 15 al arrancar: 73', campo('A')[:1] == ['73'], campo('A'))
    check('PRINT# de 50 registros: estado 0', campo('B')[:1] == ['0'], campo('B'))
    check('INPUT#: 500 registros correctos, ninguno mal, ningun ST raro',
          campo('C') == ['500', '0', '0'], campo('C'))
    check('GET#: los 200 valores 0..199 y ST=64 al final',
          campo('D') == ['200', '64'], campo('D'))
    check('fichero inexistente por el canal 15: 62', campo('E')[:1] == ['62'], campo('E'))
    f = campo('F')
    check('20 GET# a un fichero inexistente: ST=66 y < %d decimas' % LIMITE_20_NOEXISTE,
          len(f) == 2 and f[1] == '66' and int(f[0]) < LIMITE_20_NOEXISTE, f)
    g = campo('G')
    check('200 GET#: < %d decimas' % LIMITE_200_GET,
          len(g) == 1 and int(g[0]) < LIMITE_200_GET, g)

    # --- el disco, leido con c1541 ---
    # c1541 pide el tipo junto al nombre (s = SEQ, u = USR)
    for n, t in (('datos', 's'), ('bin', 'u'), ('lf', 's')):
        c1541(d, '-read', n + ',' + t, os.path.join(WORK, n + '.out'))
    def leer(n):
        p = os.path.join(WORK, n + '.out')
        return open(p, 'rb').read() if os.path.exists(p) else b''
    esperado = b''.join(b'R%d\r' % i for i in range(1, 51))
    check('DATOS en disco: R1..R50 con CR (sin LF)', leer('datos') == esperado,
          leer('datos')[:24])
    check('BIN en disco: bytes 0..199', leer('bin') == bytes(range(200)),
          len(leer('bin')))
    check('PRINT# con fichero 130: AB + CR + LF', leer('lf') == b'AB\r\n', leer('lf'))

    n_ok = sum(oks)
    print('RESULTADO: %s  bus IEC en VICE (%d de %d)' %
          ('OK' if all(oks) else 'FALLO', n_ok, len(oks)))
    sys.exit(0 if all(oks) else 1)


if __name__ == '__main__':
    main()
