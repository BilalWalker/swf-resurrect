/**
 * flash.geom.ColorTransform: each channel is value * multiplier + offset.
 *
 * Evidence: the formulas are those of the AS1/2 class in template/avm1/geom.ts, which is checked against
 * Ruffle's avm1 `color_transform` test (test/unit/avm1Runtime.geom.test.ts); AS3 names the colour property
 * `color` where AS1/2 names it `rgb`. The AS3 class itself was not measured against Flash or Ruffle.
 */
export class ColorTransform {
  redMultiplier: number;
  greenMultiplier: number;
  blueMultiplier: number;
  alphaMultiplier: number;
  redOffset: number;
  greenOffset: number;
  blueOffset: number;
  alphaOffset: number;
  constructor(
    redMultiplier = 1,
    greenMultiplier = 1,
    blueMultiplier = 1,
    alphaMultiplier = 1,
    redOffset = 0,
    greenOffset = 0,
    blueOffset = 0,
    alphaOffset = 0,
  ) {
    this.redMultiplier = redMultiplier;
    this.greenMultiplier = greenMultiplier;
    this.blueMultiplier = blueMultiplier;
    this.alphaMultiplier = alphaMultiplier;
    this.redOffset = redOffset;
    this.greenOffset = greenOffset;
    this.blueOffset = blueOffset;
    this.alphaOffset = alphaOffset;
  }
  /** The three colour offsets as 0xRRGGBB. */
  get color(): number {
    return ((this.redOffset & 255) << 16) | ((this.greenOffset & 255) << 8) | (this.blueOffset & 255);
  }
  /** Sets the three colour offsets from 0xRRGGBB and the three colour multipliers to 0; alpha is left as it is. */
  set color(value: number) {
    this.redMultiplier = 0;
    this.greenMultiplier = 0;
    this.blueMultiplier = 0;
    this.redOffset = (value >> 16) & 0xff;
    this.greenOffset = (value >> 8) & 0xff;
    this.blueOffset = value & 0xff;
  }
  /** This transform, then `second` applied inside it: offsets first (they use this one's old multipliers). */
  concat(second: ColorTransform): void {
    this.redOffset += this.redMultiplier * second.redOffset;
    this.greenOffset += this.greenMultiplier * second.greenOffset;
    this.blueOffset += this.blueMultiplier * second.blueOffset;
    this.alphaOffset += this.alphaMultiplier * second.alphaOffset;
    this.redMultiplier *= second.redMultiplier;
    this.greenMultiplier *= second.greenMultiplier;
    this.blueMultiplier *= second.blueMultiplier;
    this.alphaMultiplier *= second.alphaMultiplier;
  }
  toString(): string {
    return (
      `(redMultiplier=${this.redMultiplier}, greenMultiplier=${this.greenMultiplier}, blueMultiplier=${this.blueMultiplier}, ` +
      `alphaMultiplier=${this.alphaMultiplier}, redOffset=${this.redOffset}, greenOffset=${this.greenOffset}, ` +
      `blueOffset=${this.blueOffset}, alphaOffset=${this.alphaOffset})`
    );
  }
}
