# Provenance: worlds-hardest-game-2
| Field                 | Value |
|-----------------------|-------|
| Title                 | The World's Hardest Game 2 |
| Author                | Snubby Land (as credited on the archive.org item and in the game) |
| Source URL            | https://archive.org/download/flash_theworldshardestgame2/theworldshardestgame2.swf |
| Licence               | Freeware (all rights reserved) |
| Modifications         | None. The fetched `test.swf` is byte-identical to the archived file. |
| SHA-256               | `ac53e85871cb9fd18e5b32dd4209286632275023ad197b68ea165e439f820e0f` |
| Size                  | 2377358 bytes |
| Added                 | 2026-12-02 |
| Not in the Repository | yes. A third-party freeware web game; its author keeps all rights. Neither the SWF nor any converted output of it is committed. |
| Fetch command         | `npm run fetch:games` (downloads every fetched game sample; a failed download only skips that sample) |
| Target path           | `.work/samples/worlds-hardest-game-2/test.swf` |
| Embedded fonts        | not inspected; the game is fetched at build time only |
Licence text: samples/LICENSES/FREEWARE-NOTICE.txt
## Why it is here
A well-known free Flash web game, used as a live example of the converter. It is fetched from the Internet Archive item
`flash_theworldshardestgame2` when the Docker image is built, checked against the SHA-256 above, and converted on the host. The copyright of the
game, its art, music and code stays with its author. Nothing of it is part of this repository or covered by its MIT licence.
## Embedded fonts
- Not inspected. The SWF is never committed, so the swf-inspector tools are not run on it in this repository.
## Reference behaviour (`reference/`)
`reference/test.toml` is our own file (`num_frames = 300`). No Ruffle output of the game is committed.
