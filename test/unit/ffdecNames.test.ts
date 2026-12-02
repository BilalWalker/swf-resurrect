// Names FFDec escapes with section signs (src/convert/ffdecNames.ts, src/translate/escapedScene.ts). Fixture text only.
import { describe, expect, it } from 'vitest';
import { escapedInner, escapedNamesIn, escapedScriptClass, mangleEscapedName, replaceEscapedNames } from '../../src/convert/ffdecNames';
import { qualifiedFromScriptPath } from '../../src/convert/qualifiedName';
import { renameEscapedInScene } from '../../src/translate/escapedScene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import type { SceneJson } from '../../template/runtime/scene';

describe('mangleEscapedName', () => {
  it('gives an identifier that keeps ASCII letters, digits, _ and $ and writes the rest as code points', () => {
    expect(mangleEscapedName('class')).toBe('$class');
    expect(mangleEscapedName('default finally')).toBe('$default_x20_finally');
    expect(mangleEscapedName('[U')).toBe('$_x5b_U');
    expect(mangleEscapedName('_-4A')).toBe('$__x2d_4A');
    expect(mangleEscapedName('˸')).toBe('$_x2f8_');
  });
});

describe('escaped names in source', () => {
  it('replaces each escaped name in code, not in strings or comments, and passes over the §§ forms', () => {
    const src = [
      'package §native while§ {',
      '  public class §default finally§ extends MovieClip {',
      '    public var §[U§:MovieClip; // §not this§',
      '    public function f():void { o.§public§ = "§nor this§"; §§push(1); §§goto(addr1); }',
      '  }',
      '}',
    ].join('\n');
    const out = replaceEscapedNames(src);
    expect(out.split('\n')).toHaveLength(6);
    expect(out).toContain('package $native_x20_while {');
    expect(out).toContain('public class $default_x20_finally extends');
    expect(out).toContain('public var $_x5b_U:MovieClip; // §not this§');
    expect(out).toContain('o.$public = "§nor this§"; §§push(1); §§goto(addr1);');
    expect([...escapedNamesIn(src)].sort()).toEqual(['[U', 'default finally', 'native while', 'public']);
    expect(replaceEscapedNames('var a = 1;')).toBe('var a = 1;');
  });

  it('reads a whole escaped segment only', () => {
    expect(escapedInner('§a b§')).toBe('a b');
    expect(['§§', '§a', 'a§', '§a§b§', 'a'].map(escapedInner)).toEqual([null, null, null, null, null]);
  });
});

describe('script paths', () => {
  it('names a class whose path FFDec escaped by its identifiers, and keeps the original for the scene', () => {
    expect(qualifiedFromScriptPath('§native while§/§default finally§.as')).toBe('$native_x20_while.$default_x20_finally');
    expect(qualifiedFromScriptPath('game/Main.as')).toBe('game.Main');
    expect(escapedScriptClass('game/§_-f§.as')).toEqual({ original: 'game._-f', mangled: 'game.$__x2d_f' });
    expect(escapedScriptClass('game/Main.as')).toBeNull();
  });
});

function scene(): SceneJson {
  return {
    formatVersion: 3,
    stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': {
        type: 'sprite', frameCount: 1, labels: [], className: 'native while.default finally',
        frames: [[
          { symbolId: 1, depth: 1, name: '[U', matrix: [1, 0, 0, 1, 0, 0], colorTransform: [1, 1, 1, 1, 0, 0, 0, 0] },
          { symbolId: 1, depth: 2, name: 'plain', matrix: [1, 0, 0, 1, 0, 0], colorTransform: [1, 1, 1, 1, 0, 0, 0, 0] },
        ]],
      },
      '1': { type: 'sprite', frameCount: 1, labels: [], frames: [[]] },
    },
  } as unknown as SceneJson;
}

describe('renameEscapedInScene', () => {
  it('renames the linked class and the instances the scripts name escaped, and nothing else', () => {
    const s = scene();
    const changed = renameEscapedInScene(s, ['§native while§/§default finally§.as', 'game/Main.as'], ['var x = §[U§;']);
    expect(changed).toBe(true);
    const root = s.symbols['0'] as { className?: string; frames: Array<Array<{ name: string }>> };
    expect(root.className).toBe('$native_x20_while.$default_x20_finally');
    expect(root.frames[0].map((e) => e.name)).toEqual(['$_x5b_U', 'plain']);
    expect(renameEscapedInScene(scene(), ['game/Main.as'], ['var x = 1;'])).toBe(false);
  });
});

describe('translating escaped names', () => {
  it('translates a class whose names FFDec escaped into TypeScript that parses', () => {
    const src = [
      'package §native while§ {',
      '   import flash.display.MovieClip;',
      '   public class §default finally§ extends MovieClip {',
      '      public var §class§:int = 1;',
      '      public function §do use§():int { return §class§ + this.§class§; }',
      '   }',
      '}',
    ].join('\n');
    const name = '$native_x20_while.$default_x20_finally';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: name } } } as unknown as SceneJson;
    const r = planTranslate([{ className: name, source: src }], sc, tsSyntaxCheck);
    const text = r.classes[0].text;
    expect(text).toContain('export class $default_x20_finally extends MovieClip');
    expect(text).toContain('$do_x20_use(): number');
    expect(text).toContain('return this.$class + this.$class;');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });
});
