# Provenance: electric-man-2
| Field                 | Value |
|-----------------------|-------|
| Title                 | Electric Man 2 |
| Author                | Damien Clarke (as credited on the archive.org item and in the game) |
| Source URL            | https://archive.org/download/electric-man-2-flash-game./electricman2_maxgamesMTU5.swf |
| Licence               | Freeware (all rights reserved) |
| Modifications         | None. The fetched `test.swf` is byte-identical to the archived file. |
| SHA-256               | `ff8ececedbcb03b2048d5cddd78d4d84cf8cf03093494259808debff7889eb95` |
| Size                  | 3303765 bytes |
| Added                 | 2026-12-02 |
| Not in the Repository | yes. A third-party freeware web game; its author keeps all rights. Neither the SWF nor any converted output of it is committed. |
| Fetch command         | `npm run fetch:games` (downloads every fetched game sample; a failed download only skips that sample) |
| Target path           | `.work/samples/electric-man-2/test.swf` |
| Embedded fonts        | not inspected; the game is fetched at build time only |
Licence text: samples/LICENSES/FREEWARE-NOTICE.txt
## Why it is here
A well-known free Flash web game, used as a live example of the converter. It is fetched from the Internet Archive item
`electric-man-2-flash-game.` when the Docker image is built, checked against the SHA-256 above, and converted on the host. The copyright of the
game, its art, music and code stays with its author. Nothing of it is part of this repository or covered by its MIT licence.
## Embedded fonts
- Not inspected. The SWF is never committed, so the swf-inspector tools are not run on it in this repository.
## Reference behaviour (`reference/`)
`reference/test.toml` is our own file (`num_frames = 300`). No Ruffle output of the game is committed.
