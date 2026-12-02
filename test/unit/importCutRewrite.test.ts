// Import-cycle cut in the translator (as3-coverage task 5.2, Requirement 37). Fixture_Classes only.
// Validates: Requirements 37.3, 37.5, 37.9
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { buildReport } from '../../src/translate/report';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { buildClassesTs } from '../../src/emit/planEmit';

function sceneWith(classNames: string[]): SceneJson {
  const symbols: Record<string, unknown> = {};
  classNames.forEach((c, i) => {
    symbols[String(i)] = { type: 'sprite', frames: [], labels: {}, className: c };
  });
  return { formatVersion: 1, rootSymbolId: 0, symbols } as unknown as SceneJson;
}

const cls = (name: string, body: string, base?: string): string =>
  `package {\n  public class ${name}${base ? ` extends ${base}` : ''} {\n${body}\n  }\n}\n`;

/** Base -> Scene -> Fly -> Base: the field initialiser of Base closes the cycle. */
const CYCLE = [
  { className: 'Base', source: cls('Base', '    private var levelScene:* = Scene;\n    public function Base() {\n    }') },
  { className: 'Fly', source: cls('Fly', '    public function Fly() {\n    }', 'Base') },
  { className: 'Scene', source: cls('Scene', '    public function make():Fly {\n      return new Fly();\n    }') },
];

describe('import-cycle cut', () => {
  it('reads the cut class through getDefinitionByName and drops its import', () => {
    const r = planTranslate(CYCLE, sceneWith(['Fly']), tsSyntaxCheck);
    const base = r.classes.find((c) => c.className === 'Base');
    expect(base?.text).toContain("getDefinitionByName('Scene')");
    expect(base?.text).not.toMatch(/import \{[^}]*\bScene\b[^}]*\} from/);
    expect(base?.text).toMatch(/import \{[^}]*getDefinitionByName[^}]*\} from/);
    expect(base?.importRecords.some((x) => x.target === 'Scene')).toBe(false);
    expect(base?.cutSites).toEqual([{ target: 'Scene', line: expect.any(Number) }]);
    expect(r.importCycles ?? []).toEqual([]);
  });

  it('leaves classes outside a cycle unchanged', () => {
    const r = planTranslate(
      [
        { className: 'Base', source: cls('Base', '    private var s:* = Scene;\n    public function Base() {\n    }') },
        { className: 'Fly', source: cls('Fly', '    public function Fly() {\n    }', 'Base') },
        { className: 'Scene', source: cls('Scene', '    public function Scene() {\n    }') },
      ],
      sceneWith(['Fly']),
      tsSyntaxCheck,
    );
    const base = r.classes.find((c) => c.className === 'Base');
    expect(base?.text).not.toContain('getDefinitionByName');
    expect(base?.importRecords.some((x) => x.target === 'Scene')).toBe(true);
  });

  it('keeps the cut class as an import type when a type annotation still names it', () => {
    const r = planTranslate(
      [
        { className: 'Base', source: cls('Base', '    private var s:Scene = Scene;\n    public function Base() {\n    }') },
        CYCLE[1],
        CYCLE[2],
      ],
      sceneWith(['Fly']),
      tsSyntaxCheck,
    );
    const base = r.classes.find((c) => c.className === 'Base');
    expect(base?.text).toMatch(/import type \{ Scene \} from/);
    expect(base?.text).toContain("getDefinitionByName('Scene')");
  });

  it('records import-cycle with the path when the only import is used in a static initialiser', () => {
    const r = planTranslate(
      [
        { className: 'Base', source: cls('Base', '    public static var s:* = Scene;\n    public function Base() {\n    }') },
        CYCLE[1],
        { className: 'Scene', source: cls('Scene', '    public static var f:* = Fly;\n    public function Scene() {\n    }') },
      ],
      sceneWith(['Fly']),
      tsSyntaxCheck,
    );
    // Base and Scene also need Scene and Fly while their modules are evaluated, and each reaches the other.
    expect(r.importCycles).toEqual([
      { className: 'Base', path: ['Scene', 'Fly', 'Base'] },
      { className: 'Fly', path: ['Base', 'Scene', 'Fly'] },
      { className: 'Scene', path: ['Fly', 'Base', 'Scene'] },
    ]);
    expect(r.classes.map((c) => c.className)).toEqual(['Base', 'Fly', 'Scene']);
    expect(r.classes.find((c) => c.className === 'Base')?.text).not.toContain('getDefinitionByName');
  });

  it('cuts the import back to a class whose static initialiser builds an instance, and the cut target registers itself', () => {
    // MathUtil.zero is built while MathUtil's module is evaluated; Vec reads MathUtil in a method and in a field.
    const r = planTranslate(
      [
        { className: 'MathUtil', source: cls('MathUtil', '    public static var zero:Vec = new Vec();\n    public function MathUtil() {\n    }') },
        { className: 'Vec', source: cls('Vec', '    public var m:* = MathUtil;\n    public function len():Number {\n      return MathUtil.zero == null ? 0 : 1;\n    }') },
      ],
      sceneWith(['MathUtil']),
      tsSyntaxCheck,
    );
    expect(r.importCycles ?? []).toEqual([]);
    const vec = r.classes.find((c) => c.className === 'Vec');
    const util = r.classes.find((c) => c.className === 'MathUtil');
    expect(vec?.text).toContain("getDefinitionByName('MathUtil')");
    expect(vec?.text).not.toContain('registerDefinitions');
    // The cut target registers itself after its class, so Vec can read it while other modules are still evaluated.
    expect(util?.text).toMatch(/import \{[^}]*registerDefinitions[^}]*\} from/);
    expect(util?.text.trimEnd().endsWith('registerDefinitions({ "MathUtil": MathUtil });')).toBe(true);
  });

  it('registers every emitted class in classes.ts only when a cut exists', () => {
    const scene = sceneWith(['Fly']);
    const without = buildClassesTs(scene, ['Base', 'Fly', 'Scene']);
    expect(without).not.toContain('registerDefinitions');
    const withAll = buildClassesTs(scene, ['Base', 'Fly', 'Scene'], new Set(), new Map(), true);
    expect(withAll).toContain('registerDefinitions({');
    expect(withAll).toContain('"Scene": Scene,');
    expect(withAll).toContain('"Fly": Fly,');
    expect(withAll).toContain('export const classRegistry = {\n  "Fly": Fly,\n};');
  });

  it('the Translation_Report lists the cut sites and an import-cycle problem', () => {
    const report = buildReport([], null, {
      importCuts: [{ className: 'Base', target: 'Scene', line: 5 }],
      problems: [{ kind: 'import-cycle', message: 'Fly extends Base', path: 'Fly' }],
    });
    expect(report.importCuts).toEqual([{ className: 'Base', target: 'Scene', line: 5 }]);
    expect(report.problems?.[0].kind).toBe('import-cycle');
  });
});

describe('Flash classes looked up by name', () => {
  it('registers a Shim class under the Flash name code writes in a string, only when classes are registered', async () => {
    const { flashDefinitionNames } = await import('../../src/emit/planEmit');
    const names = flashDefinitionNames([
      'x = getDefinitionByName("flash.events.Event");',
      "y = 'flash.display.MovieClip';",
      '// z = "flash.geom.Point";',
      'w = "flash.media.Camera"; v = "game.Event";',
    ]);
    expect([...names]).toEqual([['flash.display.MovieClip', 'MovieClip'], ['flash.events.Event', 'Event']]);
    const scene = sceneWith(['Fly']);
    const ts = buildClassesTs(scene, ['Base', 'Fly', 'Scene'], new Set(), new Map(), true, names);
    expect(ts).toContain("import { registerDefinitions, Event as Shim_Event, MovieClip as Shim_MovieClip } from '../shim';");
    expect(ts).toContain('  "flash.events.Event": Shim_Event,');
    expect(buildClassesTs(scene, ['Base', 'Fly', 'Scene'], new Set(), new Map(), false, names)).not.toContain('Shim_');
  });
});
