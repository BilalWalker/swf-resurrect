// Builds zip bytes field by field, so tests can make the hostile archives a normal writer refuses to make.
import { crc32, deflateRawSync } from 'node:zlib';

export interface RawEntry {
  name: string;
  data?: Uint8Array | string;
  /** 0 stored, 8 deflate (default), anything else written as is. */
  method?: number;
  flags?: number;
  /** Overrides of the written fields. */
  crc?: number;
  size?: number;
  compressedSize?: number;
  /** Version made by (high byte = host: 3 Unix, 0 DOS) and external attributes. */
  madeBy?: number;
  external?: number;
  /** Name written in the local header when it should differ. */
  localName?: string;
  /** Raw bytes used as the compressed data instead of compressing `data`. */
  rawData?: Uint8Array;
}

export interface RawZipOptions {
  /** Written into the end record when set (else the real values). */
  total?: number;
  cdOffset?: number;
  comment?: string;
  /** Bytes appended after the end record (garbage). */
  trailer?: Uint8Array;
  /** Make every local header point at the first entry's data (an overlapping zip). */
  overlap?: boolean;
}

const enc = (s: string | Uint8Array | undefined): Uint8Array => (s === undefined ? new Uint8Array(0) : typeof s === 'string' ? new TextEncoder().encode(s) : s);

export function rawZip(entries: readonly RawEntry[], o: RawZipOptions = {}): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = enc(e.data);
    const method = e.method ?? 8;
    const body = e.rawData ?? (method === 8 ? deflateRawSync(data) : data);
    const name = Buffer.from(e.name, 'utf8');
    const localName = Buffer.from(e.localName ?? e.name, 'utf8');
    const flags = e.flags ?? 0x0800;
    const crc = e.crc ?? crc32(data);
    const size = e.size ?? data.length;
    const csize = e.compressedSize ?? body.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(csize >>> 0, 18);
    local.writeUInt32LE(size >>> 0, 22);
    local.writeUInt16LE(localName.length, 26);
    const at = o.overlap === true && offsets.length > 0 ? offsets[0] : offset;
    offsets.push(offset);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(e.madeBy ?? 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(csize >>> 0, 20);
    central.writeUInt32LE(size >>> 0, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((e.external ?? 0) >>> 0, 38);
    central.writeUInt32LE(at, 42);
    centrals.push(central, name);
    if (o.overlap === true && offsets.length > 1) continue;
    locals.push(local, localName, Buffer.from(body));
    offset += 30 + localName.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const comment = Buffer.from(o.comment ?? '', 'utf8');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(o.total ?? entries.length, 8);
  end.writeUInt16LE(o.total ?? entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(o.cdOffset ?? offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...locals, cd, end, comment, Buffer.from(o.trailer ?? new Uint8Array(0))]));
}
