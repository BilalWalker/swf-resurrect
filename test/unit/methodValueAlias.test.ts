import { describe, expect, it } from "vitest";
import { planTranslate } from "../../src/translate/planTranslate";
import { tsSyntaxCheck } from "../../src/translate/tsSyntaxCheck";

// A method read as a value through a local typed as the class (`var s:A = this; o.f = s.go`) is a bound
// method closure in AS3, so it gets the constructor bind (Requirement 22.13). jacksmith-14015 shape.

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { "0": { type: "sprite", frames: [], labels: {}, className: "A" } } } as never;
const tr = (body: string, extra = "") =>
  planTranslate(
    [
      {
        className: "A",
        source:
          "package {\nimport flash.display.Sprite;\nimport flash.events.Event;\n" +
          `public class A extends Sprite {\npublic var c:Sprite;\n${body}\n` +
          "public function go():void { c.addChild(new Sprite()); }\npublic function tick(e:Event):void {}\n}\n}\n" +
          extra,
      },
    ],
    scene,
    tsSyntaxCheck,
  ).classes.find((c) => c.className === "A")!.text;
const binds = (text: string): string[] => [...text.matchAll(/this\.(\w+) = this\.\1\.bind\(this\);/g)].map((m) => m[1]!);

describe("method value through a local typed as the class", () => {
  it("binds a method stored through a this alias", () => {
    const text = tr('public function A() { var s:A = this; var o:Object = {}; o["f"] = s.go; s.addEventListener(Event.ENTER_FRAME, s.tick); }');
    expect(binds(text)).toEqual(["go", "tick"]);
  });

  it("does not bind a call through the alias", () => {
    const text = tr("public function A() { var s:A = this; s.go(); }");
    expect(binds(text)).toEqual([]);
  });

  it("does not bind a method of a local of another type", () => {
    const text = tr("public function A() { var s:Sprite = this; var o:Object = {}; o.f = s.go; }");
    expect(binds(text)).toEqual([]);
  });
});
