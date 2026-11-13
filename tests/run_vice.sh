#!/bin/sh
# Pruebas en VICE (aparte de run_all.sh porque necesitan el emulador).
# Requiere x64sc, c1541 y xvfb-run; si faltan, no se ejecutan.
cd "$(dirname "$0")/.." || exit 1
for p in x64sc c1541 xvfb-run; do
    if ! command -v "$p" >/dev/null 2>&1; then
        echo "falta $p: pruebas de VICE no ejecutadas"
        exit 0
    fi
done
python3 tests/vice/test_bus_vice.py
