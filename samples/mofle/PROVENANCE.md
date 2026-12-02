# Provenance: mofle
| Field                 | Value |
|-----------------------|-------|
| Author                | Sindre Sorhus |
| Source URL            | https://raw.githubusercontent.com/sindresorhus/moflegame/c1adaf3bab85ae8024c35a89820685d9b53fbee3/mofle.swf |
| Licence               | MIT |
| Modifications         | None. The fetched `test.swf` is byte-identical to `mofle.swf` in the upstream repository. |
| SHA-256               | `ea9dfc7c510f2d8810888d3d89c6e1cf44a6a4009c52ece08e9b869c1cce8791` |
| Size                  | 40620 bytes |
| Added                 | 2026-12-02 |
| Not in the Repository | yes. `test.swf` embeds glyph outlines of "Segoe UI", "Calibri" and "Y2K Neophyte", and no licence permitting their redistribution is established. Neither the SWF nor any converted output of it is committed. |
| Fetch command         | `npm run fetch:games` (downloads every fetched game sample; a failed download only skips that sample) |
| Target path           | `.work/samples/mofle/test.swf` |
| Embedded fonts        | five `DefineFont2Tag` fonts with glyph outlines and one without (see Embedded fonts below) |
Licence text: samples/LICENSES/MIT-mofle.txt
## Upstream
Checked on 2026-12-02 with the GitHub API.
- Repository: https://github.com/sindresorhus/moflegame (description: "A simple platform Flash game I made in high school"; default branch `main`).
- Commit looked at: `c1adaf3bab85ae8024c35a89820685d9b53fbee3` (2024-05-02, "Meta tweaks"), the head of `main` on 2026-12-02.
- SWF path in the repository: `mofle.swf` (40620 bytes). The repository holds the built SWF and its HTML pages; it holds no ActionScript source and no `.fla`.
- SWF comparison: the SHA-256 of the raw download of `mofle.swf` at that commit equals the SHA-256 above.
- The upstream README says: "Highscores are not working."
## Licence
Licence: MIT. The upstream file `license` at the same commit is the MIT licence with the line `Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)`. GitHub reports the repository licence as MIT. The text is copied unchanged to `samples/LICENSES/MIT-mofle.txt`.
The licence covers the game as its author wrote it. The licence of the embedded fonts is not part of it.
## Why the SWF is not committed
The fonts below are embedded as glyph outlines. Segoe UI and Calibri are Microsoft fonts; the origin and licence of "Y2K Neophyte" were not looked up. The SWF holds no `DefineFontNameTag`, so it carries no font copyright text. Under the rule used for `static_text` (an embedded font whose licence cannot be established), the SWF is fetched on request, checked against the SHA-256 above, and never committed. The Repository holds only this note, the licence text and `reference/test.toml`, which contain no font data.
## Embedded fonts
From the FFDec 26.4.0 `-swf2xml` dump:
- `DefineFont2Tag`, font id 7, "Segoe UI", 120 glyphs.
- `DefineFont2Tag`, font id 11, "Y2K Neophyte", 7 glyphs.
- `DefineFont2Tag`, font id 16, "CALIBRI", 32 glyphs.
- `DefineFont2Tag`, font id 27, "calibri", 39 glyphs.
- `DefineFont2Tag`, font id 58, "_sans", 0 glyphs (a device font reference with no embedded outlines).
- `DefineFont2Tag`, font id 86, "Segoe UI", 114 glyphs.
- No `DefineFontNameTag`.
## What the SWF contains
- ActionScript 1/2 (112 scripts in the FFDec export). A platform game with a menu, levels, a timer and a high-score screen.
## Reference behaviour (`reference/`)
- `reference/test.toml`: `num_frames = 300`, written here. Upstream has no reference output and no input script.
## Known limits as a sample
- Converted on 2026-12-02: 112 of 112 scripts translated, type check clean. Played by hand for a few seconds only: the menu, START GAME, the first level, the timer and movement worked. Nothing further was measured.
- High scores do not work in the original either (see Upstream).
