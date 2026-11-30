# Provenance: avm1Runtime/goto_frame_number

| Field         | Value |
|---------------|-------|
| Author        | Ruffle contributors |
| Source URL    | https://github.com/ruffle-rs/ruffle/tree/6cc7a26a97b3ee7652f2d82653d88f36031e713a/tests/tests/swfs/avm1/goto_frame_number |
| Licence       | MIT OR Apache-2.0 |
| Modifications | None to the upstream files. `test.swf`, `output.txt` and `test.toml` are byte-identical to the upstream files. |
| SHA-256       | `51c333d44f0eed9c058051e9b4015a3d7d006847fe73f177768016cc94d9a5dd` |

Ruffle is dual-licensed under MIT and Apache-2.0 (see `LICENSE.md` in the
Ruffle repository). This directory holds one of Ruffle's AVM1 regression
tests.

## Licence chosen

Licence chosen: MIT, from the option `MIT OR Apache-2.0`. The licence text
is in `samples/LICENSES/MIT-Ruffle.txt`.

## Embedded fonts

no embedded fonts

## Files

- `test.swf`, `output.txt` (the expected trace), `test.toml`: upstream.
- `scene.json`: written by this repository's Convert (`src/convert`) from
  `test.swf` through FFDec 26.4.0 (`-swf2xml` and `-export shape,script,text`).
  Not an upstream file.
- `units.ts`: the AVM1 scripts of `test.swf` (FFDec's export) translated by
  hand into the emitted shape of the AVM1 contract. Written for this
  repository; not an upstream file.
