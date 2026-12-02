import { describe, expect, it } from "vitest";
import { ApplicationDomain } from "../../template/shim/ApplicationDomain";
import { movieLoaderInfo } from "../../template/shim/movieInfo";
import { getDefinitionByName, registerDefinitions } from "../../template/shim/utils";

class Hero {}
class Enemy {}
registerDefinitions({ "game.Hero": Hero, Enemy });

describe("ApplicationDomain", () => {
  it("currentDomain is one object, with no parent", () => {
    expect(ApplicationDomain.currentDomain).toBe(ApplicationDomain.currentDomain);
    expect(ApplicationDomain.currentDomain.parentDomain).toBeNull();
  });
  it("getDefinition finds what getDefinitionByName finds, under either spelling of the package", () => {
    const d = ApplicationDomain.currentDomain;
    expect(d.getDefinition("game.Hero")).toBe(Hero);
    expect(d.getDefinition("game::Hero")).toBe(Hero);
    expect(d.getDefinition("Enemy")).toBe(getDefinitionByName("Enemy"));
    expect(new (d.getDefinition("game.Hero"))()).toBeInstanceOf(Hero);
  });
  it("getDefinition throws for an unknown name; hasDefinition says so first", () => {
    const d = ApplicationDomain.currentDomain;
    expect([d.hasDefinition("game.Hero"), d.hasDefinition("game::Hero"), d.hasDefinition("game.Nobody")]).toEqual([true, true, false]);
    expect(() => d.getDefinition("game.Nobody")).toThrow(/#1065/);
  });
  it("a new domain keeps the parent it was given and reads the same classes", () => {
    const child = new ApplicationDomain(ApplicationDomain.currentDomain);
    expect(child.parentDomain).toBe(ApplicationDomain.currentDomain);
    expect(child.getDefinition("Enemy")).toBe(Enemy);
    expect(new ApplicationDomain().parentDomain).toBeNull();
  });
  it("lists the registered names, sorted", () => {
    const names = ApplicationDomain.currentDomain.getQualifiedDefinitionNames();
    expect(names).toContain("game.Hero");
    expect(names).toEqual([...names].sort());
  });
  it("the movie's loaderInfo gives the current domain", () => {
    expect(movieLoaderInfo.applicationDomain).toBe(ApplicationDomain.currentDomain);
  });
});
