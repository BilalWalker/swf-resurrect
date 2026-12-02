// gotoAndStop(frame, null): AS3 code passes null for "no scene" (the default of the parameter in Flash is null).
import { describe, expect, it } from 'vitest';
import { ArgumentError } from '../../template/shim/errors';
import { resolveGotoTarget } from '../../template/shim/timelineLookup';

const scenes = [
  { name: 'Intro', firstFrame: 1 },
  { name: 'Game', firstFrame: 11 },
];

describe('goto with a null scene', () => {
  it('is the current scene, as with no scene at all', () => {
    expect(resolveGotoTarget(3, null, scenes, [], 12, 20)).toBe(13);
    expect(resolveGotoTarget(3, undefined, scenes, [], 12, 20)).toBe(13);
    expect(resolveGotoTarget(3, null, scenes, [], 2, 20)).toBe(3);
    expect(resolveGotoTarget('end', null, scenes, [{ name: 'end', frame: 20 }], 2, 20)).toBe(20);
  });
  it('a name that matches no scene still throws Error #2108, the empty string included', () => {
    expect(() => resolveGotoTarget(1, 'Nowhere', scenes, [], 1, 20)).toThrow(ArgumentError);
    expect(() => resolveGotoTarget(1, '', scenes, [], 1, 20)).toThrow(/Scene  was not found/);
    expect(resolveGotoTarget(2, 'Game', scenes, [], 1, 20)).toBe(12);
  });
});
