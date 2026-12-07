/** File type from the bytes themselves (never from what the sender claims). null = not a type we accept. */
export function sniffMime(b: Buffer): string | null {
  const at = (s: string, i = 0) => b.subarray(i, i + s.length).toString("latin1") === s;
  if (at("OggS")) return "audio/ogg";
  if (at("ID3")) return "audio/mpeg";
  if (at("#!AMR")) return "audio/amr";
  if (at("%PDF-")) return "application/pdf";
  if (at("\x89PNG\r\n\x1a\n")) return "image/png";
  if (at("RIFF") && at("WEBP", 8)) return "image/webp";
  if (at("ftyp", 4)) return "audio/mp4";
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return "audio/webm";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return "audio/aac";
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return "audio/mpeg";
  return null;
}
export const mimeKind = (m: string) => (m.startsWith("audio/") ? "audio" : m.startsWith("image/") ? "image" : "document");
export const MIME_EXT: Record<string, string> = {
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};
