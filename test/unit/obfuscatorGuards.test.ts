// Obfuscator guards in decompiled AS3: unwritten registers and a super() inside the guarded block. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { declareUnwrittenRegisters, isRegisterName } from '../../src/translate/registers';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

function translateOne(name: string, source: string): string {
  const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: name } } } as unknown as SceneJson;
  return planTranslate([{ className: name, source }], scene, tsSyntaxCheck).classes[0].text;
}

const GUARDED = `package {
   import flash.display.MovieClip;
   public class Guarded extends MovieClip {
      public function Guarded() {
         while(true) {
            if(!_loc2_) {
               super();
               if(_loc1_) {
                  break;
               }
            }
            addFrameScript(0,this.frame1);
            break;
         }
      }
      internal function frame1() : * {
         var _loc3_:int = 0;
         if(!_loc2_) {
            stop();
         }
         return function():* { return _loc1_; };
      }
   }
}
`;

describe('isRegisterName', () => {
  it('takes _loc digits _ only', () => {
    expect(['_loc1_', '_loc12_'].map(isRegisterName)).toEqual([true, true]);
    expect(['_loc_', '_locA_', 'loc1_', '_loc1', 'x'].map(isRegisterName)).toEqual([false, false, false, false, false]);
  });
});

describe('declareUnwrittenRegisters', () => {
  it('declares each read register that the function does not declare, on the line of its brace', () => {
    const out = declareUnwrittenRegisters(GUARDED);
    const lines = out.split('\n');
    expect(lines).toHaveLength(GUARDED.split('\n').length);
    expect(lines[3]).toBe('      public function Guarded() { var _loc1_; var _loc2_;');
    // frame1 declares _loc3_ itself; the nested function has its own _loc1_.
    expect(lines[15]).toBe('      internal function frame1() : * { var _loc2_;');
    expect(out).toContain('return function():* { var _loc1_; return _loc1_; };');
  });

  it('leaves declared registers, parameters, member reads and sources without registers alone', () => {
    const src = 'package { class A { function f(_loc1_:int):void { var _loc2_:int, _loc3_:int = 1; trace(_loc1_ + _loc2_ + _loc3_ + o._loc4_); } } }';
    expect(declareUnwrittenRegisters(src)).toBe(src);
    expect(declareUnwrittenRegisters('package { class B {} }')).toBe('package { class B {} }');
  });
});

describe('a guarded constructor', () => {
  it('declares the registers and calls super once, at the top', () => {
    const ts = translateOne('Guarded', GUARDED);
    expect(ts.match(/super\(\)/g)).toHaveLength(1);
    expect(ts.indexOf('super();')).toBeLessThan(ts.indexOf('this.frame1 = this.frame1.bind(this);'));
    expect(ts).toContain('; // super(...) is called at the top of the constructor');
    expect(ts).toMatch(/var _loc2_: any;/);
    expect(ts).not.toMatch(/this\._loc[12]_/);
  });

  it('keeps a nested super whose arguments read a local of the constructor where it is', () => {
    const src = `package {
   import flash.display.MovieClip;
   public class Late extends MovieClip {
      public function Late(a:int) {
         var n:int = a + 1;
         if(n > 0) {
            super(n);
         }
      }
   }
}
`;
    const ts = translateOne('Late', src);
    expect(ts).toContain('super(n);');
    expect(ts).not.toContain('called at the top');
  });
});

const UNDECOMPILED = `package {
   public class Jumps {
      public var a:int;
      public function Jumps() {
         super();
      }
      public function f() : void {
         var _loc5_:* = §§pop();
         if(a > 0) {
            §§goto(addr00d1);
         }
         a = 1;
         addr00d1:
         if(_loc5_) {
            a = 2;
         } else {
            a = 3;
         }
      }
      public function g() : int {
         return a;
      }
   }
}
`;

describe('code FFDec could not decompile', () => {
  it('leaves §§ forms untranslated, keeps the rest of the class, and reads a jump label as an empty statement', () => {
    const ts = translateOne('Jumps', UNDECOMPILED);
    expect(tsSyntaxCheck(ts)).toEqual([]);
    expect(ts).not.toMatch(/^[^/]*§§/m); // only in // AS3: comments
    expect(ts).toContain('public g(): number {');
    // The if/else after the label is translated whole (no orphan else).
    expect(ts).toMatch(/if \(_loc5_\) \{\s*this\.a = 2;\s*\} else \{\s*this\.a = 3;\s*\}/);
  });

  it('declares a register whose declaration holds a §§ form, since that statement is not translated', () => {
    expect(declareUnwrittenRegisters(UNDECOMPILED)).toContain('public function f() : void { var _loc5_;');
  });
});

describe('a guarded super() in a class without a base', () => {
  it('is dropped, as a top-level one is', () => {
    const src = `package {
   public class NoBase {
      public function NoBase() {
         if(!_loc2_) {
            super();
         }
         x = 1;
      }
      public var x:int;
   }
}
`;
    const ts = translateOne('NoBase', src);
    expect(ts).not.toMatch(/^\s*super\(/m);
    expect(ts).toContain('; // super(): the class has no base class');
    expect(tsSyntaxCheck(ts)).toEqual([]);
  });
});
