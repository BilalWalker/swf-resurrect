import { afterEach, describe, expect, it, vi } from "vitest";
import { Capabilities } from "../../template/shim/Capabilities";
import { takeNamedLimits } from "../../template/shim/errorSink";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Capabilities", () => {
  it("answers as a browser plug-in of the last Flash version on Windows", () => {
    expect(Capabilities.version).toBe("WIN 32,0,0,0");
    expect(Capabilities.playerType).toBe("PlugIn");
    expect(Capabilities.os).toBe("Windows 10");
    expect(Capabilities.manufacturer).toBe("Adobe Windows");
    expect(Capabilities.isDebugger).toBe(false);
    expect(Capabilities.hasAudio).toBe(true);
    expect(Capabilities.hasMP3).toBe(true);
    // The pattern of a version check: the major version is the first number after the platform.
    expect(Number(Capabilities.version.split(" ")[1]!.split(",")[0])).toBe(32);
  });
  it("reads the language from the browser as Flash's code", () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    expect(Capabilities.language).toBe("en");
    vi.stubGlobal("navigator", { language: "pt-BR" });
    expect(Capabilities.language).toBe("pt");
    vi.stubGlobal("navigator", { language: "zh-TW" });
    expect(Capabilities.language).toBe("zh-TW");
    vi.stubGlobal("navigator", { language: "zh" });
    expect(Capabilities.language).toBe("zh-CN");
    vi.stubGlobal("navigator", {});
    expect(Capabilities.language).toBe("xu");
  });
  it("reads the screen size from the browser, 0 where there is no screen", () => {
    vi.stubGlobal("screen", { width: 1920, height: 1080 });
    expect([Capabilities.screenResolutionX, Capabilities.screenResolutionY]).toEqual([1920, 1080]);
    vi.stubGlobal("screen", undefined);
    expect([Capabilities.screenResolutionX, Capabilities.screenResolutionY]).toEqual([0, 0]);
  });
  it("records one Named_Limit, on the first read of any member", () => {
    takeNamedLimits();
    void Capabilities.version;
    void Capabilities.hasAudio;
    const limits = takeNamedLimits();
    expect(limits.map((l) => l.id)).toEqual(["capabilities-chosen-values"]);
    expect(limits[0]!.detail).toContain("WIN 32,0,0,0");
  });
});
