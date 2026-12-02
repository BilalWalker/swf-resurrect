// Filters (as3-coverage task 16.3, Requirement 16). Stored, not drawn. The other filter classes are in Filters.ts.
import { registerClassName } from './classNames';
import { BitmapFilter } from './Filters';

export class GlowFilter extends BitmapFilter {
  constructor(
    public color = 0xff0000,
    public alpha = 1,
    public blurX = 6,
    public blurY = 6,
    public strength = 2,
    public quality = 1,
    public inner = false,
    public knockout = false,
  ) {
    super();
  }
}
registerClassName(GlowFilter, 'GlowFilter');
