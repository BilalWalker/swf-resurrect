import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';
import { EOFError, IOError, IllegalOperationError } from './errors';
import { ZlibDataError, deflateRawStored, deflateZlibStored, inflateRaw, inflateZlib } from './zlib';

/** flash.utils.Endian. */
export class Endian {
  static readonly BIG_ENDIAN = 'bigEndian';
  static readonly LITTLE_ENDIAN = 'littleEndian';
}

const INDEX = /^(?:0|[1-9]\d*)$/;
const utf8 = new TextEncoder();
const NOT_HERE = 'is not in the Shim';

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

/** Bytes that a one-byte character set writes: the low byte of each UTF-16 unit, '?' above 255. */
function oneByte(text: string, limit: number): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[i] = c <= limit ? c : 0x3f;
  }
  return out;
}

/** The bytes of the binary data a class (or a class it extends) is linked to, or null. */
export type EmbeddedBytesLookup = (cls: Function) => Uint8Array | null;
let embeddedLookup: EmbeddedBytesLookup | null = null;

/** Installs the lookup of embedded binary data (main.ts, from the converted files). Shim-internal. */
export function setEmbeddedBytesLookup(lookup: EmbeddedBytesLookup | null): void {
  embeddedLookup = lookup;
}

/**
 * flash.utils.ByteArray: a list of bytes that grows, with a read and write position and a byte order.
 *
 * Kept in a Uint8Array that doubles when it is full. `ba[i]` reads and writes one byte: the constructor returns a
 * Proxy that sends whole-number property names to the bytes (a write at or past `length` grows the array, as in
 * Flash; a read there gives undefined).
 *
 * Evidence: from the AS3 language reference as remembered, and the wire formats (IEEE 754, UTF-8, the two-byte
 * length of writeUTF). Not measured against Flash or Ruffle.
 *
 * uncompress and inflate read any zlib or DEFLATE data (zlib.ts). compress and deflate write valid data that is not
 * smaller: the bytes go into stored blocks (`bytearray-compress-stored`).
 *
 * Not here, and said by name when called (each throws IllegalOperationError, so nothing wrong is computed):
 * the "lzma" algorithm (`bytearray-no-compression`); writeObject, readObject (`bytearray-no-amf`).
 * A character set that the browser cannot decode, or that this class cannot encode, is handled as UTF-8 and named
 * (`bytearray-charset:<name>`).
 */
export class ByteArray {
  static defaultObjectEncoding = 3;
  [index: number]: number;
  objectEncoding = 3;
  endian: string = Endian.BIG_ENDIAN;
  private _buf = new Uint8Array(64);
  private _len = 0;
  private _pos = 0;

  constructor() {
    // A subclass linked to embedded binary data (a Flex ByteArrayAsset) holds those bytes from the start, as in Flash.
    const embedded = new.target !== ByteArray && embeddedLookup !== null ? embeddedLookup(new.target) : null;
    if (embedded !== null) {
      this._buf = embedded.slice();
      this._len = embedded.length;
      this._pos = 0;
    }
    return new Proxy(this, {
      get(target, key, receiver): unknown {
        if (typeof key === 'string' && INDEX.test(key)) {
          const i = Number(key);
          return i < target._len ? target._buf[i] : undefined;
        }
        return Reflect.get(target, key, receiver);
      },
      set(target, key, value, receiver): boolean {
        if (typeof key === 'string' && INDEX.test(key)) {
          const i = Number(key);
          target._room(i + 1);
          target._buf[i] = Number(value) & 0xff;
          return true;
        }
        return Reflect.set(target, key, value, receiver);
      },
      has(target, key): boolean {
        if (typeof key === 'string' && INDEX.test(key)) return Number(key) < target._len;
        return Reflect.has(target, key);
      },
    });
  }

  get length(): number {
    return this._len;
  }
  /** Grows with zero bytes or cuts the end off; a position past the new end moves to it. */
  set length(n: number) {
    const size = Math.max(0, Math.floor(n));
    if (size > this._len) this._room(size);
    else {
      this._buf.fill(0, size, this._len);
      this._len = size;
    }
    if (this._pos > size) this._pos = size;
  }
  get position(): number {
    return this._pos;
  }
  /** May be past the end: a write there fills the space between with zero bytes; a read there throws EOFError. */
  set position(n: number) {
    this._pos = Math.max(0, Math.floor(n));
  }
  get bytesAvailable(): number {
    return Math.max(0, this._len - this._pos);
  }

  /** Makes `length` at least `size`, the new bytes zero. */
  private _room(size: number): void {
    if (size <= this._len) return;
    if (size > this._buf.length) {
      const next = new Uint8Array(Math.max(size, this._buf.length * 2));
      next.set(this._buf.subarray(0, this._len));
      this._buf = next;
    }
    this._len = size;
  }
  private _little(): boolean {
    return this.endian === Endian.LITTLE_ENDIAN;
  }
  /** A view of `n` bytes at the position for writing; the position moves past them. */
  private _put(n: number): DataView {
    this._room(this._pos + n);
    const view = new DataView(this._buf.buffer, this._buf.byteOffset + this._pos, n);
    this._pos += n;
    return view;
  }
  /** A view of `n` bytes at the position for reading; the position moves past them. EOFError when fewer are left. */
  private _take(n: number): DataView {
    if (this._pos + n > this._len) throw new EOFError('Error #2030: End of file was encountered.', 2030);
    const view = new DataView(this._buf.buffer, this._buf.byteOffset + this._pos, n);
    this._pos += n;
    return view;
  }
  private _putBytes(bytes: Uint8Array): void {
    this._room(this._pos + bytes.length);
    this._buf.set(bytes, this._pos);
    this._pos += bytes.length;
  }
  private _takeBytes(n: number): Uint8Array {
    const view = this._take(n);
    return new Uint8Array(view.buffer, view.byteOffset, n);
  }

  /** The bytes from 0 to length, as a copy. Not part of the AS3 surface: for the runtime and tests. */
  _bytes(): Uint8Array {
    return this._buf.slice(0, this._len);
  }
  /** Replaces the content with a copy of `bytes`; the position goes to 0. Not part of the AS3 surface. */
  _setBytes(bytes: Uint8Array): void {
    this._buf = bytes.slice();
    this._len = bytes.length;
    this._pos = 0;
  }

  writeByte(value: number): void {
    this._put(1).setUint8(0, value & 0xff);
  }
  writeBoolean(value: boolean): void {
    this._put(1).setUint8(0, value ? 1 : 0);
  }
  /** The low 16 bits. */
  writeShort(value: number): void {
    this._put(2).setUint16(0, value & 0xffff, this._little());
  }
  /** The low 32 bits. */
  writeInt(value: number): void {
    this._put(4).setInt32(0, value | 0, this._little());
  }
  writeUnsignedInt(value: number): void {
    this._put(4).setUint32(0, value >>> 0, this._little());
  }
  writeFloat(value: number): void {
    this._put(4).setFloat32(0, value, this._little());
  }
  writeDouble(value: number): void {
    this._put(8).setFloat64(0, value, this._little());
  }
  /** A two-byte length (in the byte order), then the UTF-8 bytes. RangeError past 65535 bytes. */
  writeUTF(value: string): void {
    const bytes = utf8.encode(String(value));
    if (bytes.length > 65535) throw new RangeError('Error #2006: The supplied index is out of bounds.');
    this.writeShort(bytes.length);
    this._putBytes(bytes);
  }
  /** The UTF-8 bytes, with no length before them. */
  writeUTFBytes(value: string): void {
    this._putBytes(utf8.encode(String(value)));
  }
  /** The text in `charSet`: UTF-8, US-ASCII and ISO-8859-1 are written as such; another set as UTF-8, and named. */
  writeMultiByte(value: string, charSet: string): void {
    const set = String(charSet).toLowerCase();
    const text = String(value);
    if (set === 'utf-8' || set === 'utf8') this._putBytes(utf8.encode(text));
    else if (set === 'us-ascii' || set === 'ascii') this._putBytes(oneByte(text, 0x7f));
    else if (set === 'iso-8859-1' || set === 'latin1') this._putBytes(oneByte(text, 0xff));
    else {
      namedLimit(`bytearray-charset:${set}`, `ByteArray.writeMultiByte: the character set "${charSet}" is written as UTF-8`);
      this._putBytes(utf8.encode(text));
    }
  }
  /**
   * Writes `length` bytes of `bytes` from `offset`; length 0 means all from the offset. The position of `bytes` is
   * not used or moved.
   */
  writeBytes(bytes: ByteArray, offset = 0, length = 0): void {
    const from = Math.min(Math.max(0, offset), bytes._len);
    const count = length === 0 ? bytes._len - from : Math.min(length, bytes._len - from);
    // A copy first: `bytes` may be this array.
    this._putBytes(bytes._buf.slice(from, from + count));
  }

  /** -128 to 127. */
  readByte(): number {
    return this._take(1).getInt8(0);
  }
  readUnsignedByte(): number {
    return this._take(1).getUint8(0);
  }
  /** True for any byte that is not 0. */
  readBoolean(): boolean {
    return this._take(1).getUint8(0) !== 0;
  }
  readShort(): number {
    return this._take(2).getInt16(0, this._little());
  }
  readUnsignedShort(): number {
    return this._take(2).getUint16(0, this._little());
  }
  readInt(): number {
    return this._take(4).getInt32(0, this._little());
  }
  readUnsignedInt(): number {
    return this._take(4).getUint32(0, this._little());
  }
  readFloat(): number {
    return this._take(4).getFloat32(0, this._little());
  }
  readDouble(): number {
    return this._take(8).getFloat64(0, this._little());
  }
  /** What writeUTF wrote: a two-byte length, then that many UTF-8 bytes. */
  readUTF(): string {
    return this.readUTFBytes(this.readUnsignedShort());
  }
  /** `length` bytes as UTF-8; the text ends at the first zero byte, and all the bytes are still read. */
  readUTFBytes(length: number): string {
    const bytes = this._takeBytes(length);
    const end = bytes.indexOf(0);
    return decodeUtf8(end < 0 ? bytes : bytes.subarray(0, end));
  }
  /** `length` bytes in `charSet`, decoded by the browser; a set it does not know is read as UTF-8, and named. */
  readMultiByte(length: number, charSet: string): string {
    const bytes = this._takeBytes(length);
    try {
      return new TextDecoder(String(charSet)).decode(bytes);
    } catch {
      namedLimit(`bytearray-charset:${String(charSet).toLowerCase()}`, `ByteArray.readMultiByte: the character set "${charSet}" is read as UTF-8`);
      return decodeUtf8(bytes);
    }
  }
  /**
   * Reads `length` bytes into `bytes` at `offset`; length 0 means all that are left. `bytes` grows when needed and
   * its position does not move.
   */
  readBytes(bytes: ByteArray, offset = 0, length = 0): void {
    const count = length === 0 ? this.bytesAvailable : length;
    const chunk = this._takeBytes(count).slice();
    const at = Math.max(0, offset);
    bytes._room(at + count);
    bytes._buf.set(chunk, at);
  }

  /** Empties the array; the position goes to 0. */
  clear(): void {
    this._buf = new Uint8Array(64);
    this._len = 0;
    this._pos = 0;
  }
  /** All the bytes as UTF-8, whatever the position. */
  toString(): string {
    return decodeUtf8(this._buf.subarray(0, this._len));
  }

  private _noCompression(name: string, algorithm: string): never {
    namedLimit('bytearray-no-compression', `ByteArray.${name}("${algorithm}"): this algorithm ${NOT_HERE}; the call throws`);
    throw new IllegalOperationError(`ByteArray.${name}("${algorithm}") ${NOT_HERE}`);
  }
  private _noAmf(name: string): never {
    namedLimit('bytearray-no-amf', `ByteArray.${name}: AMF object encoding ${NOT_HERE}; the call throws`);
    throw new IllegalOperationError(`ByteArray.${name} ${NOT_HERE}`);
  }
  /**
   * Replaces the content with a zlib ("zlib", the default) or raw DEFLATE ("deflate") stream of it; the position
   * goes to the end, as in Flash. The stream is valid and not smaller: stored blocks (Named_Limit
   * `bytearray-compress-stored`). "lzma" throws.
   */
  compress(algorithm = 'zlib'): void {
    if (algorithm !== 'zlib' && algorithm !== 'deflate') this._noCompression('compress', algorithm);
    namedLimit('bytearray-compress-stored', 'ByteArray.compress and deflate write valid data that is not smaller: the bytes are stored, not compressed');
    const src = this._buf.subarray(0, this._len);
    const packed = algorithm === 'zlib' ? deflateZlibStored(src) : deflateRawStored(src);
    this._buf = packed.slice();
    this._len = packed.length;
    this._pos = packed.length;
  }
  /**
   * Replaces the content with what its zlib ("zlib", the default) or raw DEFLATE ("deflate") stream holds; the
   * position goes to 0. Data that is not such a stream throws IOError #2058 and leaves the content as it was.
   * "lzma" throws IllegalOperationError.
   */
  uncompress(algorithm = 'zlib'): void {
    if (algorithm !== 'zlib' && algorithm !== 'deflate') this._noCompression('uncompress', algorithm);
    const src = this._buf.subarray(0, this._len);
    let plain: Uint8Array;
    try {
      plain = algorithm === 'zlib' ? inflateZlib(src) : inflateRaw(src).out;
    } catch (e) {
      if (e instanceof ZlibDataError) throw new IOError('Error #2058: There was an error decompressing the data.', 2058);
      throw e;
    }
    this._buf = plain.length === 0 ? new Uint8Array(64) : plain.slice();
    this._len = plain.length;
    this._pos = 0;
  }
  deflate(): void {
    this.compress('deflate');
  }
  inflate(): void {
    this.uncompress('deflate');
  }
  writeObject(_object: unknown): void {
    this._noAmf('writeObject');
  }
  readObject(): unknown {
    return this._noAmf('readObject');
  }
}
registerClassName(ByteArray, 'ByteArray');
