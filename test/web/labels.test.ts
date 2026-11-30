import { describe, expect, it } from 'vitest';
import { gamesFirst, isGameSample, uploadLimits } from '../../web/client/src/labels';

describe('upload limits line', () => {
  it('names ActionScript 3 (1 and 2 in part), the size limit and the time from the server options', () => {
    expect(uploadLimits(20, 300)).toBe('ActionScript 3 .swf (ActionScript 1 and 2 in part), up to 20 MB. Usually under a minute, at most 5 min.');
    expect(uploadLimits(8, 90)).toContain('at most 90 s');
  });
});

describe('games first', () => {
  const names = (list: ReadonlyArray<{ name: string }>): string[] => list.map((s) => s.name);

  it('lists the game samples first and keeps the order of the rest', () => {
    const samples = ['3_joystick', 'clickgoto', 'entity_game', 'radial', 'spacer', 'tweendemo'].map((name) => ({ name }));
    expect(names(gamesFirst(samples))).toEqual(['entity_game', 'spacer', '3_joystick', 'clickgoto', 'radial', 'tweendemo']);
  });

  it('changes nothing when no game sample is present, and loses no sample', () => {
    const samples = [{ name: 'radial' }, { name: 'clickgoto' }];
    expect(names(gamesFirst(samples))).toEqual(['radial', 'clickgoto']);
    expect(gamesFirst([{ name: 'spacer' }, { name: 'radial' }])).toHaveLength(2);
  });

  it('knows which samples are games', () => {
    expect(isGameSample('spacer')).toBe(true);
    expect(isGameSample('radial')).toBe(false);
  });
});
