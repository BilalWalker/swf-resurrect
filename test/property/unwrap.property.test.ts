// Unwrap rule (docs/outcome.md "Wrapper files", src/facts/unwrap.ts): properties over generated wrapper chains.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readFacts } from "../../src/facts/readFacts";
import { MAX_UNWRAP_DEPTH, unwrapEmbedded } from "../../src/facts/unwrap";
import { TAG, binaryDataTag, buildSwf, nodeInflate, tag } from "../support/hostileSwf";
import { fcConfig } from "./config";
import { binaryTagBytes, genBinaryTags } from "./gen/genBinaryTags";

const limits = { maxSizeBytes: 20 * 1024 * 1024 };
const METADATA = 77;

const level = fc.record({ id: fc.integer({ min: 0, max: 65535 }), sig: fc.constantFrom<"FWS" | "CWS">("FWS", "CWS") });

describe("unwrap rule properties", () => {
  it("a chain of single-payload wrappers opens min(depth, MAX_UNWRAP_DEPTH) levels and gives that level's bytes", () => {
    fc.assert(
      fc.property(
        fc.array(level, { maxLength: 6 }),
        fc.constantFrom<"FWS" | "CWS">("FWS", "CWS"),
        fc.integer({ min: 120, max: 600 }),
        (levels, innerSig, pad) => {
          const files: Uint8Array[] = [buildSwf({ signature: innerSig, tags: [tag(TAG.DoABC, [1, 2, 3]), tag(METADATA, Array(pad).fill(7))] })];
          for (const l of levels) files.unshift(buildSwf({ signature: l.sig, tags: [binaryDataTag(l.id, files[0])] }));
          const r0 = readFacts(files[0], limits, nodeInflate);
          expect(r0.ok).toBe(true);
          if (!r0.ok) return;
          const r = unwrapEmbedded(files[0], r0, limits, nodeInflate);
          const opened = Math.min(levels.length, MAX_UNWRAP_DEPTH);
          expect(r.steps.map((s) => s.characterId)).toEqual(levels.slice().reverse().slice(0, opened).map((l) => l.id));
          expect(Buffer.from(r.bytes).equals(Buffer.from(files[opened]))).toBe(true);
          expect(r.read.facts.sizeBytes).toBe(files[opened].length);
        },
      ),
      fcConfig,
    );
  });

  it("never throws, and opens a level only when it holds exactly one embedded SWF that reads as a SWF", () => {
    fc.assert(
      fc.property(genBinaryTags, fc.constantFrom<"FWS" | "CWS">("FWS", "CWS"), (list, signature) => {
        const bytes = buildSwf({ signature, tags: binaryTagBytes(list) });
        const r0 = readFacts(bytes, limits, nodeInflate);
        if (!r0.ok) return;
        const r = unwrapEmbedded(bytes, r0, limits, nodeInflate);
        if (r.steps.length > 0) {
          expect(r0.embeddedSwfs).toHaveLength(1);
          expect(readFacts(r.bytes, limits, nodeInflate).ok).toBe(true);
          expect(2 * r.steps[0].sizeBytes).toBeGreaterThanOrEqual(r0.body.length + 8);
        }
      }),
      fcConfig,
    );
  });
});
