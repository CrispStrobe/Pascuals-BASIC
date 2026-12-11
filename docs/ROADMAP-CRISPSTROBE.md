# CrispStrobe fork: state and tasks

Checkpoint 2026-12-11. This fork is used as the open C64 ROM set in Brickwright. The cross-repository handoff is Brickwright's [docs/RETRO-MACHINES.md](https://github.com/CrispStrobe/brickwright/blob/main/docs/RETRO-MACHINES.md). Nothing is sent upstream.

## State (main)

- **Upstream issues:** #1 (LOAD ,8,1 pointer), #2 (STOP/$DC00) and #4 (ROM ID block) are fixed. #5 (drive ROM) is fixed in CrispStrobe/Pascual_DOS-1541.
- **Earlier fixes:** characters in quotes keep C64 codes (`$A0–$BF`), READ after `: `, RND(0) and $DC00.
- **Conformance:** 84/84 on the harness (`tests/conformance/`, against the original ROMs, which are never committed). BASIC vectors at $0300–$030B are dispatched and power up with their documented defaults, and the commonly used entry points sit at their C64 addresses.
- **Tests:**
  - `sh build.sh` reproduces `bin/` byte for byte;
  - `tests/run_all.sh` gives 317 OK (needs py65 in a venv);
  - `BW_CHIPS=… CHARGEN=… node tests/test_bw_fixes.mjs` passes 45/45.

## Tasks

- [ ] **T-P1: finish draft PR #7** (more entry points, I/O ERROR #n, RND seed). *Done when*:
  - `build.sh` reproduces `bin/`;
  - `run_all.sh` gives 317 OK and no FALLO, including `test_cinta` (if its tape timing fails, undo the `ts_blk` helper);
  - `test_bw_fixes` passes 45/45;
  - `node tests/conformance/run.mjs --report` passes every scored entry, and the regenerated CONFORMANCE.md is committed;
  - VICE with a real drive passes `LOAD"X",8,1`+`RUN`, `SAVE`, and the `SYS57812` idiom;
  - the PR is merged.
- [ ] **T-P2: remaining addresses.** LOG $B9EA, EXP $BFED, SQR $BF71, NEGOP $BFB4, SNGFLT $B3A2 and the tape internals each cost 3–8 bytes; about 10 bytes are free in BASIC and 31 in the KERNAL. *Done when* they pass in the harness, after compacting the error-string pointer tables, without changing serial bus timing.
