import { describe, expect, it } from "vitest";
import { EventDispatcher, IEventDispatcher } from "../../template/shim/events";
import { Sprite } from "../../template/shim/Sprite";

describe("IEventDispatcher", () => {
  it("EventDispatcher and a display object are one; another object is not", () => {
    expect(new EventDispatcher() instanceof IEventDispatcher).toBe(true);
    expect(new Sprite() instanceof IEventDispatcher).toBe(true);
    expect(({}) instanceof IEventDispatcher).toBe(false);
    const typed: IEventDispatcher = new Sprite();
    expect(typed.hasEventListener("x")).toBe(false);
  });
});
