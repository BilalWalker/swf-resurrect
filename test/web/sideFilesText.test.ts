// Result-page words for the child-swf gap (Stream 5).
import { describe, expect, it } from 'vitest';
import { gapLines } from '../../web/client/src/outcomeText';

describe('child-swf gap words', () => {
  it('says plainly that SWFs next to the main file were not converted', () => {
    expect(gapLines([{ kind: 'child-swf', count: 1, examples: ['levels/two.swf'] }])).toEqual([{ kind: 'child-swf', text: '1 SWF next to the main file was not converted' }]);
    expect(gapLines([{ kind: 'child-swf', count: 3, examples: [] }])[0].text).toBe('3 SWFs next to the main file were not converted');
  });
});
