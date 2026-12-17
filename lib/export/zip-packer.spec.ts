import { describe, expect, it } from 'vitest';
import { buildZipBytes, crc32 } from './zip-packer';

/** Minimal ZIP reader for test verification of STORE archives with UTF-8 filenames. */
function parseStoreZip(zip: Uint8Array): Array<{ name: string; data: Uint8Array; crc: number; flags: number }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder('utf-8');

  // Verify EOCD at end of archive
  const eocdOffset = zip.length - 22;
  expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const results: Array<{ name: string; data: Uint8Array; crc: number; flags: number }> = [];
  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    expect(method).toBe(0);
    const crc = view.getUint32(cursor + 16, true);
    const size = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(zip.subarray(cursor + 46, cursor + 46 + nameLen));

    // Cross-check local header and extract payload
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = zip.slice(dataStart, dataStart + size);

    results.push({ name, data, crc, flags });
    cursor += 46 + nameLen;
  }

  return results;
}

describe('zip-packer', () => {
  it('computes standard IEEE 802.3 CRC-32 checksum', () => {
    const check = new TextEncoder().encode('123456789');
    expect(crc32(check)).toBe(0xcbf43926);
  });

  it('packs multiple files with UTF-8 Chinese filenames losslessly', () => {
    const png1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const png2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6]);

    const zip = buildZipBytes(
      [
        { name: '小猫-01.png', data: png1 },
        { name: '小猫-02.png', data: png2 },
      ],
      new Date(2026, 11, 17, 15, 20, 0),
    );

    const parsed = parseStoreZip(zip);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('小猫-01.png');
    expect(parsed[0].flags & 0x0800).toBe(0x0800);
    expect(parsed[0].crc).toBe(crc32(png1));
    expect(parsed[0].data).toEqual(png1);

    expect(parsed[1].name).toBe('小猫-02.png');
    expect(parsed[1].crc).toBe(crc32(png2));
    expect(parsed[1].data).toEqual(png2);
  });
});
