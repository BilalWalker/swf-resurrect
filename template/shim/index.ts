// Public Flash API surface. The internal module is deliberately not exported here.
export { Event, EventDispatcher, IEventDispatcher, KeyboardEvent, MouseEvent } from './events';
export { Keyboard } from './Keyboard';
export type { Listener } from './events';
export { DisplayObject } from './DisplayObject';
export { InteractiveObject } from './InteractiveObject';
export { TextField } from './TextField';
export { TextFormat, TextFormatAlign } from './TextFormat';
export { GlowFilter } from './GlowFilter';
export { BevelFilter, BitmapFilter, BitmapFilterQuality, BitmapFilterType, BlurFilter, ColorMatrixFilter, DropShadowFilter } from './Filters';
export { DisplayObjectContainer, Sprite } from './Sprite';
export { SimpleButton } from './SimpleButton';
export { Stage } from './Stage';
export { StageScaleMode } from './StageScaleMode';
export {
  AntiAliasType,
  BlendMode,
  CapsStyle,
  GridFitType,
  JointStyle,
  KeyLocation,
  LineScaleMode,
  StageAlign,
  StageDisplayState,
  StageQuality,
  TextFieldAutoSize,
  TextFieldType,
} from './constants';
export { FrameLabel, MovieClip, Scene } from './MovieClip';
export { Dictionary } from './Dictionary';
// Adds Array.sortOn and the sort option constants to the JavaScript Array.
import './arrayExt';
export { Namespace } from './Namespace';
export { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from './XML';
export { Shape } from './Shape';
export { Rectangle } from './Rectangle';
export { Point } from './Point';
export { Matrix } from './Matrix';
export { ColorTransform } from './ColorTransform';
export { Capabilities } from './Capabilities';
export { ApplicationDomain } from './ApplicationDomain';
export { Vector3D } from './Vector3D';
export { Matrix3D } from './Matrix3D';
export { PerspectiveProjection, Transform } from './Transform';
export { trace, setTraceSink } from './trace';
export { getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, getTimer, isInstanceOf, registerDefinitions } from './utils';
export { ArgumentError, DefinitionError, EOFError, IOError, IllegalOperationError, SecurityError, UninitializedError, VerifyError } from './errors';
export { ByteArray, Endian } from './ByteArray';
export { BitmapData, BitmapDataChannel } from './BitmapData';
export { Bitmap, PixelSnapping } from './Bitmap';
export { defineInterface, declareImplements } from './interfaces';
export type { AS3InterfaceToken } from './interfaces';
export { GradientType, Graphics, GraphicsPathWinding, InterpolationMethod, SpreadMethod } from './Graphics';

export { Timer, TimerEvent } from './Timer';

// Generated API stubs (npm run gen:api-stubs, from src/translate/flashApiTable.ts). They ship in every project.
export { ExternalInterface } from './stubs/ExternalInterface';
export { LocalConnection } from './stubs/LocalConnection';
export { Microphone } from './stubs/Microphone';
export { ContextMenu } from './stubs/ContextMenu';
export { ContextMenuBuiltInItems } from './stubs/ContextMenuBuiltInItems';
export { ContextMenuItem } from './stubs/ContextMenuItem';
export { navigateToURL } from './stubs/navigateToURL';
export { Security } from './stubs/Security';
export { System } from './stubs/System';
export { LoaderContext } from './stubs/LoaderContext';
export { SecurityDomain } from './stubs/SecurityDomain';
export { SharedObject } from './stubs/SharedObject';
export { Sound } from './stubs/Sound';
export { SoundChannel } from './stubs/SoundChannel';
export { SoundMixer } from './stubs/SoundMixer';
export { SoundLoaderContext } from './stubs/SoundLoaderContext';
export { SoundTransform } from './stubs/SoundTransform';

// The loading classes over the project's own side files (Stream 5; runtime/localUrl.ts, netEnv.ts).
export { Loader, LoaderInfo } from './Loader';
export { URLLoader, URLLoaderDataFormat } from './URLLoader';
export { URLRequest, URLRequestMethod } from './URLRequest';
export { URLVariables } from './URLVariables';
export { ErrorEvent, IOErrorEvent, ProgressEvent, SecurityErrorEvent, UncaughtErrorEvent, UncaughtErrorEvents } from './netEvents';
export { ActivityEvent, SampleDataEvent, StatusEvent } from './mediaEvents';
export { ContextMenuEvent } from './ContextMenuEvent';
export { Font, FontStyle, FontType } from './Font';
export { flash_utils_Proxy, isFlashProxy, proxyValues } from './FlashProxy';
export { StyleSheet } from './StyleSheet';
