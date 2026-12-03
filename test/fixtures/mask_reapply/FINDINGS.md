# mask_reapply FFDec findings
Captured with FFDec 26.4.0 (`tools/ffdec/ffdec-cli.jar`), Java 17.0.12, from `samples/mask_reapply/test.swf`:
- `-swf2xml` to `structure.xml` (copied whole).
- `-export script,symbolClass`: `scripts/Main.as` (the class source; upstream has none) and `symbols.csv` (`0;"Main"`).
- The root class `Main` assigns `maskee1.mask = mask1` and `mask2.mask = maskee2`. When this was captured the Shim had no `DisplayObject.mask` (two TS2339, Requirement 12.7) and `Main` was a Loose_Class. The Shim has the member now and `Main` type-checks clean; it is emitted as `src/Main.class.ts` as before.