# Provenance: avm1Runtime/goto_methods

| Field         | Value |
|---------------|-------|
| Author        | Ruffle contributors |
| Source URL    | https://github.com/ruffle-rs/ruffle/tree/6cc7a26a97b3ee7652f2d82653d88f36031e713a/tests/tests/swfs/avm1/goto_methods |
| Licence       | MIT OR Apache-2.0 |
| Modifications | None to the upstream files. `test.swf`, `output.txt` and `test.toml` are byte-identical to the upstream files. |
| SHA-256       | `77f562f905cdbd9d5eb7eda247440951b9e89cec70304b7416b8cc1a77b6f9b6` |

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
