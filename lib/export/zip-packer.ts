/**
 * Minimal zero-dependency ZIP archive builder using STORE (method 0, no re-compression).
 * Ideal for bundling already-compressed PNG exports in the browser with full UTF-8 filename support.
 */

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; dateVal: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const time = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dateVal = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { time, dateVal };
}

/**
 * Pack files into a valid ZIP byte buffer (PKZIP 2.0, UTF-8 general purpose flag 0x0800).
 */
export function buildZipBytes(entries: ZipEntryInput[], now: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const { time, dateVal } = dosDateTime(now);

  const prepared = entries.map(entry => {
    const cleanName = entry.name.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanName);
    const checksum = crc32(entry.data);
    return { nameBytes, data: entry.data, crc: checksum };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.data.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const totalSize = localTotal + centralTotal + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  const offsets: number[] = [];
  let offset = 0;

  // 1. Local file headers + file payloads
  for (const item of prepared) {
    offsets.push(offset);
    view.setUint32(offset + 0, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true);         // Version needed (2.0)
    view.setUint16(offset + 6, 0x0800, true);     // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true);          // Compression method: STORE
    view.setUint16(offset + 10, time, true);
    view.setUint16(offset + 12, dateVal, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.data.length, true);
    view.setUint32(offset + 22, item.data.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);         // Extra field length
    offset += 30;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;

    out.set(item.data, offset);
    offset += item.data.length;
  }

  const centralDirStart = offset;

  // 2. Central directory records
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    view.setUint32(offset + 0, 0x02014b50, true); // Central directory signature
    view.setUint16(offset + 4, 20, true);         // Version made by
    view.setUint16(offset + 6, 20, true);         // Version needed
    view.setUint16(offset + 8, 0x0800, true);     // UTF-8 filename flag
    view.setUint16(offset + 10, 0, true);         // STORE
    view.setUint16(offset + 12, time, true);
    view.setUint16(offset + 14, dateVal, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.data.length, true);
    view.setUint32(offset + 24, item.data.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);         // Extra field length
    view.setUint16(offset + 32, 0, true);         // File comment length
    view.setUint16(offset + 34, 0, true);         // Disk number start
    view.setUint16(offset + 36, 0, true);         // Internal attributes
    view.setUint32(offset + 38, 0, true);         // External attributes
    view.setUint32(offset + 42, offsets[i], true);
    offset += 46;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;
  }

  const centralDirSize = offset - centralDirStart;

  // 3. End of central directory record (EOCD)
  view.setUint32(offset + 0, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralDirSize, true);
  view.setUint32(offset + 16, centralDirStart, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}

export function buildZipBlob(entries: ZipEntryInput[], now?: Date): Blob {
  const bytes = buildZipBytes(entries, now);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
}
