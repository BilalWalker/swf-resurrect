# Provenance: AVM1 scoreboard fixtures

| Field         | Value |
|---------------|-------|
| Author        | Ruffle contributors |
| Source URL    | https://github.com/ruffle-rs/ruffle/tree/6cc7a26a97b3ee7652f2d82653d88f36031e713a/tests/tests/swfs/avm1 |
| Licence       | MIT OR Apache-2.0 |
| Modifications | None. Each file is byte-identical to the upstream file of the same test. |

Ruffle is dual-licensed under MIT and Apache-2.0 (see `LICENSE.md` in the Ruffle repository). These are Ruffle's
own AVM1 regression tests. Licence chosen: MIT, from the option `MIT OR Apache-2.0`; the licence text is in
`samples/LICENSES/MIT-Ruffle.txt`.

Only the tests the AVM1 scoreboard uses are copied (`test/e2e/avm1PipelineScoreboard.e2e.test.ts`). Of each test
directory `tests/tests/swfs/avm1/<name>/` the files kept are `test.swf` (the pipeline input), `output.txt` (the
expected `trace` output), `test.toml` (the frame count, `num_frames`) and, where upstream has one, `input.json`
(the scripted mouse and key input). The upstream `test.fla` and `.as` sources are not copied.

## Files and SHA-256 of test.swf

| Test | SHA-256 of `test.swf` |
|---|---|
| `attach_movie` | `2dfe27587b8fc89d157d1c4d81d3ebcde9025ab2759fc987060901d2a603d50d` |
| `button_children` | `414bd153788350dd76e1a4545804eafe6f039f53fea9f7ba2d3561f0532552db` |
| `clip_events` | `6d8cdbd9c8d8b6ebd117e7840274b317ec1f30eab1f83b92eaeca407cc34d47c` |
| `duplicate_movie_clip` | `88106702ce079a2987cfc5d45b94abcb6e518b2d9913c5192f1a9464864f6bd0` |
| `extends_chain` | `937f4831ed7853d4a5b66222c13990b9a3d790340677efbe63b182fcc5bee663` |
| `goto_frame` | `fbcae4b5765845ac2acf47bebdf39c8144922f1c897162c5bb93901cbe680cca` |
| `goto_frame2` | `9b752679d1feb00462a5549601eb3f1b9f611d08f89824a5ef5e066168fde9b8` |
| `goto_frame_number` | `51c333d44f0eed9c058051e9b4015a3d7d006847fe73f177768016cc94d9a5dd` |
| `goto_label` | `2a6204df54d96df1a83f2ada7c7722dfe5037429abb402eb1bb489b64f41e9e8` |
| `goto_methods` | `77f562f905cdbd9d5eb7eda247440951b9e89cec70304b7416b8cc1a77b6f9b6` |
| `mouse_events` | `13515bae802bef659778e37372de7f17fc9bda5f7865dbe03a62688b2d9fe333` |
| `set_interval` | `4f8622e7c7a72468a3d14d6cf906aaf8d67fda669e18ea93c7c871cf5681d5d0` |
| `timeline_function_def` | `5dbf50b6aed265527255f66bb2af0481b39fdaa251f2290a717d05540ae7f771` |
| `xml_to_string` | `fb5497fa52f56c4663e194c1f69f7f32c3e21fef5dbd1ef372f565e4732df77a` |
| `xml_ignore_white` | `d8b52c6c91655fb93c2c5040de66e5911bd4558b7c46fa45d5a51198a4d69479` |
| `xml_reparenting` | `d392aecdcc021fb7fc2753583a9cfd4eb3c094a3bb4d5d6117929a42ad42fd16` |
