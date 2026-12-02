import { describe, expect, it } from "vitest";
import { ByteArray, Endian } from "../../template/shim/ByteArray";
import { takeNamedLimits } from "../../template/shim/errorSink";
import { EOFError, IllegalOperationError } from "../../template/shim/errors";

const bytes = (b: ByteArray): number[] => Array.from(b._bytes());

describe("ByteArray", () => {
  it("starts empty, big-endian, at position 0", () => {
    const b = new ByteArray();
    expect([b.length, b.position, b.bytesAvailable, b.endian]).toEqual([0, 0, 0, Endian.BIG_ENDIAN]);
    expect(Endian.BIG_ENDIAN).toBe("bigEndian");
    expect(Endian.LITTLE_ENDIAN).toBe("littleEndian");
    expect(b).toBeInstanceOf(ByteArray);
  });
  it("writes the integer sizes in the byte order, keeping the low bits", () => {
    const b = new ByteArray();
    b.writeByte(0x1ff);
    b.writeShort(0x12345);
    b.writeInt(-2);
    b.writeUnsignedInt(0xdeadbeef);
    expect(bytes(b)).toEqual([0xff, 0x23, 0x45, 0xff, 0xff, 0xff, 0xfe, 0xde, 0xad, 0xbe, 0xef]);
    expect([b.length, b.position, b.bytesAvailable]).toEqual([11, 11, 0]);
    const l = new ByteArray();
    l.endian = Endian.LITTLE_ENDIAN;
    l.writeShort(0x1234);
    l.writeUnsignedInt(0xdeadbeef);
    expect(bytes(l)).toEqual([0x34, 0x12, 0xef, 0xbe, 0xad, 0xde]);
  });
  it("reads back what it wrote, signed and unsigned", () => {
    const b = new ByteArray();
    b.writeByte(-1);
    b.writeByte(200);
    b.writeShort(-2);
    b.writeShort(65534);
    b.writeInt(-3);
    b.writeUnsignedInt(4294967293);
    b.writeBoolean(true);
    b.writeBoolean(false);
    b.position = 0;
    expect(b.readByte()).toBe(-1);
    expect(b.readUnsignedByte()).toBe(200);
    expect(b.readShort()).toBe(-2);
    expect(b.readUnsignedShort()).toBe(65534);
    expect(b.readInt()).toBe(-3);
    expect(b.readUnsignedInt()).toBe(4294967293);
    expect([b.readBoolean(), b.readBoolean()]).toEqual([true, false]);
    expect(b.bytesAvailable).toBe(0);
  });
  it("writes floats and doubles as IEEE 754", () => {
    const b = new ByteArray();
    b.writeFloat(1);
    b.writeDouble(-2);
    expect(bytes(b)).toEqual([0x3f, 0x80, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0]);
    b.position = 0;
    expect([b.readFloat(), b.readDouble()]).toEqual([1, -2]);
    const l = new ByteArray();
    l.endian = Endian.LITTLE_ENDIAN;
    l.writeDouble(0.1);
    l.position = 0;
    expect(l.readDouble()).toBe(0.1);
  });
  it("a read past the end throws EOFError and does not move the position", () => {
    const b = new ByteArray();
    b.writeByte(1);
    b.position = 0;
    expect(() => b.readInt()).toThrow(EOFError);
    expect(b.position).toBe(0);
    expect(b.readByte()).toBe(1);
    expect(() => b.readByte()).toThrow(EOFError);
  });
  it("writeUTF puts a two-byte length before the UTF-8 bytes; readUTF reads it back", () => {
    const b = new ByteArray();
    b.writeUTF("hé");
    expect(bytes(b)).toEqual([0, 3, 0x68, 0xc3, 0xa9]);
    b.writeUTFBytes("ok");
    expect(b.length).toBe(7);
    b.position = 0;
    expect(b.readUTF()).toBe("hé");
    expect(b.readUTFBytes(2)).toBe("ok");
    expect(() => new ByteArray().writeUTF("x".repeat(65536))).toThrow(RangeError);
  });
  it("readUTFBytes ends the text at a zero byte and still reads every byte", () => {
    const b = new ByteArray();
    b.writeUTFBytes("ab");
    b.writeByte(0);
    b.writeUTFBytes("cd");
    b.position = 0;
    expect(b.readUTFBytes(5)).toBe("ab");
    expect(b.position).toBe(5);
  });
  it("multi-byte text: UTF-8 and the one-byte sets are real; another set is named", () => {
    takeNamedLimits();
    const b = new ByteArray();
    b.writeMultiByte("é", "utf-8");
    b.writeMultiByte("é", "iso-8859-1");
    b.writeMultiByte("é", "us-ascii");
    expect(bytes(b)).toEqual([0xc3, 0xa9, 0xe9, 0x3f]);
    b.position = 0;
    expect(b.readMultiByte(2, "utf-8")).toBe("é");
    expect(b.readMultiByte(1, "iso-8859-1")).toBe("é");
    expect(takeNamedLimits()).toEqual([]);
    b.position = 0;
    expect(b.readMultiByte(2, "no-such-set")).toBe("é");
    b.writeMultiByte("a", "shift_jis");
    expect(takeNamedLimits().map((l) => l.id)).toEqual(["bytearray-charset:no-such-set", "bytearray-charset:shift_jis"]);
  });
  it("length grows with zeros and cuts the end, moving a position that is past it", () => {
    const b = new ByteArray();
    b.writeUnsignedInt(0x01020304);
    b.length = 6;
    expect(bytes(b)).toEqual([1, 2, 3, 4, 0, 0]);
    expect(b.position).toBe(4);
    b.length = 2;
    expect(bytes(b)).toEqual([1, 2]);
    expect(b.position).toBe(2);
    b.length = 4;
    expect(bytes(b)).toEqual([1, 2, 0, 0]);
  });
  it("a write past the end fills the space between with zeros; a write inside overwrites", () => {
    const b = new ByteArray();
    b.position = 3;
    b.writeByte(9);
    expect(bytes(b)).toEqual([0, 0, 0, 9]);
    b.position = 1;
    b.writeShort(0x0102);
    expect(bytes(b)).toEqual([0, 1, 2, 9]);
    expect(b.bytesAvailable).toBe(1);
  });
  it("grows past its first buffer", () => {
    const b = new ByteArray();
    for (let i = 0; i < 1000; i++) b.writeByte(i);
    expect(b.length).toBe(1000);
    b.position = 999;
    expect(b.readUnsignedByte()).toBe(999 & 0xff);
  });
  it("writeBytes copies a part of another array, or of itself", () => {
    const src = new ByteArray();
    src.writeUnsignedInt(0x01020304);
    src.position = 1;
    const b = new ByteArray();
    b.writeBytes(src);
    b.writeBytes(src, 2);
    b.writeBytes(src, 1, 2);
    expect(bytes(b)).toEqual([1, 2, 3, 4, 3, 4, 2, 3]);
    expect(src.position).toBe(1);
    src.position = 4;
    src.writeBytes(src, 0, 2);
    expect(bytes(src)).toEqual([1, 2, 3, 4, 1, 2]);
  });
  it("readBytes copies from the position into another array at an offset", () => {
    const src = new ByteArray();
    src.writeUnsignedInt(0x01020304);
    src.position = 1;
    const out = new ByteArray();
    src.readBytes(out, 2, 2);
    expect(bytes(out)).toEqual([0, 0, 2, 3]);
    expect([src.position, out.position]).toEqual([3, 0]);
    const rest = new ByteArray();
    src.readBytes(rest);
    expect(bytes(rest)).toEqual([4]);
    expect(() => src.readBytes(rest, 0, 1)).toThrow(EOFError);
  });
  it("ba[i] reads and writes one byte; a write at or past length grows the array", () => {
    const b = new ByteArray();
    b.writeShort(0x0a0b);
    expect([b[0], b[1], b[2]]).toEqual([0x0a, 0x0b, undefined]);
    b[1] = 0x1ff;
    b[4] = 7;
    expect(bytes(b)).toEqual([0x0a, 0xff, 0, 0, 7]);
    expect(b.length).toBe(5);
    expect(b.position).toBe(2);
    expect(1 in b).toBe(true);
    expect(9 in b).toBe(false);
  });
  it("clear empties the array; toString decodes all the bytes as UTF-8", () => {
    const b = new ByteArray();
    b.writeUTFBytes("héllo");
    expect(b.toString()).toBe("héllo");
    b.clear();
    expect([b.length, b.position]).toEqual([0, 0]);
    expect(b.toString()).toBe("");
  });
  it("a subclass keeps index access and its own members", () => {
    class Packet extends ByteArray {
      kind = 3;
      first(): number | undefined {
        return this[0];
      }
    }
    const p = new Packet();
    p.writeByte(42);
    expect([p.kind, p.first(), p instanceof Packet]).toEqual([3, 42, true]);
  });
  it("compression and AMF objects throw, each with its Named_Limit", () => {
    takeNamedLimits();
    const b = new ByteArray();
    for (const call of [() => b.compress(), () => b.uncompress(), () => b.deflate(), () => b.inflate()]) {
      expect(call).toThrow(IllegalOperationError);
    }
    expect(() => b.writeObject({})).toThrow(IllegalOperationError);
    expect(() => b.readObject()).toThrow(IllegalOperationError);
    expect(takeNamedLimits().map((l) => l.id)).toEqual(["bytearray-no-compression", "bytearray-no-amf"]);
  });
});
