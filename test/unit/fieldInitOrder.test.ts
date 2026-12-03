// AS3 sets field initialisers before the constructor runs; constant ones must be visible to the base constructor
// (design 21.1, D42). The case is fl.controls.TextInput: UIComponent's constructor calls configUI, which reads
// TextInput's `_editable = true`.
import { describe, expect, it } from "vitest";
import { planTranslate } from "../../src/translate/planTranslate";
import type { SceneJson } from "../../template/runtime/scene";
import { tsSyntaxCheck } from "../../src/translate/tsSyntaxCheck";
import { evalTranslated } from "../support/evalTranslated";

const scene = {
  formatVersion: 1,
  rootSymbolId: 0,
  symbols: { "0": { type: "sprite", frames: [], labels: {}, className: "Kid" } },
} as unknown as SceneJson;

const BASE = `package {
  public class Base {
    public var seen:String;
    public function Base() { configUI(); }
    protected function configUI():void {}
  }
}
`;
const KID = `package {
  public class Kid extends Base {
    protected var _editable:Boolean = true;
    protected var label:String = "ok";
    protected var count:int = -2;
    protected var later:Number;
    protected var list:Array = [1, 2];
    protected var made:Object = { a: 1 };
    public static var shared:int = 5;
    public function Kid() { super(); }
    override protected function configUI():void {
      seen = _editable + "," + label + "," + count;
      later = 7;
    }
    public function get laterValue():Number { return later; }
    public function get listLength():int { return list.length; }
  }
}
`;

function build() {
  const plan = planTranslate(
    [{ className: "Base", source: BASE }, { className: "Kid", source: KID }],
    scene,
    tsSyntaxCheck,
  );
  const base = plan.classes.find((c) => c.className === "Base")!;
  const kid = plan.classes.find((c) => c.className === "Kid")!;
  const exports = evalTranslated(kid.text, { "./Base": evalTranslated(base.text) });
  return { text: kid.text, Kid: exports.Kid };
}

describe("constant field initialisers before super() (D42)", () => {
  it("a base constructor that calls an override sees the constant initialisers", () => {
    const k = new (build().Kid)();
    expect(k.seen).toBe("true,ok,-2");
  });

  it("a type default does not reset a value the base constructor wrote", () => {
    const k = new (build().Kid)();
    expect(k.laterValue).toBe(7);
  });

  it("an instance writes its own value and leaves the prototype default alone", () => {
    const { Kid } = build();
    const a = new Kid();
    a._editable = false;
    expect(new Kid()._editable).toBe(true);
    expect(a._editable).toBe(false);
  });

  it("emits declare plus a static block for constants, and makes collection literals on first use (D42, amended)", () => {
    const { text } = build();
    expect(text).toContain("protected declare _editable: boolean;");
    expect(text).toContain('Object.defineProperty(this.prototype, "_editable", { value: true, writable: true, configurable: true });');
    expect(text).toContain('Object.defineProperty(this.prototype, "later", { value: NaN, writable: true, configurable: true });');
    expect(text).toMatch(/protected declare list: /);
    expect(text).toContain("get() { const v = [1, 2];");
    expect(text).toMatch(/protected declare made: /);
    expect(text).toContain("get() { const v = { a: 1 };");
    expect(text).toContain("static shared: number = 5;");
    expect(new (build().Kid)().listLength).toBe(2);
  });

  it("a class that extends nothing keeps plain field initialisers", () => {
    const base = BASE.replace("public var seen:String;", "public var seen:String = \"x\";");
    const plan = planTranslate([{ className: "Base", source: base }, { className: "Kid", source: KID }], scene, tsSyntaxCheck);
    const text = plan.classes.find((c) => c.className === "Base")!.text;
    expect(text).toContain('public seen: string | null = "x";');
    expect(text).not.toContain("Object.defineProperty(this.prototype");
  });
});
