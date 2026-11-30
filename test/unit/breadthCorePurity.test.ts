import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Core files that must stay free of node:*, playwright, pngjs, clock, randomness and locale calls
 * (Requirement 15.2). Every sub-task that adds a Core file adds its path here.
 */
const CORE_FILES = [
  "src/emit/classOmissions.ts", // taken over from sub-task 4.2
  "src/emit/exportedNames.ts", // 23.1
  "src/convert/qualifiedName.ts",
  "src/translate/importPlan.ts",
  "src/translate/initHazards.ts", // as3-coverage 5.1
  "src/emit/classPaths.ts",
  "src/translate/shimMembers.ts",
  "src/translate/memberTables.ts",
  "src/translate/implicitThis.ts",
  "template/runtime/errorReport.ts", // 22.1
  "template/runtime/shapeJson.ts", // 10.1
  "src/convert/pathData.ts", // 10.2
  "src/convert/evenOdd.ts", // 10.3
  "src/convert/svgToShape.ts", // 10.4
  "template/runtime/gradientMatrix.ts", // 11.2
  "template/runtime/colourMatrix.ts", // 11.6
  "template/runtime/clipLayout.ts", // 12.5
  "src/convert/masks.ts", // 12.7
  "src/verify/core/regions.ts", // 13.1
  "src/verify/core/residual.ts", // 13.2
  "src/samples/fetchedSample.ts", // 17.7
  "template/runtime/keyMap.ts", // as3-coverage 8.1
  "template/runtime/graphicsPlan.ts", // as3-coverage 15.2
  "template/runtime/timers.ts", // as3-coverage 25.2
  "template/runtime/affine.ts", // as3-coverage 26.2
  "template/runtime/overlap.ts", // as3-coverage 26.3
  "src/translate/typeErrorGroups.ts", // robustness 33.1
  "src/outcome/outcome.ts", // robustness 1.1
  "src/outcome/exitCode.ts", // robustness 1.1
  "src/outcome/reasons.ts", // robustness 1.1
  "src/outcome/gaps.ts", // robustness 1.1
  "src/outcome/classifyError.ts", // robustness 7.1
  "src/outcome/outcomeFile.ts", // robustness 2.1 (fs injected, no node:*)
  "src/pipeline/limits.ts", // robustness 10.1
  "src/pipeline/guard.ts", // robustness 10.2 (clock and kill passed in)
  "src/pipeline/cleanup.ts", // robustness 11.1
  "src/facts/swfBody.ts", // robustness 3.1
  "src/facts/readFacts.ts", // robustness 3.1 (inflate passed in)
  "src/facts/abcNames.ts", // robustness 17.1
  "src/facts/embeddedSwf.ts", // robustness 27.1
  "src/facts/unwrap.ts", // unwrap rule (Stream 1)
  "src/sidefiles/sidePaths.ts", // side-file rules (Stream 5)
  "template/runtime/localUrl.ts", // URL rule of the loading classes (Stream 5)
  "src/recover/detect.ts", // robustness 17.2
  "src/recover/record.ts", // robustness 18.3
  "src/translate/flashApiTable.ts", // robustness 14.1
  "src/translate/renderApiStubs.ts", // robustness 14.2
  "src/translate/stubDependents.ts", // robustness 16.2
  "src/convert/buttons.ts", // robustness 20.2
  "template/runtime/buttonModel.ts", // robustness 21.1
];

const FORBIDDEN = [/node:/, /\bDate\b/, /Math\.random/, /localeCompare/, /toLocale/, /["']playwright["']/, /["']pngjs["']/];

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Each file is read once for the whole test file, and the tree is listed once (task 28.6: reads were slow under load). */
const texts = new Map<string, string>();
function read(file: string): string {
  let text = texts.get(file);
  if (text === undefined) {
    text = readFileSync(file, "utf8");
    texts.set(file, text);
  }
  return text;
}
let allTs: string[] | null = null;
function allTsFiles(): string[] {
  allTs ??= [...listTs("src"), ...listTs("scripts"), ...listTs("test")];
  return allTs;
}
function listTs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...listTs(p));
    else if (/\.(ts|tsx|mts|cts)$/.test(e.name)) out.push(p);
  }
  return out.sort();
}

describe("Core purity", () => {
  const verifyCore = readdirSync(join("src", "verify", "core"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => `src/verify/core/${f}`);

  for (const file of [...CORE_FILES, ...verifyCore]) {
    it(`${file} uses no node module, tool import, clock, randomness or locale call`, () => {
      const code = stripComments(read(file));
      for (const re of FORBIDDEN) expect(re.test(code), `${file} ${re}`).toBe(false);
    });
  }

  it("lists existing Core files", () => {
    for (const file of CORE_FILES) expect(existsSync(file), file).toBe(true);
    expect(verifyCore.length).toBeGreaterThan(0);
  });
});

describe("typescript-js imports", () => {
  // The two production importers, plus test files that parse independently of tsSyntaxCheck on purpose.
  // test/support/evalTranslated.ts (21.2) is a test helper that transpiles translated code to run it; the
  // tech.md rule concerns src/ modules, not test helpers.
  const ALLOWED = new Set([
    "src/translate/tsSyntaxCheck.ts",
    "src/translate/typeCheckGate.ts",
    "test/property/translateParse.test.ts",
    "test/support/evalTranslated.ts",
  ]);
  const importRe = /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']typescript-js["']/;

  it("is imported only by the allowed files", () => {
    const offenders = allTsFiles().filter(
      (f) => !ALLOWED.has(f) && importRe.test(read(f)),
    );
    expect(offenders).toEqual([]);
  });

  it("is still imported by the two production files", () => {
    for (const f of ["src/translate/tsSyntaxCheck.ts", "src/translate/typeCheckGate.ts"]) {
      expect(importRe.test(read(f)), f).toBe(true);
    }
  });
});
