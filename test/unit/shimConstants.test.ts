import { describe, expect, it } from 'vitest';
import * as shim from '../../template/shim';

describe('Flash constant classes', () => {
  it('carry the values Flash gives them', () => {
    expect([shim.StageQuality.LOW, shim.StageQuality.MEDIUM, shim.StageQuality.HIGH, shim.StageQuality.BEST]).toEqual(['low', 'medium', 'high', 'best']);
    expect([shim.StageAlign.TOP_LEFT, shim.StageAlign.BOTTOM_RIGHT, shim.StageAlign.TOP]).toEqual(['TL', 'BR', 'T']);
    expect([shim.StageDisplayState.NORMAL, shim.StageDisplayState.FULL_SCREEN]).toEqual(['normal', 'fullScreen']);
    expect([shim.TextFieldAutoSize.NONE, shim.TextFieldAutoSize.LEFT, shim.TextFieldAutoSize.CENTER]).toEqual(['none', 'left', 'center']);
    expect([shim.TextFieldType.DYNAMIC, shim.TextFieldType.INPUT]).toEqual(['dynamic', 'input']);
    expect([shim.AntiAliasType.ADVANCED, shim.GridFitType.SUBPIXEL]).toEqual(['advanced', 'subpixel']);
    expect([shim.BlendMode.NORMAL, shim.BlendMode.ADD, shim.BlendMode.HARDLIGHT]).toEqual(['normal', 'add', 'hardlight']);
    expect([shim.LineScaleMode.NONE, shim.CapsStyle.SQUARE, shim.JointStyle.MITER]).toEqual(['none', 'square', 'miter']);
    expect([shim.KeyLocation.STANDARD, shim.KeyLocation.LEFT, shim.KeyLocation.RIGHT, shim.KeyLocation.NUM_PAD]).toEqual([0, 1, 2, 3]);
  });
  it('the type and autoSize names are the values a TextField takes', () => {
    const t = new shim.TextField();
    t.type = shim.TextFieldType.INPUT;
    expect(t._input).toBe(true);
    expect(t.autoSize).toBe(shim.TextFieldAutoSize.NONE);
    expect(t.type).toBe(shim.TextFieldType.INPUT);
  });
  it('the ones asked for by name are all exported, with those that were there before', () => {
    for (const n of [
      'TextFormatAlign', 'StageQuality', 'StageAlign', 'StageScaleMode', 'StageDisplayState', 'TextFieldAutoSize', 'TextFieldType',
      'AntiAliasType', 'GridFitType', 'BlendMode', 'LineScaleMode', 'CapsStyle', 'JointStyle', 'GradientType', 'SpreadMethod',
      'InterpolationMethod', 'KeyLocation',
    ]) {
      expect(Object.keys(shim), n).toContain(n);
    }
  });
});
