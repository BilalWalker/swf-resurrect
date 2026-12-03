/**
 * Flash_API_Table (robustness design, "Flash_API_Table and stubs"): one entry per Flash class that
 * the Shim does not implement, with a policy.
 *
 * Core file: no node:*, no clock, no randomness. The generator (scripts/gen-api-stubs.ts, task 14.2)
 * reads this table; nothing else decides which stubs exist.
 *
 * Evidence label for every neutral value and event rule below: chosen by us (from the design table,
 * Requirement 17). None was read in Ruffle or measured against Flash. A neutral value is what a silent
 * page sees, not what Flash returns.
 */

/** A primitive neutral value, an empty array, or an object that Flash returns (a stub of that class). */
export type Neutral = number | string | boolean | null | readonly [] | { readonly stubObject: string };

export type MemberKind = 'method' | 'getter' | 'setter' | 'field' | 'constructor';

/** `[name, type, default?]`; a default is the AS3 source text of the default value. */
export type ParamSig = readonly [name: string, type: string, defaultValue?: string];

export interface MemberSig {
  readonly name: string;
  readonly kind: MemberKind;
  readonly static: boolean;
  readonly params: readonly ParamSig[];
  readonly returns: string;
  readonly neutral: Neutral;
  /** Constructor only: [parameter, field] pairs; the constructor stores each argument into the field. */
  readonly stores?: readonly (readonly [param: string, field: string])[];
}

export type ApiPolicy = 'stub' | 'real' | 'gap';

export interface FlashApiEntry {
  readonly qualified: string;
  readonly policy: ApiPolicy;
  readonly reason: string;
  /** No_Event_Stub: the stub dispatches no completion event, so a game that waits for one stays waiting. */
  readonly canStall?: boolean;
  /** Shim base class of the generated stub (task 14.2): `EventDispatcher` so addEventListener type-checks; nothing is dispatched. */
  readonly extends?: string;
  readonly members?: readonly MemberSig[];
}

export type PolicyResult = ApiPolicy | 'absent';

type Opts = { static?: boolean; params?: readonly ParamSig[] };
const method = (name: string, returns: string, neutral: Neutral, o: Opts = {}): MemberSig => ({
  name, kind: 'method', static: o.static ?? false, params: o.params ?? [], returns, neutral,
});
const getter = (name: string, returns: string, neutral: Neutral, o: Opts = {}): MemberSig => ({
  name, kind: 'getter', static: o.static ?? false, params: [], returns, neutral,
});
const setter = (name: string, type: string, o: Opts = {}): MemberSig => ({
  name, kind: 'setter', static: o.static ?? false, params: [['value', type]], returns: 'void', neutral: null,
});
const field = (name: string, type: string, neutral: Neutral, o: Opts = {}): MemberSig => ({
  name, kind: 'field', static: o.static ?? false, params: [], returns: type, neutral,
});
const ctor = (params: readonly ParamSig[] = [], stores?: readonly (readonly [string, string])[]): MemberSig => ({
  name: 'constructor', kind: 'constructor', static: false, params, returns: 'void', neutral: null,
  ...(stores !== undefined ? { stores } : {}),
});
const stubObject = (cls: string): Neutral => ({ stubObject: cls });
/** A getter and its setter, for a property that Flash lets a game assign. */
const prop = (name: string, type: string, neutral: Neutral, o: Opts = {}): MemberSig[] => [
  getter(name, type, neutral, o), setter(name, type, o),
];

const NO_EFFECT = 'the effect leaves the page and no return value feeds a computation';

export const FLASH_API_TABLE: readonly FlashApiEntry[] = [
  // ---- stub ----
  {
    qualified: 'flash.media.Sound', policy: 'stub', canStall: true, extends: 'EventDispatcher',
    reason: `silent: sound output leaves the page; play() returns a SoundChannel stub; soundComplete is never dispatched`,
    members: [
      ctor([['stream', 'URLRequest', 'null'], ['context', 'SoundLoaderContext', 'null']]),
      method('play', 'SoundChannel', stubObject('SoundChannel'), {
        params: [['startTime', 'Number', '0'], ['loops', 'int', '0'], ['sndTransform', 'SoundTransform', 'null']],
      }),
      method('load', 'void', null, { params: [['stream', 'URLRequest'], ['context', 'SoundLoaderContext', 'null']] }),
      method('close', 'void', null),
      getter('length', 'Number', 0),
      getter('bytesLoaded', 'uint', 0),
      getter('bytesTotal', 'int', 0),
      getter('isBuffering', 'Boolean', false),
      getter('url', 'String', null),
    ],
  },
  {
    qualified: 'flash.media.SoundChannel', policy: 'stub', canStall: true, extends: 'EventDispatcher',
    reason: `silent: holds a SoundTransform stub; position is 0; soundComplete is never dispatched`,
    members: [
      method('stop', 'void', null),
      getter('position', 'Number', 0),
      getter('leftPeak', 'Number', 0),
      getter('rightPeak', 'Number', 0),
      ...prop('soundTransform', 'SoundTransform', stubObject('SoundTransform')),
    ],
  },
  {
    qualified: 'flash.media.SoundTransform', policy: 'stub',
    reason: NO_EFFECT,
    members: [
      // AS3 documentation default (new SoundTransform(): volume 1, pan 0), not measured and not read in Ruffle.
      ctor([['vol', 'Number', '1'], ['panning', 'Number', '0']], [['vol', 'volume'], ['panning', 'pan']]),
      field('volume', 'Number', 1),
      field('pan', 'Number', 0),
      field('leftToLeft', 'Number', 0),
      field('leftToRight', 'Number', 0),
      field('rightToLeft', 'Number', 0),
      field('rightToRight', 'Number', 0),
    ],
  },
  {
    qualified: 'flash.media.SoundLoaderContext', policy: 'stub',
    reason: NO_EFFECT,
    members: [
      // AS3 documentation defaults (bufferTime 1000 ms, checkPolicyFile false), not measured.
      ctor([['bufferTime', 'Number', '1000'], ['checkPolicyFile', 'Boolean', 'false']]),
      field('bufferTime', 'Number', 1000),
      field('checkPolicyFile', 'Boolean', false),
    ],
  },
  {
    qualified: 'flash.media.Microphone', policy: 'stub', canStall: true, extends: 'EventDispatcher',
    reason: `no microphone in the page: getMicrophone() returns a Microphone stub that is muted, as when the user denies access; activity, status and sampleData are never dispatched`,
    members: [
      method('getMicrophone', 'Microphone', stubObject('Microphone'), { static: true, params: [['index', 'int', '-1']] }),
      method('getEnhancedMicrophone', 'Microphone', stubObject('Microphone'), { static: true, params: [['index', 'int', '-1']] }),
      getter('names', 'Array', [], { static: true }),
      getter('isSupported', 'Boolean', false, { static: true }),
      // A muted microphone reports activityLevel -1 (AS3 documentation, not measured).
      getter('activityLevel', 'Number', -1),
      getter('muted', 'Boolean', true),
      getter('name', 'String', ''),
      getter('index', 'int', 0),
      // AS3 documentation defaults (silenceLevel 10, silenceTimeout 2000 ms, echo suppression off), not measured.
      getter('silenceLevel', 'Number', 10),
      getter('silenceTimeout', 'int', 2000),
      getter('useEchoSuppression', 'Boolean', false),
      method('setSilenceLevel', 'void', null, { params: [['silenceLevel', 'Number'], ['timeout', 'int', '-1']] }),
      method('setUseEchoSuppression', 'void', null, { params: [['useEchoSuppression', 'Boolean']] }),
      method('setLoopBack', 'void', null, { params: [['state', 'Boolean', 'true']] }),
      // AS3 documentation defaults (gain 50, rate 8 kHz, codec Nellymoser), not measured. Stored and read back.
      field('gain', 'Number', 50),
      field('rate', 'int', 8),
      field('codec', 'String', 'NellyMoser'),
      field('encodeQuality', 'int', 6),
      field('framesPerPacket', 'int', 2),
      field('noiseSuppressionLevel', 'int', -30),
      field('enableVAD', 'Boolean', false),
      ...prop('soundTransform', 'SoundTransform', stubObject('SoundTransform')),
    ],
  },
  {
    qualified: 'flash.media.SoundMixer', policy: 'stub',
    reason: NO_EFFECT,
    members: [
      method('stopAll', 'void', null, { static: true }),
      ...prop('soundTransform', 'SoundTransform', stubObject('SoundTransform'), { static: true }),
      field('bufferTime', 'int', 0, { static: true }),
    ],
  },
  {
    qualified: 'flash.ui.ContextMenu', policy: 'stub', extends: 'EventDispatcher',
    reason: 'the right-click menu is the browser\'s: nothing is added to it or hidden in it, and menuSelect is never dispatched',
    members: [
      ctor(),
      method('hideBuiltInItems', 'void', null),
      field('customItems', 'Array', []),
      ...prop('builtInItems', 'ContextMenuBuiltInItems', stubObject('ContextMenuBuiltInItems')),
    ],
  },
  {
    qualified: 'flash.ui.ContextMenuBuiltInItems', policy: 'stub',
    reason: NO_EFFECT,
    members: [
      ctor(),
      field('forwardAndBack', 'Boolean', true),
      field('loop', 'Boolean', true),
      field('play', 'Boolean', true),
      field('print', 'Boolean', true),
      field('quality', 'Boolean', true),
      field('rewind', 'Boolean', true),
      field('save', 'Boolean', true),
      field('zoom', 'Boolean', true),
    ],
  },
  {
    qualified: 'flash.ui.ContextMenuItem', policy: 'stub', extends: 'EventDispatcher',
    reason: 'an item of the right-click menu, which is the browser\'s: it is never shown and menuItemSelect is never dispatched',
    members: [
      ctor(
        [['caption', 'String'], ['separatorBefore', 'Boolean', 'false'], ['enabled', 'Boolean', 'true'], ['visible', 'Boolean', 'true']],
        [['caption', 'caption'], ['separatorBefore', 'separatorBefore'], ['enabled', 'enabled'], ['visible', 'visible']],
      ),
      field('caption', 'String', ''),
      field('separatorBefore', 'Boolean', false),
      field('enabled', 'Boolean', true),
      field('visible', 'Boolean', true),
    ],
  },
  {
    qualified: 'flash.net.navigateToURL', policy: 'stub',
    reason: 'no navigation: the call does nothing',
    members: [
      method('navigateToURL', 'void', null, { params: [['request', 'URLRequest'], ['window', 'String', 'null']] }),
    ],
  },
  {
    qualified: 'flash.net.LocalConnection', policy: 'stub', canStall: true, extends: 'EventDispatcher',
    reason: 'no connection: messages never arrive',
    members: [
      ctor(),
      method('connect', 'void', null, { params: [['connectionName', 'String']] }),
      method('send', 'void', null, { params: [['connectionName', 'String'], ['methodName', 'String'], ['...args', '*']] }),
      method('close', 'void', null),
      method('allowDomain', 'void', null, { params: [['...domains', '*']] }),
      method('allowInsecureDomain', 'void', null, { params: [['...domains', '*']] }),
      getter('domain', 'String', ''),
      field('client', 'Object', null),
    ],
  },
  {
    qualified: 'flash.system.Security', policy: 'stub',
    reason: 'no security sandbox in the page: allowDomain and the policy-file calls do nothing',
    members: [
      method('allowDomain', 'void', null, { static: true, params: [['...domains', '*']] }),
      method('allowInsecureDomain', 'void', null, { static: true, params: [['...domains', '*']] }),
      method('loadPolicyFile', 'void', null, { static: true, params: [['url', 'String']] }),
    ],
  },
  {
    qualified: 'flash.system.System', policy: 'stub',
    reason: 'no player process to ask or control: the memory values are 0, vmVersion is empty, and gc, pause, resume, exit, setClipboard and disposeXML do nothing',
    members: [
      getter('totalMemory', 'uint', 0, { static: true }),
      getter('totalMemoryNumber', 'Number', 0, { static: true }),
      getter('freeMemory', 'Number', 0, { static: true }),
      getter('privateMemory', 'Number', 0, { static: true }),
      getter('vmVersion', 'String', '', { static: true }),
      field('useCodePage', 'Boolean', false, { static: true }),
      method('gc', 'void', null, { static: true }),
      method('pause', 'void', null, { static: true }),
      method('resume', 'void', null, { static: true }),
      method('exit', 'void', null, { static: true, params: [['code', 'uint']] }),
      method('setClipboard', 'void', null, { static: true, params: [['string', 'String']] }),
      method('disposeXML', 'void', null, { static: true, params: [['node', '*']] }),
    ],
  },
  {
    qualified: 'flash.system.LoaderContext', policy: 'stub',
    reason: 'a Loader loads the project\'s own side files and does not read its context: the values are kept and change nothing',
    members: [
      // AS3 documentation defaults (checkPolicyFile false, both domains null), not measured.
      ctor([['checkPolicyFile', 'Boolean', 'false'], ['applicationDomain', '*', 'null'], ['securityDomain', '*', 'null']]),
      field('checkPolicyFile', 'Boolean', false),
      field('applicationDomain', '*', null),
      field('securityDomain', '*', null),
      field('allowCodeImport', 'Boolean', true),
      field('allowLoadBytesCodeExecution', 'Boolean', true),
      field('parameters', 'Object', null),
    ],
  },
  {
    qualified: 'flash.system.SecurityDomain', policy: 'stub',
    reason: 'no security sandbox in the page: currentDomain is an object that stands for the one domain',
    members: [
      getter('currentDomain', 'SecurityDomain', stubObject('SecurityDomain'), { static: true }),
    ],
  },
  {
    qualified: 'flash.external.ExternalInterface', policy: 'stub',
    reason: 'no host page calls: available is false and call returns null',
    members: [
      getter('available', 'Boolean', false, { static: true }),
      method('call', '*', null, { static: true, params: [['functionName', 'String'], ['...args', '*']] }),
      method('addCallback', 'void', null, { static: true, params: [['functionName', 'String'], ['closure', 'Function']] }),
    ],
  },
  {
    qualified: 'flash.net.SharedObject', policy: 'stub', extends: 'EventDispatcher',
    reason: 'no browser storage: getLocal returns an object whose data lives in memory for the life of the page',
    members: [
      method('getLocal', 'SharedObject', stubObject('SharedObject'), {
        static: true, params: [['name', 'String'], ['localPath', 'String', 'null'], ['secure', 'Boolean', 'false']],
      }),
      // 'Object' is the built-in: a fresh empty object kept for the life of the page (task 14.2 decides how).
      getter('data', 'Object', stubObject('Object')),
      method('flush', 'String', '', { params: [['minDiskSpace', 'int', '0']] }),
      method('clear', 'void', null),
      method('close', 'void', null),
    ],
  },
  // ---- real ----
  {
    qualified: 'flash.geom.Point', policy: 'real',
    reason: 'small pure class with exact semantics; implemented as in Flash, not stubbed',
  },
  // Real for the same reason they could not be stubs: their results feed computation, so they compute them.
  {
    qualified: 'flash.geom.Matrix', policy: 'real',
    reason: 'pure value class; the formulas of the AS1/2 class, which is checked against Ruffle\'s matrix test',
  },
  {
    qualified: 'flash.geom.ColorTransform', policy: 'real',
    reason: 'pure value class; the formulas of the AS1/2 class, which is checked against Ruffle\'s color_transform test',
  },
  {
    qualified: 'flash.system.Capabilities', policy: 'real',
    reason: 'answers with chosen player values and the browser\'s language and screen size; not neutral, and the first read is reported (capabilities-chosen-values)',
  },
  {
    qualified: 'flash.geom.Vector3D', policy: 'real',
    reason: 'pure value class; computes its results',
  },
  {
    qualified: 'flash.geom.Matrix3D', policy: 'real',
    reason: 'pure value class for computation; nothing is drawn in 3D (perspective-not-drawn when one is given to a display object)',
  },
  {
    qualified: 'flash.geom.PerspectiveProjection', policy: 'real',
    reason: 'keeps fieldOfView, focalLength and projectionCenter; nothing is drawn in 3D (perspective-not-drawn)',
  },
  {
    qualified: 'flash.geom.Transform', policy: 'real',
    reason: 'the transform of a display object, its 3D part only: perspectiveProjection and matrix3D are kept and not drawn',
  },
  {
    qualified: 'flash.utils.ByteArray', policy: 'real',
    reason: 'real bytes, position and byte order; uncompress reads zlib and DEFLATE, compress stores without compressing (bytearray-compress-stored); lzma and AMF objects are not there and throw by name (bytearray-no-compression, bytearray-no-amf)',
  },
  {
    qualified: 'flash.text.Font', policy: 'real',
    reason: 'the base class of exported font classes, with registerFont and enumerateFonts over the registered classes; the embedded font behind a class is not read (font-name-from-class, font-enumerate-registered-only)',
  },
  {
    qualified: 'flash.text.StyleSheet', policy: 'real',
    reason: 'keeps named styles, reads simple CSS text and makes a TextFormat from a style; a TextField stores the sheet and does not draw with it (textfield-styleSheet-not-applied)',
  },
  {
    qualified: 'flash.utils.Endian', policy: 'real',
    reason: 'the two byte-order names that ByteArray.endian takes',
  },
  {
    qualified: 'flash.errors.IOError', policy: 'real',
    reason: 'thrown by ByteArray.uncompress for data that is not a zlib or DEFLATE stream; the base class of EOFError',
  },
  {
    qualified: 'flash.errors.EOFError', policy: 'real',
    reason: 'thrown by a ByteArray read past the end',
  },
  {
    qualified: 'flash.system.ApplicationDomain', policy: 'real',
    reason: 'finds a class by name in the registry that getDefinitionByName reads; one domain for the whole project',
  },
  // The loading classes (Stream 5): real, over the project's own side files only (template/runtime/localUrl.ts).
  {
    qualified: 'flash.net.URLRequest', policy: 'real',
    reason: 'carries url and method to the loaders; data, contentType and headers are kept and sent nowhere',
  },
  {
    qualified: 'flash.net.URLLoader', policy: 'real',
    reason: 'loads text, variables or bytes from the project\'s side files; complete, ioError, securityError and progress are dispatched; another host is refused',
  },
  {
    qualified: 'flash.net.URLVariables', policy: 'real',
    reason: 'decodes and encodes name=value pairs',
  },
  {
    qualified: 'flash.display.Loader', policy: 'real',
    reason: 'loads PNG, JPEG and GIF images from the project\'s side files; a child SWF is reported, not converted; another host is refused',
  },
  {
    qualified: 'flash.display.BitmapData', policy: 'real',
    reason: 'real pixels (RGBA, not premultiplied): get/set, fillRect, copyPixels, copyChannel, draw of bitmaps in code and of display objects through the renderer, colorTransform, scroll, floodFill, get/setPixels; noise, perlinNoise, threshold, applyFilter and the like are Named_Limits',
  },
  {
    qualified: 'flash.display.Bitmap', policy: 'real',
    reason: 'shows a BitmapData as a texture, updated when the pixels change',
  },
  {
    qualified: 'flash.display.BitmapDataChannel', policy: 'real',
    reason: 'the channel constants',
  },
  {
    qualified: 'flash.display.PixelSnapping', policy: 'real',
    reason: 'the pixel snapping constants (stored, not applied)',
  },
  {
    qualified: 'flash.display.LoaderInfo', policy: 'real',
    reason: 'the contentLoaderInfo of a Loader: its events and what was loaded',
  },
  // E4X is supported in its first-version scope (translate D11, user decision 2026-12-03).
  { qualified: 'XML', policy: 'real', reason: 'E4X XML: parsed, queried and changed as in Flash (translate D11)' },
  { qualified: 'XMLList', policy: 'real', reason: 'E4X XMLList: parsed, queried and changed as in Flash (translate D11)' },
  // ---- gap ----
  ...gaps([
    ['flash.utils.getDefinitionByName', 'reflection result feeds computation'],
    ['flash.net.NetConnection', 'networking and video are out of scope'],
    ['flash.net.NetStream', 'networking and video are out of scope'],
    ['flash.media.Video', 'video is out of scope'],
    ['flash.net.Socket', 'networking is out of scope'],
    ['flash.net.XMLSocket', 'networking is out of scope'],
    ['flash.net.FileReference', 'file access is a host call whose result feeds computation'],
    ['flash.media.Camera', 'a device value feeds computation'],
    ['flash.display3D.Context3D', 'Stage3D is out of scope'],
  ]),
];

function gaps(rows: readonly (readonly [string, string])[]): FlashApiEntry[] {
  return rows.map(([qualified, reason]) => ({ qualified, policy: 'gap', reason }));
}

const BY_QUALIFIED: ReadonlyMap<string, FlashApiEntry> = new Map(FLASH_API_TABLE.map((e) => [e.qualified, e]));

export function entryOf(qualified: string): FlashApiEntry | undefined {
  return BY_QUALIFIED.get(qualified);
}

/**
 * Total. An unknown class is `absent`. A class with policy `stub` answers for a member only when the entry
 * lists it (`stub`), otherwise `absent` (a visible gap, Requirement 17.5). `real` and `gap` classes answer
 * their own policy for any member.
 */
export function policyOf(qualified: string, member?: string): PolicyResult {
  const entry = BY_QUALIFIED.get(qualified);
  if (entry === undefined) return 'absent';
  if (member === undefined || entry.policy !== 'stub') return entry.policy;
  return entry.members?.some((m) => m.name === member) === true ? 'stub' : 'absent';
}

/** Qualified names of the `stub` entries: the set the generator writes and the stub-dependency scan reads. */
export function stubClasses(): readonly string[] {
  return FLASH_API_TABLE.filter((e) => e.policy === 'stub').map((e) => e.qualified);
}
