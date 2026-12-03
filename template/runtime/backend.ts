import type { ColorTransform8 } from './scene';
import type { GfxDraw } from './graphicsPlan';
import type { ShapeJson } from './shapeJson';

/** Opaque handle to a backend display node. */
export type NodeHandle = unknown;

/** Shape bounds in shape-origin coordinates. */
export interface ShapeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a TextField asks the backend to draw. width and height are the text box. */
export interface TextDraw {
  text: string;
  color: number;
  width: number;
  height: number;
  /** Text field layout (a DefineEditText field); absent for a field made by script: box at 0, 0, 12 px, left. */
  x?: number;
  y?: number;
  size?: number;
  align?: 'left' | 'right' | 'center' | 'justify';
  font?: string;
  multiline?: boolean;
  wordWrap?: boolean;
  /** The field has the typing focus: a caret is drawn after the text. */
  caret?: boolean;
}
/** A decoded image that a Loader loaded (shim Loader.ts `LoadedImage`); `source` is what the page decoded. */
export interface ImageDraw {
  source: unknown;
  width: number;
  height: number;
}
/** The pixels a Bitmap shows (shim Bitmap.ts): RGBA bytes, not premultiplied, row by row. */
export interface BitmapDraw {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** Linear sampling when the Bitmap is scaled; nearest otherwise. */
  smoothing: boolean;
}
/** The only surface the PixiJS adapter implements. */
export interface RenderBackend {
  /**
   * Builds the drawing of a shape from its Shape_JSON. assetBase is the URL prefix of the assets ("assets/"); an image
   * path of a bitmap fill is relative to it. Throws ShapeJsonError on a fill whose kind is not in DRAWN_FILLS.
   */
  loadShape(symbolId: number, shape: ShapeJson, assetBase: string): Promise<ShapeBounds>;
  createContainer(): NodeHandle;
  createShape(symbolId: number): NodeHandle;
  /**
   * Optional: the shape node is shown at `worldScale` (its scale on the stage). A backend that flattens curves when it
   * draws uses it to draw curves finely enough for that size. The Player calls it when the scale changes.
   */
  setShapeDetail?(node: NodeHandle, worldScale: number): void;
  /** A plain container that holds the placements one mask covers (design section 5); it carries no transform of its own. */
  createClipGroup(): NodeHandle;
  /**
   * Clips `group` to `mask`, or removes the clip with null. The mask node must be in the scene graph (a sibling of the
   * group, same coordinate space); the backend draws it as a mask and never as content, and it stays visible.
   */
  setMask(group: NodeHandle, mask: NodeHandle | null): void;
  addChildAt(parent: NodeHandle, child: NodeHandle, index: number): void;
  removeChild(parent: NodeHandle, child: NodeHandle): void;
  setTransform(
    node: NodeHandle,
    t: { x: number; y: number; scaleX: number; scaleY: number; rotationDeg: number },
  ): void;
  setAlpha(node: NodeHandle, alpha: number): void;
  setVisible(node: NodeHandle, visible: boolean): void;
  setColorMultiplier(node: NodeHandle, r: number, g: number, b: number, a: number): void;
  /**
   * Optional: how the node is mixed with what is below it. `mode` is 'normal', 'multiply', 'screen' or 'add'; the
   * registry sends no other value. A backend without it draws every node as normal.
   */
  setBlendMode?(node: NodeHandle, mode: DrawnBlendMode): void;
  /**
   * Draws a colour transform with offsets (multipliers, offsets and the alpha multiplier) by a filter on the node and
   * resets the multiplier state of setColorMultiplier; null removes the filter. The Player passes the transform with
   * the alpha add term already stripped (colourMatrix.ts, stripAlphaAdd).
   */
  setColorOffset(node: NodeHandle, ct: Readonly<ColorTransform8> | null): void;
  /**
   * Draws code-made graphics (Graphics plan) in the node: below the node's children, in the node's local space so a
   * stroke scales with the node. null clears them. Child indices of addChildAt are unaffected by it.
   */
  setGraphics(node: NodeHandle, ops: readonly GfxDraw[] | null): void;
  /**
   * Draws one line of text in the node, in the device font (12px Times New Roman), 2 pixels in from the node origin;
   * null removes it. It is a child of the node and does not count in addChildAt indices.
   */
  setText(node: NodeHandle, text: TextDraw | null): void;
  /**
   * Draws a loaded image at the node origin at its own size; null removes it. Optional (Stream 5): a backend without
   * it draws no loaded image, and the runtime records Named_Limit `loaded-image-not-drawn`.
   */
  setImage?(node: NodeHandle, image: ImageDraw | null): void;
  /**
   * Draws a Bitmap's pixels at the node origin at their own size; null removes them. Called again with new pixels
   * whenever the BitmapData changes. Optional: a backend without it draws no Bitmap (Named_Limit `bitmap-not-drawn`).
   */
  setBitmap?(node: NodeHandle, bitmap: BitmapDraw | null): void;
  /**
   * Renders the subtree of `node` through `matrix` (a, b, c, d, tx, ty; its own transform, alpha and visibility left
   * out) into a `width` x `height` area and gives the pixels, RGBA not premultiplied. Optional: without it
   * BitmapData.draw of a display object draws nothing.
   */
  rasterize?(node: NodeHandle, matrix: readonly [number, number, number, number, number, number], width: number, height: number): Uint8ClampedArray | null;
  destroyNode(node: NodeHandle): void;
  /** On-page error text. */
  showError(message: string): void;
}

/** The blend modes a backend is asked to draw. */
export type DrawnBlendMode = 'normal' | 'multiply' | 'screen' | 'add';
