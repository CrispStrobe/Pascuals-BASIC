#!/usr/bin/env python3
# Un C64 completo en VICE (x64sc) con las ROMs de este repositorio (bin/) y la
# ROM libre de la 1541 (dos1541_libre.bin) en la unidad 8 como true drive.
# Teclea por el bufer de teclado y lee la pantalla y la RAM del C64.
import os, subprocess, time

from vice_monitor import ViceMonitor, launch_x64sc, decode_screen

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
BIN = os.environ.get('PB_BIN', os.path.join(RAIZ, 'bin'))
DOS = os.environ.get('DOS1541_ROM', os.path.join(AQUI, 'dos1541_libre.bin'))


class C64:
    """Un C64 con la unidad 8 sobre la imagen `disk` (None = unidad vacia)."""

    def __init__(self, work, disk, port=6680):
        extra = ['-kernal', os.path.join(BIN, 'kernal_c64.bin'),
                 '-basic', os.path.join(BIN, 'basic_c64.bin'),
                 '-chargen', os.path.join(BIN, 'chargen.bin'),
                 '-dos1541', DOS, '-drive8type', '1541', '-drive8truedrive']
        if disk:
            extra += ['-8', disk]
        self.proc = launch_x64sc(work, port=port, extra=extra,
                                 logpath=os.path.join(work, 'vice.log'))
        time.sleep(6)
        self.m = ViceMonitor(port)
        self.m.connect()
        for _ in range(40):
            if any(r.startswith('READY.') for r in self.screen()):
                break
            self.run(0.5)
        else:
            raise RuntimeError('el C64 no llego a READY.')

    def type(self, text, settle=0.4):
        """Teclea `text` (ASCII; '\\n' = RETURN) en trozos de 10 por el bufer."""
        data = bytes(0x0D if c == '\n' else ord(c.upper()) for c in text)
        for i in range(0, len(data), 10):
            chunk = data[i:i + 10]
            for _ in range(200):
                if self.m.mem_get(0x00C6, 0x00C6)[0] == 0:
                    break
                self.run(0.3)
            else:
                raise RuntimeError('el C64 no consume el bufer de teclado')
            self.m.mem_set(0x0277, chunk)
            self.m.mem_set(0x00C6, bytes([len(chunk)]))
            self.m.resume()
            time.sleep(settle)
            self.m.connect()

    def run(self, seconds):
        self.m.resume()
        time.sleep(seconds)
        self.m.connect()

    def screen(self):
        return decode_screen(bytes(self.m.mem_get(0x0400, 0x07E7)))

    def esperar(self, marca, segundos):
        """Corre hasta que una fila de pantalla empiece por `marca`."""
        for _ in range(int(segundos)):
            self.run(1)
            if any(r.startswith(marca) for r in self.screen()):
                return True
        return False

    def close(self):
        try:
            self.m.resume()
            self.m.quit()
        except Exception:
            pass
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()
        time.sleep(1)


def c1541(disk, *args):
    r = subprocess.run(['c1541', disk] + list(args), capture_output=True, text=True)
    return r.stdout + r.stderr
