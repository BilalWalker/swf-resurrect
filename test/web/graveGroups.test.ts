import { describe, expect, it } from 'vitest';
import { groupUnsupported, type GraveEntry } from '../../web/client/src/graveGroups';

const e = (kind: string, message: string, id: number | null = null, tag: string | null = null): GraveEntry => ({ kind, message, id, tag });
const VERSION = 'swf-version at line 1: SWF version 6: names are case-insensitive';

describe('groupUnsupported', () => {
  it('merges entries that say the same thing about different scripts into one row with every place', () => {
    const groups = groupUnsupported([
      e('avm1-limit', `scripts/DefineButton2_101/on(release).as: ${VERSION}`, null, 'button_b101_1'),
      e('avm1-limit', `scripts/frame_1/DoAction.as: ${VERSION}`, null, 'frame_root_f1'),
      e('avm1-limit', `scripts/frame_2/DoAction.as: ${VERSION}`, null, 'frame_root_f2'),
    ]);
    expect(groups).toEqual([
      {
        kind: 'avm1-limit',
        message: VERSION,
        count: 3,
        places: ['button_b101_1 · scripts/DefineButton2_101/on(release).as', 'frame_root_f1 · scripts/frame_1/DoAction.as', 'frame_root_f2 · scripts/frame_2/DoAction.as'],
      },
    ]);
  });

  it('merges the same message on several character ids and on several text fields', () => {
    const groups = groupUnsupported([
      e('sound', 'DefineSoundTag (sound) is unsupported', 7),
      e('text', 'text field 22: leading, indent and margins are not drawn', 22),
      e('sound', 'DefineSoundTag (sound) is unsupported', 9),
      e('text', 'text field 46: leading, indent and margins are not drawn', 46),
    ]);
    expect(groups.map((g) => [g.kind, g.message, g.count, g.places])).toEqual([
      ['sound', 'DefineSoundTag (sound) is unsupported', 2, ['id 7', 'id 9']],
      ['text', 'leading, indent and margins are not drawn', 2, ['id 22 · text field 22', 'id 46 · text field 46']],
    ]);
  });

  it('keeps entries apart when the kind or the message differs', () => {
    const groups = groupUnsupported([e('sound', 'same words', 1), e('text', 'same words', 1), e('sound', 'other words', 1)]);
    expect(groups.map((g) => g.count)).toEqual([1, 1, 1]);
  });

  it('drops nothing: the counts add up to the entries, and an entry without a place still counts', () => {
    const list = [e('a', 'x'), e('a', 'x'), e('a', 'x', 3), e('b', 'y', null, 't'), e('a', 'scripts/q.as: x')];
    const groups = groupUnsupported(list);
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(list.length);
    expect(groups[0]).toEqual({ kind: 'a', message: 'x', count: 4, places: ['id 3', 'scripts/q.as'] });
  });

  it('keeps the order of first appearance and gives no group for an empty list', () => {
    expect(groupUnsupported([e('b', 'y'), e('a', 'x'), e('b', 'y')]).map((g) => g.kind)).toEqual(['b', 'a']);
    expect(groupUnsupported([])).toEqual([]);
  });
});
