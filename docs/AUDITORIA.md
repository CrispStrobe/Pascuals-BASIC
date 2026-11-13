# AUDITORIA.md: evidencia que respalda cada cambio

Este documento clasifica cada delta y subsistema segun el tipo de
evidencia que lo respalda, sin adornos. Se redacta como rendicion de
cuentas: durante el desarrollo hubo cambios presentados con mas
confianza de la que la prueba sostenia, y varias "falsas alarmas". Esto
los separa de los cambios con prueba real.

Leyenda:
- TEST  : cubierto por un test automatico en tests/ (deterministra)
- VICE  : verificado visualmente en el emulador VICE real
- MECH  : causa raiz demostrada por traza/diff (no solo "funciona")
- STRUCT: necesidad estructural (no puede ser de otra forma) y arranca
- DEAD  : codigo hoy obsoleto/inalcanzable (se conserva, anotado)
- GAP   : sin test automatico todavia (verificacion pendiente)


## Deltas C64 del BASIC

| Delta | Evidencia | Nota |
|-------|-----------|------|
| ZP desde $03 (puerto 6510) | MECH + VICE | Se trazo la escritura de un opcode JMP a $00-$02; el monitor de VICE mostro $01=$5B. Causa demostrada, no supuesta. |
| ROMLOC=$A000 | STRUCT + TEST | La ROM tiene que estar donde esta; banner arranca. |
| RAMLOC=$0801 | STRUCT + TEST | $0400 es la pantalla; "38911 BYTES FREE" confirma. |
| .org $E000 (continuacion) | STRUCT | El BASIC desborda 8KB; Commodore hizo lo mismo. Arranca. |
| tope del sondeo en $A000 | TEST | "38911 BYTES FREE" exacto. |
| USRPOK=$0310 | TEST + VICE | test_basic: USR(7)->7. (Antes solo afirmado; ahora probado.) |
| SYS -> KSYS | VICE + MECH | Borde arcoiris por SYS; KSYS reubicado tras detectar ensamblado fuera de $FFFF. |
| candado anti-PEEK eliminado | TEST + VICE | test_basic: PEEK($A000) devuelve el byte real de la ROM (el candado daba 0). Era 117 al escribir esta tabla; desde 00be7c3 $A000 guarda el vector frio del BASIC y vale 138. El test lee el valor esperado de la propia imagen. |
| FPWRT JEQ | MECH | Forzado por error real de rango del ensamblador. |
| fixup DEL en INLIN | **RETIRADO** (21 oct) | No era inofensivo: INLIN si ve $14 cuando es un caracter de verdad (DEL incrustado con INST en comillas, o un byte de un fichero en INPUT#). Con la 1541 en VICE, INPUT# de "AB"+CHR$(20)+"CD" daba "ACD"; el C64 da los 5. Con el teclado no se notaba porque CHRIN de pantalla devuelve X con su propio indice. CONTINUIDAD sec. 20. |


## Subsistemas del KERNAL

| Subsistema | Evidencia | Nota |
|------------|-----------|------|
| Orden de arranque (puerto 6510) | MECH + VICE | El orden datos-antes-que-DDR se fijo tras pantalla negra en VICE. |
| CHROUT (conversion screencode) | TEST | Cubierto por tests de editor/paste. |
| SCNKEY + flag Z columna 0 | TEST + MECH | El LDX que pisaba Z se trazo; RETURN/DEL/V emiten. |
| Shift | TEST | shift+2 = comillas. |
| Repeticion de tecla | TEST | espacio repite con retardo+cadencia; Q no. |
| Cursor parpadeante + gating KBLSW | TEST + VICE | Transparencia del IRQ verificada por diff. |
| Scroll | TEST + MECH | El solape de copias se desnudo con el patron fila=valor. |
| Vectores pagina 3 (IRQ) | VICE | Demo del borde arcoiris encadenado al kernal. |
| BRK/NMI (despacho) | TEST | BRK por $0316 y NMI (warm start, espuria, cartucho) con tests. |
| RESTOR / VECTOR ($FF8A/$FF8D) | TEST | test_vectores.py: restaurar, volcar y cargar. |
| Editor v1 (WYSIWYG) | TEST | Sobrescritura, DEL que recoge, wrap, paste. |
| Editor v2 (line-link, nav vertical) | TEST | Editar linea listada y re-entrarla cambia el programa. |
| Cartucho CBM80 (reset y NMI) | TEST | Salto por ($8000)/($8002) con firma; arranque normal sin ella. |


## Subsistemas posteriores (13 jun a 3 jul), anadidos en la auditoria del 20 oct

Leyenda extra: **PERDIDO** = se verifico con un arnes o test que nunca
se subio al repo (ver `docs/CONTINUIDAD.md`, "Pendiente de recuperar").
A efectos del repo actual cuenta como GAP.

| Subsistema | Evidencia | Nota |
|------------|-----------|------|
| IEC fase 1 (tablas LAT/FAT/SAT, OPEN/CLOSE/CHKIN/CHKOUT locales) | TEST | test_iec_fase1 (12 casos). |
| Parsers BASIC de OPEN/CLOSE/LOAD/SAVE, PRINT#/INPUT#/GET#/CMD | TEST | test_iec_fase2a, test_iec_fase3parse. |
| Bus IEC real (envio, recepcion, EOI, DEVICE NOT PRESENT) | VICE + TEST VICE | Desde el 26 oct: tests/vice/test_bus_vice.py, con la 1541 libre (CONTINUIDAD sec. 26). |
| LOAD encadenado (re-RUN SA=0), comodines | VICE + PERDIDO | Igual que el anterior. |
| Mensajes de error largos (BASIC y E/S) | VICE + TEST parcial | test_iec_fase2a cubre FILE OPEN y TOO MANY FILES. |
| Cinta: LOAD, matching, mensajes, STOP, VERIFY, fusion de copias, velocidad adaptativa, SAVE, timeout | PERDIDO | Todo verificado con un modelo py65 de Timer B + FLAG y tests (test_leader_corto, test_e2e_basic, test_merge_chars, test_namematch...) que no estan en el repo. Hoy: GAP, unas 1000 lineas sin test automatico. |
| Tabla CTRL, simbolos C=, F1-F8, SHIFT+RUN/STOP | TEST | test_keymods (64 casos). |
| SETTMO ($FFA2) | TEST | test_vectores. |
| Guarda de BLOAD (<2 bytes) | VICE (21 oct) | Con un PRG de 1 byte sobre un programa viejo: nuestra ROM deja un programa vacio y estable; la original resucita el programa viejo al reenlazar memoria rancia y se cuelga despues. CONTINUIDAD sec. 20. |
| KUNLSN (recarga de $3F) | VICE + PERDIDO | Verificado en simulacion dual C64+1541 y en VICE; ninguno de los dos arneses esta en el repo. |


## Desde el 21 oct

| Cambio | Evidencia | Nota |
|--------|-----------|------|
| Cinta (LOAD/SAVE/VERIFY, fusion, nombre) | TEST | tests/test_cinta.py con el arnes tests/cinta.py (CIA1 a nivel de ciclo). Sustituye a los tests perdidos de junio. |
| SAVE de cinta roto por solape con $FD15 | TEST + MECH | Causa demostrada en el listado (los 3 bytes de wbp_par quedaban como JMP KRESTOR). El build ahora aborta si hay solape. |
| RAMTAS pisaba $00/$01 | MECH | `95 02` (STA zp,X) en el listado; ahora `9D 02 00`. py65 no modela el puerto, por eso los tests no lo veian. |
| Direcciones canonicas (tier-3) | TEST | tests/test_canonicas.py: vectores, $0314/$0316/$0318, contrato NMI, $FEBC, cadena $EA31, salida $EA81, BRK, SYS 64738. |
| Cinta compatible con un C64 real | TEST + VICE | El lector no seguia el pulso corto real (398 ciclos de manejador para 376 de pulso) y el grabador emitia un flanco por pulso. Arreglado y probado en VICE en los dos sentidos contra un C64 de referencia como caja negra; tests/tapgen.py comprueba el formato desde fuera (CONTINUIDAD, seccion 15). |
| `qd` y `tpulse` en la misma direccion ($0384) | MECH | Equivalencias en src/kernal.s; qd pasa a $03A2. |
| CR no apagaba el inverso | TEST + VICE | Tras `LOAD"$",8` + LIST todo salia en inverso. tests/test_modes.py. |
| $EA7E sin codigo | TEST | Tenia NOP/BRK/BRK; ahora LDA $DC0D + $EA81. tests/test_canonicas.py. |
| Modo comillas e insercion del editor | TEST + VICE | Antes LIST ejecutaba los controles de las cadenas y no se podian teclear. tests/test_modes.py. |
| Variables documentadas del editor y zonas libres | TEST + VICE | 197/203/214/648/653/657/678; el editor pisaba 251-254 y 679-767. tests/test_variables.py (falla con el build anterior). |
| Grabador de cinta: wnext leido a medias por el IRQ | VICE + TEST | Pulso de ~90 ciclos en el primer marcador de cada bloque. Cola de 3 pulsos; test de que nunca se vacia. |
| KSERIN y el IRQ compartian KTMP3 | MECH | Carrera: una tecla durante una lectura del bus podia cambiar el byte leido. |
| Pagina cero del BASIC en las direcciones del C64 | TEST + VICE | TXTTAB estaba en $28 y no en $2B; POKE 43/44 y PEEK(45/46, 55/56) fallaban. Nuevos ADRAY1/ADRAY2 en $03/$05. tests/test_zp_basic.py. |
| POS, TAB y la coma usaban el contador del teclado | TEST + VICE | TRMPOS=198 (columna del PET). POS(0) daba 0 y la coma/TAB contaban desde 0. Ahora $D3. |
| LIST con espacio delante del numero; linea en blanco tras cada linea tecleada; "ERROR" con un espacio | VICE (ROM original) + TEST | Salida del BASIC ya identica a la del C64. tests/test_formato.py. |
| Entradas internas $E544, $E56C, $E716, $E9FF | TEST + VICE | Colocadas con la macro FIJA. tests/test_entradas.py. |
| CLR devolvia el texto a azul claro | VICE (ROM original) + TEST | El C64 conserva 646 y pinta la RAM de color con el. |
| 650: repeticion de todas / ninguna | TEST | Bits 7 y 6. tests/test_repeticion.py. |
| 648: el editor escribia siempre en $0400 | TEST + VICE (ROM original) | Base de pantalla, limites del cursor, color y scroll siguen a 648. tests/test_pagina648.py. |
| CHKIN/CHKOUT devolvian en X el indice de la tabla | TEST + VICE (ROM original) | El BASIC hace STX CHANNL: con el primer fichero abierto CHANNL quedaba a 0 e INPUT# escribia "? ". tests/test_canales.py. |
| Cabecera de cinta en 828 (192 bytes) | TEST + VICE (ROM original) | Antes 21 bytes en $0362. El estado de la cinta sale del bufer. tests/test_cinta.py. |
| SYS no usaba 780-783 | TEST + VICE (ROM original) | Ahora carga A/X/Y/P antes de saltar y los guarda al volver. `POKE780,65:SYS65490` imprime "A". tests/test_sysregs.py. |
| RAMTAS no limpiaba la pagina 3 | TEST + VICE (ROM original) | Tras el arranque 780-783 y el resto de $0300-$03FF quedaban con lo que hubiera en la RAM. tests/test_sysregs.py. |
| Espera tras el EOI de ~0,85 s | VICE (ROM original, TOD) | `@w2b` a ~13 ms: 20 GET# a un fichero inexistente, 19,4 s -> 1,4 s. CONTINUIDAD sec. 24. |
| KATNDLY esperaba 5 ms fijos | VICE (ROM original, TOD) + estres | Ahora espera a ver la respuesta a ATN. 200 GET#: 7,9 s -> 5,5 s (original 5,4). CONTINUIDAD sec. 25. |


## Huecos de compatibilidad encontrados en esta auditoria

1. **Variables ZP en direcciones no estandar.** Al desplazar la pagina
   cero del BASIC a $03, las variables internas (TXTTAB, MEMSIZ, etc.)
   NO caen en las direcciones documentadas del C64 ($2B/$2C, $37/$38...).
   `PEEK(44)` devuelve 3, no 8. Los programas que leen/escriben esas
   posiciones documentadas leeran valores incorrectos. Falta un mapa de
   compatibilidad ZP o reubicar variables clave a sus direcciones C64.
   **RESUELTO** (CONTINUIDAD.md sec. 17): la pagina cero del BASIC usa
   ahora las direcciones del C64 (TXTTAB en $2B, MEMSIZ en $37, TXTPTR
   en $7A). tests/test_zp_basic.py.

2. **fixup DEL en INLIN es codigo muerto** (ver arriba). **RETIRADO**: no
   era muerto del todo (CONTINUIDAD.md sec. 20).

3. **El editor usa el buffer de cinta ($033C, 828) como buffer de
   linea** (`KLINE`). Encontrado en la auditoria del 20 oct: cualquier
   linea tecleada machaca lo que haya en 828+. `POKE828,96` y despues
   `SYS828:PRINT"HECHO"` se cuelga (en un C64 real imprime HECHO). SYS 828
   es el sitio clasico para rutinas cortas en codigo maquina. Ademas
   comparte zona con las variables de cinta ($0340-$03A0).
   RESUELTO el 20 oct: KLINE pasa a $0200 (comparte el BUF del BASIC, que
   se rellena en el mismo orden en que el editor sirve). Test de
   regresion: tests/test_buffer828.py (falla con el build anterior).


## Falsas alarmas y ruido de proceso (rendicion de cuentas)

Estos episodios quedan documentados para honestidad del registro:

- **"El blink corrompe el sondeo de memoria"**: hipotesis falsa. El
  sondeo empieza en $0800; el cursor nunca lo toca. Se perdio tiempo
  persiguiendola.
- **"KROW=0" durante el desarrollo de v2**: no era bug del kernal, sino
  del arnes de pruebas, que cargaba un binario anterior a v2 desde
  build/. Lección: sincronizar src/ y reconstruir antes de testar.
- **Suponer que reconstruir binarios "frescos" (con sus MD5) podia
  resolver la corrupcion al teclear a mano**: no habia base para esa
  suposicion.
- **El arreglo del scroll (solape) y el del paste eran bugs REALES con
  prueba reproducible**, pero NO eran la corrupcion al teclear a mano.
  Esa la causaba la falta de editor de pantalla, diagnosticada y
  resuelta despues. Durante la busqueda se dieron por buenos arreglos
  intermedios con mas seguridad de la debida, en vez de conseguir antes
  la receta exacta que reproducia el fallo.

El metodo correcto, aplicado al final y de aqui en adelante: ante un
fallo no reproducible, conseguir la receta exacta antes de cambiar
codigo, y no dar un cambio por solucion de un fallo sin una prueba que
lo ligue a ese fallo.
