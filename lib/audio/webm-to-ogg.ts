/**
 * Re-packs an Opus recording from WebM (what Chrome's MediaRecorder makes) into
 * Ogg (what WhatsApp voice notes need). The sound itself is not re-encoded, so
 * no audio library is needed. Pure functions, covered by tests/unit/audio.test.ts.
 */
const ID = { segment: 0x18538067, cluster: 0x1f43b675, tracks: 0x1654ae6b, track: 0xae, codecPrivate: 0x63a2, block: 0xa1, simpleBlock: 0xa3, blockGroup: 0xa0 };
const CONTAINERS = new Set([ID.segment, ID.cluster, ID.tracks, ID.track, ID.blockGroup]);

function vint(b: Buffer, at: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } {
  const first = b[at];
  if (!first) throw new Error("bad WebM");
  const length = Math.clz32(first) - 23;
  if (at + length > b.length) throw new Error("bad WebM");
  let value = keepMarker ? first : first & (0xff >> length);
  let ones = (first & (0xff >> length)) === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + b[at + i];
    ones &&= b[at + i] === 0xff;
  }
  return { value, length, unknown: ones };
}

/** Opus header and packets of a single-track WebM file. Live recordings have "unknown" sizes: containers are simply walked into. */
export function readWebmOpus(b: Buffer): { head: Buffer; packets: Buffer[] } {
  let head: Buffer | null = null;
  const packets: Buffer[] = [];
  let at = 0;
  while (at < b.length) {
    const id = vint(b, at, true);
    if (at + id.length >= b.length) break;
    const size = vint(b, at + id.length, false);
    const start = at + id.length + size.length;
    if (CONTAINERS.has(id.value)) { at = start; continue; }
    if (size.unknown) throw new Error("bad WebM");
    const end = start + size.value;
    if (end > b.length) break; // cut off at the end of the recording
    if (id.value === ID.codecPrivate) head = b.subarray(start, end);
    if (id.value === ID.simpleBlock || id.value === ID.block) {
      const track = vint(b, start, false);
      const flags = b[start + track.length + 2];
      if (flags & 0x06) throw new Error("laced WebM is not supported");
      packets.push(b.subarray(start + track.length + 3, end));
    }
    at = end;
  }
  if (!head || head.subarray(0, 8).toString("latin1") !== "OpusHead" || !packets.length) throw new Error("not an Opus recording");
  return { head, packets };
}

/** Samples (48 kHz) in one Opus packet, from its first byte (RFC 6716, section 3.1). */
export function opusSamples(p: Buffer): number {
  if (!p.length) return 0;
  const config = p[0] >> 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  const code = p[0] & 3;
  return frame * (code === 0 ? 1 : code < 3 ? 2 : (p[1] ?? 0) & 0x3f);
}

const CRC = Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
export function oggCrc(b: Buffer): number {
  let c = 0;
  for (const x of b) c = ((c << 8) ^ CRC[((c >>> 24) ^ x) & 0xff]) >>> 0;
  return c;
}

export function writeOggOpus(head: Buffer, packets: Buffer[]): Buffer {
  const serial = 0x4d43504b;
  const pages: Buffer[] = [];
  const page = (items: Buffer[], granule: number, flags: number) => {
    const lacing = items.flatMap((p) => [...Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]);
    const h = Buffer.alloc(27 + lacing.length);
    h.write("OggS", 0, "latin1");
    h[5] = flags;
    h.writeBigUInt64LE(BigInt(granule), 6);
    h.writeUInt32LE(serial, 14);
    h.writeUInt32LE(pages.length, 18);
    h[26] = lacing.length;
    h.set(lacing, 27);
    const full = Buffer.concat([h, ...items]);
    full.writeUInt32LE(oggCrc(full), 22);
    pages.push(full);
  };
  const vendor = Buffer.from("mamacare");
  const tags = Buffer.alloc(16 + vendor.length);
  tags.write("OpusTags", 0, "latin1");
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  page([head], 0, 2);
  page([tags], 0, 0);

  let granule = head.length >= 12 ? head.readUInt16LE(10) : 0; // pre-skip
  let items: Buffer[] = [];
  let segments = 0;
  packets.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (need > 255) throw new Error("Opus packet too large");
    if (items.length && (segments + need > 255 || items.length >= 50)) { page(items, granule, 0); items = []; segments = 0; }
    items.push(p);
    segments += need;
    granule += opusSamples(p);
    if (i === packets.length - 1) page(items, granule, 4);
  });
  return Buffer.concat(pages);
}

export const webmToOgg = (b: Buffer): Buffer => {
  const { head, packets } = readWebmOpus(b);
  return writeOggOpus(head, packets);
};
