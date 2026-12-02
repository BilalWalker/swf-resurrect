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

  it('a static initialiser runs on first use, so its uses do not close a cycle at load', () => {
    const r = planTranslate(
      [
        { className: 'Base', source: cls('Base', '    public static var s:* = Scene;\n    public function Base() {\n    }') },
        CYCLE[1],
        { className: 'Scene', source: cls('Scene', '    public static var f:* = Fly;\n    public function Scene() {\n    }') },
      ],
      sceneWith(['Fly']),
      tsSyntaxCheck,
    );
    // Fly extends Base and Base reaches Fly through Scene; the first import of Base on that path is cut.
    expect(r.importCycles ?? []).toEqual([]);
    const base = r.classes.find((c) => c.className === 'Base')?.text ?? '';
    expect(base).toContain("Base.__s_s = (getDefinitionByName('Scene'));");
    expect(base).toContain('public static get s(): any {');
  });

  it('a static initialiser that builds an instance runs in __clinit, on the first read or write of a static', () => {
    const r = planTranslate(
      [
        { className: 'MathUtil', source: cls('MathUtil', '    public static const ONE:int = 1;\n    public static var zero:Vec = new Vec();\n    public static var names:Array = ["a", 2, -3];\n    public function MathUtil() {\n    }') },
        { className: 'Vec', source: cls('Vec', '    public var m:* = MathUtil;\n    public function len():Number {\n      return MathUtil.zero == null ? 0 : MathUtil.ONE;\n    }') },
      ],
      sceneWith(['MathUtil']),
      tsSyntaxCheck,
    );
    expect(r.importCycles ?? []).toEqual([]);
    const util = r.classes.find((c) => c.className === 'MathUtil')?.text ?? '';
    const vec = r.classes.find((c) => c.className === 'Vec')?.text ?? '';
    // Literal initialisers stay plain fields; the computed one is lazy and needs no cut.
    expect(util).toContain('public static readonly ONE: number = 1;');
    expect(util).toContain('public static names: any[] | null = ["a", 2, -3];');
    expect(util).toContain('private static __s_zero: Vec | null;');
    expect(util).toMatch(/public static get zero\(\): Vec \| null \{\s*MathUtil.__clinit\(\);\s*return MathUtil.__s_zero;\s*\}/);
    expect(util).toMatch(/public static set zero\(v: Vec \| null\) \{\s*MathUtil.__clinit\(\);\s*MathUtil.__s_zero = v;\s*\}/);
    expect(util).toMatch(/private static __clinit\(\): void \{\s*if \(MathUtil.__clinitDone\) return;\s*MathUtil.__clinitDone = true;\s*MathUtil.__s_zero = new Vec\(\);\s*\}/);
    expect(vec).not.toContain('getDefinitionByName');
    expect(tsSyntaxCheck(util)).toEqual([]);
  });

  it('a static const with a computed initialiser has a getter and no setter', () => {
    const r = planTranslate(
      [{ className: 'K', source: cls('K', '    public static const ZERO:Object = new Object();\n    public function K() {\n    }') }],
      sceneWith(['K']),
      tsSyntaxCheck,
    );
    const k = r.classes[0].text;
    expect(k).toContain('public static get ZERO(): any {');
    expect(k).not.toContain('static set ZERO');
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
