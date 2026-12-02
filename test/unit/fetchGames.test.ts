// The third-party freeware game samples: every GAME_SOURCES entry has a fetched sample directory whose note pins
// the same SHA-256, and fetch:games skips a sample whose download fails instead of failing the whole run.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GAME_SOURCES, type FetchDeps } from "../../src/samples/fetchedSample";
import { fetchGames } from "../../scripts/fetch-games";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("GAME_SOURCES", () => {
  for (const s of GAME_SOURCES) {
    it(`${s.name} matches samples/${s.name}/PROVENANCE.md`, () => {
      const note = join(root, "samples", s.name, "PROVENANCE.md");
      expect(existsSync(note)).toBe(true);
      const text = readFileSync(note, "utf8");
      expect(text).toContain(s.sha256);
      expect(text).toContain(s.url ?? "");
      expect(text).toMatch(/\|\s*Licence\s*\|\s*Freeware \(all rights reserved\)\s*\|/);
      expect(s.targetPath).toBe(`.work/samples/${s.name}/test.swf`);
    });
  }
});

describe("fetchGames", () => {
  it("skips every sample whose download fails and still resolves", async () => {
    const out: string[] = [];
    const err: string[] = [];
    const deps: FetchDeps = {
      fetchBytes: () => Promise.reject(new Error("offline")),
      readLocal: () => Promise.reject(new Error("no")),
      writeFile: () => Promise.resolve(),
      rename: () => Promise.resolve(),
      removeFile: () => Promise.resolve(),
      readFileIfPresent: () => Promise.resolve(null),
      mkdirp: () => Promise.resolve(),
      out: (l) => out.push(l),
      err: (l) => err.push(l),
    };
    const r = await fetchGames(deps);
    expect(r.ok).toEqual([]);
    expect(r.skipped).toEqual(GAME_SOURCES.map((s) => s.name));
    for (const s of GAME_SOURCES) {
      expect(err).toContain(`warning: sample ${s.name} skipped (download-failed)`);
    }
    expect(out.at(-1)).toBe(`fetch:games: 0 ready, ${GAME_SOURCES.length} skipped`);
  });
});
