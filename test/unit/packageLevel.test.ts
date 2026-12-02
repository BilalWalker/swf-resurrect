// Package-level constants, variables and functions (`package a { public const x:T = ...; }`). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const SOURCES = [
  { className: 'lib.logger', source: 'package lib {\n   public const logger:Logger = new Logger("x");\n}\n' },
  { className: 'lib.counter', source: 'package lib {\n   public var counter:int = 0;\n}\n' },
  { className: 'lib.Logger', source: 'package lib {\n   public class Logger {\n      public function Logger(n:String) {}\n      public function error(m:String):void { trace(m); }\n   }\n}\n' },
  { className: 'lib.absoluteURI', source: 'package lib {\n   public function absoluteURI(path:String, option:* = null):String {\n      var x:int = 1;\n      return path + x;\n   }\n}\n' },
  { className: 'app.Main', source: 'package app {\n   import lib.logger;\n   import lib.counter;\n   import lib.absoluteURI;\n   import flash.display.MovieClip;\n   public class Main extends MovieClip {\n      public function Main() { logger.error(absoluteURI("a") + counter); }\n   }\n}\n' },
];

function translated(): Map<string, string> {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'app.Main' } } } as unknown as SceneJson;
  return new Map(planTranslate(SOURCES, sc, tsSyntaxCheck).classes.map((c) => [c.className, c.text]));
}

describe('package-level declarations', () => {
  it('export a constant, a variable and a function under their names, with their imports', () => {
    const out = translated();
    expect(out.get('lib.logger')).toContain("import { Logger } from './Logger';");
    expect(out.get('lib.logger')).toContain('export const logger: Logger | null = new Logger("x");');
    expect(out.get('lib.counter')).toContain('export let counter: number = 0;');
    expect(out.get('lib.absoluteURI')).toContain('export function absoluteURI(path: string | null, option: any = null): string | null {');
    for (const t of out.values()) expect(tsSyntaxCheck(t)).toEqual([]);
  });

  it('are imported by name where they are used', () => {
    const main = translated().get('app.Main') ?? '';
    expect(main).toContain("import { logger } from '../lib/logger';");
    expect(main).toContain("import { absoluteURI } from '../lib/absoluteURI';");
    expect(main).toContain('logger.error(absoluteURI("a") + counter);');
  });
});
