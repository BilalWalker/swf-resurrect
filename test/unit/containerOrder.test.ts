import { describe, expect, it } from "vitest";
import { ArgumentError } from "../../template/shim/errors";
import { Event } from "../../template/shim/events";
import { Sprite } from "../../template/shim/Sprite";

function box(n: number): { host: Sprite; kids: Sprite[] } {
  const host = new Sprite();
  const kids: Sprite[] = [];
  for (let i = 0; i < n; i++) {
    const k = new Sprite();
    k.name = `k${i}`;
    kids.push(host.addChild(k));
  }
  return { host, kids };
}
const names = (s: Sprite): string[] => s._children.map((c) => c.name);

describe("DisplayObjectContainer child order", () => {
  it("addChildAt puts a new child at the index and sends added", () => {
    const { host } = box(2);
    const n = new Sprite();
    n.name = "new";
    let added = 0;
    n.addEventListener(Event.ADDED, () => added++);
    expect(host.addChildAt(n, 0)).toBe(n);
    expect(names(host)).toEqual(["new", "k0", "k1"]);
    expect([n.parent === host, added]).toEqual([true, 1]);
    const top = new Sprite();
    top.name = "top";
    host.addChildAt(top, host.numChildren);
    expect(names(host)).toEqual(["new", "k0", "k1", "top"]);
  });
  it("addChildAt takes a child from another container, with removed there and added here", () => {
    const a = box(1);
    const b = box(1);
    const seen: string[] = [];
    a.kids[0]!.addEventListener(Event.REMOVED, () => seen.push("removed"));
    a.kids[0]!.addEventListener(Event.ADDED, () => seen.push("added"));
    b.host.addChildAt(a.kids[0]!, 0);
    expect([a.host.numChildren, b.host.numChildren, a.kids[0]!.parent === b.host]).toEqual([0, 2, true]);
    expect(seen).toEqual(["removed", "added"]);
  });
  it("addChildAt of a child of this container only moves it, with no event", () => {
    const { host, kids } = box(3);
    let events = 0;
    kids[0]!.addEventListener(Event.ADDED, () => events++);
    kids[0]!.addEventListener(Event.REMOVED, () => events++);
    host.addChildAt(kids[0]!, 2);
    expect(names(host)).toEqual(["k1", "k2", "k0"]);
    host.addChildAt(kids[0]!, 3);
    expect(names(host)).toEqual(["k1", "k2", "k0"]);
    expect(events).toBe(0);
  });
  it("addChildAt refuses a bad index and an ancestor", () => {
    const { host, kids } = box(1);
    expect(() => host.addChildAt(new Sprite(), 2)).toThrow(RangeError);
    expect(() => host.addChildAt(new Sprite(), -1)).toThrow(RangeError);
    expect(() => kids[0]!.addChildAt(host, 0)).toThrow();
    expect(names(host)).toEqual(["k0"]);
  });
  it("removeChildAt removes and returns the child at the index", () => {
    const { host, kids } = box(3);
    expect(host.removeChildAt(1)).toBe(kids[1]);
    expect(names(host)).toEqual(["k0", "k2"]);
    expect(kids[1]!.parent).toBeNull();
    expect(() => host.removeChildAt(2)).toThrow(RangeError);
  });
  it("removeChildren removes all, or a range with both ends included", () => {
    const all = box(3);
    all.host.removeChildren();
    expect(all.host.numChildren).toBe(0);
    all.host.removeChildren();
    const part = box(4);
    part.host.removeChildren(1, 2);
    expect(names(part.host)).toEqual(["k0", "k3"]);
    part.host.removeChildren(1);
    expect(names(part.host)).toEqual(["k0"]);
    expect(() => part.host.removeChildren(0, 5)).toThrow(RangeError);
  });
  it("getChildIndex gives the index of a child and throws ArgumentError for another object", () => {
    const { host, kids } = box(3);
    expect(host.getChildIndex(kids[2]!)).toBe(2);
    expect(() => host.getChildIndex(new Sprite())).toThrow(ArgumentError);
  });
  it("setChildIndex moves a child and the others close the gap", () => {
    const { host, kids } = box(4);
    host.setChildIndex(kids[0]!, 2);
    expect(names(host)).toEqual(["k1", "k2", "k0", "k3"]);
    host.setChildIndex(kids[3]!, 0);
    expect(names(host)).toEqual(["k3", "k1", "k2", "k0"]);
    expect(() => host.setChildIndex(kids[0]!, 4)).toThrow(RangeError);
    expect(() => host.setChildIndex(new Sprite(), 0)).toThrow(ArgumentError);
  });
  it("swapChildren and swapChildrenAt exchange two places", () => {
    const { host, kids } = box(3);
    host.swapChildren(kids[0]!, kids[2]!);
    expect(names(host)).toEqual(["k2", "k1", "k0"]);
    host.swapChildrenAt(0, 1);
    expect(names(host)).toEqual(["k1", "k2", "k0"]);
    expect(() => host.swapChildren(kids[0]!, new Sprite())).toThrow(ArgumentError);
    expect(() => host.swapChildrenAt(0, 3)).toThrow(RangeError);
  });
  it("contains is true for the container itself and for anything below it", () => {
    const { host, kids } = box(1);
    const deep = kids[0]!.addChild(new Sprite());
    expect([host.contains(host), host.contains(kids[0]!), host.contains(deep)]).toEqual([true, true, true]);
    expect([kids[0]!.contains(host), host.contains(new Sprite()), host.contains(null)]).toEqual([false, false, false]);
  });
});
