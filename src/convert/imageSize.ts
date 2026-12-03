// The size in px of a PNG, GIF or JPEG image, read from its header (real-games design D41). Pure: no node:*.

/** Width and height of the image, or null when the bytes are not a PNG, GIF or JPEG whose header gives a size. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  // PNG: signature, then the IHDR chunk; width and height are big-endian at 16 and 20.
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const u32 = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    return positive(u32(16), u32(20));
  }
  // GIF: "GIF87a" or "GIF89a", then little-endian width and height.
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return positive(b[6] | (b[7] << 8), b[8] | (b[9] << 8));
  }
  // JPEG: walk the markers to the first start-of-frame (SOF0..SOF15, not DHT, JPG or DAC).
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return positive((b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]);
      }
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

function positive(width: number, height: number): { width: number; height: number } | null {
  return width > 0 && height > 0 ? { width, height } : null;
}
