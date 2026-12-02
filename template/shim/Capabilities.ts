import { namedLimit } from './errorSink';

/**
 * flash.system.Capabilities: what the player says about itself and the device.
 *
 * Evidence: every value is chosen by us. The page is not a Flash Player, so the player values describe a browser
 * plug-in of the last Flash version on Windows, the commonest answer a game was written for. `language` and the
 * screen size are read from the browser. None was measured against Flash or Ruffle. The first read of any member
 * records the Named_Limit `capabilities-chosen-values`, so the made-up values are reported and not silent.
 *
 * `hasAudio` is true although a converted project is silent: a game that reads it then plays its sounds through the
 * silent Sound class, which reports its own limit.
 */
const VERSION = 'WIN 32,0,0,0';
const OS = 'Windows 10';

interface BrowserGlobals {
  navigator?: { language?: string };
  screen?: { width?: number; height?: number };
}
const browser = (): BrowserGlobals => globalThis as BrowserGlobals;

function told<T>(value: T): T {
  namedLimit(
    'capabilities-chosen-values',
    `flash.system.Capabilities: the player values are chosen (version ${VERSION}, playerType PlugIn, os ${OS}); language and screen size come from the browser`,
  );
  return value;
}

/** Flash's language code: two letters, except Chinese, which keeps its region ("zh-CN", "zh-TW"); "xu" when unknown. */
function flashLanguage(tag: string | undefined): string {
  if (tag === undefined || tag === '') return 'xu';
  const [lang, region] = tag.split('-');
  const code = (lang ?? '').toLowerCase();
  if (code === '') return 'xu';
  if (code === 'zh') return region !== undefined && /^(tw|hk|mo|hant)$/i.test(region) ? 'zh-TW' : 'zh-CN';
  return code;
}

export class Capabilities {
  static get version(): string {
    return told(VERSION);
  }
  static get playerType(): string {
    return told('PlugIn');
  }
  static get os(): string {
    return told(OS);
  }
  static get manufacturer(): string {
    return told('Adobe Windows');
  }
  static get cpuArchitecture(): string {
    return told('x86');
  }
  static get language(): string {
    return told(flashLanguage(browser().navigator?.language));
  }
  /** The screen's width in pixels; 0 where there is no screen (a test without a browser). */
  static get screenResolutionX(): number {
    return told(browser().screen?.width ?? 0);
  }
  static get screenResolutionY(): number {
    return told(browser().screen?.height ?? 0);
  }
  static get screenDPI(): number {
    return told(72);
  }
  static get screenColor(): string {
    return told('color');
  }
  static get pixelAspectRatio(): number {
    return told(1);
  }
  static get touchscreenType(): string {
    return told('none');
  }
  static get isDebugger(): boolean {
    return told(false);
  }
  static get isEmbeddedInAcrobat(): boolean {
    return told(false);
  }
  static get avHardwareDisable(): boolean {
    return told(true);
  }
  static get localFileReadDisable(): boolean {
    return told(true);
  }
  static get hasAccessibility(): boolean {
    return told(false);
  }
  static get hasAudio(): boolean {
    return told(true);
  }
  static get hasAudioEncoder(): boolean {
    return told(false);
  }
  static get hasEmbeddedVideo(): boolean {
    return told(false);
  }
  static get hasIME(): boolean {
    return told(false);
  }
  static get hasMP3(): boolean {
    return told(true);
  }
  static get hasPrinting(): boolean {
    return told(false);
  }
  static get hasScreenBroadcast(): boolean {
    return told(false);
  }
  static get hasScreenPlayback(): boolean {
    return told(false);
  }
  static get hasStreamingAudio(): boolean {
    return told(false);
  }
  static get hasStreamingVideo(): boolean {
    return told(false);
  }
  static get hasTLS(): boolean {
    return told(true);
  }
  static get hasVideoEncoder(): boolean {
    return told(false);
  }
  static get supports32BitProcesses(): boolean {
    return told(true);
  }
  static get supports64BitProcesses(): boolean {
    return told(true);
  }
}
