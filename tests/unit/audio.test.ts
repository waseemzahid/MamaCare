import { describe, expect, it } from "vitest";
import { sniffMime } from "@/lib/audio/sniff";
import { oggCrc, opusSamples, webmToOgg } from "@/lib/audio/webm-to-ogg";

const el = (id: number[], data: Buffer) => Buffer.concat([Buffer.from([...id, 0x40 | (data.length >> 8), data.length & 0xff]), data]);
const open = (id: number[]) => Buffer.from([...id, 0x01, 255, 255, 255, 255, 255, 255, 255]); // unknown size, as MediaRecorder writes
export function fakeWebm(packets: Buffer[]): Buffer {
  const head = Buffer.from("OpusHead\x01\x01\x38\x01\x80\xbb\x00\x00\x00\x00\x00", "latin1");
  return Buffer.concat([
    el([0x1a, 0x45, 0xdf, 0xa3], Buffer.alloc(0)), open([0x18, 0x53, 0x80, 0x67]),
    el([0x16, 0x54, 0xae, 0x6b], el([0xae], Buffer.concat([el([0xd7], Buffer.from([1])), el([0x63, 0xa2], head)]))),
    open([0x1f, 0x43, 0xb6, 0x75]), el([0xe7], Buffer.from([0])),
    ...packets.map((p) => el([0xa3], Buffer.concat([Buffer.from([0x81, 0, 0, 0x80]), p]))),
  ]);
}

describe("voice recording: WebM to Ogg", () => {
  const packets = Array.from({ length: 120 }, (_, i) => Buffer.concat([Buffer.from([0x78]), Buffer.alloc(i === 5 ? 600 : 60 + i, i)]));
  const webm = fakeWebm(packets);

  it("keeps every packet, with correct checksums, page order and length", () => {
    const ogg = webmToOgg(webm);
    expect(sniffMime(webm)).toBe("audio/webm");
    expect(sniffMime(ogg)).toBe("audio/ogg");
    const out: Buffer[] = [];
    let at = 0, seq = 0, part: Buffer[] = [], granule = BigInt(0), flags = 0;
    while (at < ogg.length) {
      const segs = ogg[at + 26];
      const lacing = [...ogg.subarray(at + 27, at + 27 + segs)];
      const end = at + 27 + segs + lacing.reduce((a, b) => a + b, 0);
      const page = Buffer.from(ogg.subarray(at, end));
      const crc = page.readUInt32LE(22);
      page.writeUInt32LE(0, 22);
      expect(oggCrc(page)).toBe(crc);
      expect(page.readUInt32LE(18)).toBe(seq++);
      granule = page.readBigUInt64LE(6);
      flags = page[5];
      let p = 27 + segs;
      for (const l of lacing) { part.push(page.subarray(p, p + l)); p += l; if (l < 255) { out.push(Buffer.concat(part)); part = []; } }
      at = end;
    }
    expect(flags).toBe(4);
    expect(out.slice(2).map((b) => b.toString("hex"))).toEqual(packets.map((b) => b.toString("hex")));
    expect(Number(granule)).toBe(312 + 120 * opusSamples(packets[0]));
  });

  it("reads packet lengths and refuses other files", () => {
    expect(opusSamples(Buffer.from([0x78]))).toBe(960); // 20 ms
    expect(opusSamples(Buffer.from([0x7b, 3]))).toBe(2880);
    expect(() => webmToOgg(Buffer.from("not a recording at all"))).toThrow();
    expect(sniffMime(Buffer.from("<html><script>"))).toBeNull();
  });
});
