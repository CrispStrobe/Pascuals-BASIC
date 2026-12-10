; Version de las ROMs. Va en los bloques de identificacion del BASIC ($BFF0,
; "PBAS") y del KERNAL ($E1C0, "PKRN"), seguida de un NUL: ver el apartado
; "Identifying the ROM" del README. ASCII, como mucho 11 caracteres (el
; bloque del BASIC son los 16 ultimos bytes de la ROM).
.define PB_VERSION "2026.12.10"
.assert .strlen(PB_VERSION) <= 11, error, "PB_VERSION: mas de 11 caracteres"
