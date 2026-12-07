import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { MIME_EXT, mimeKind, sniffMime } from "@/lib/audio/sniff";
import type { Connection } from "@/lib/wa/connection";

/**
 * Files patients send (voice notes, report photos, PDFs): fetched from the
 * provider, type-checked by their bytes, and stored in the private wa-media
 * bucket under <clinic_id>/<message_id>. `db` is the secret-key client.
 */
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export type MediaRef =
  | { provider: "meta"; id: string }
  | { provider: "wasender"; keyId: string; type: "audioMessage" | "imageMessage" | "documentMessage"; content: Record<string, unknown> };
export type StoredMedia = { id: string; kind: string; mime: string; bytes: Buffer; path: string };

export const graphBase = () => (process.env.WHATSAPP_GRAPH_BASE || "https://graph.facebook.com").replace(/\/$/, "");
export const graphVersion = () => process.env.WHATSAPP_API_VERSION || "v21.0";
const wasenderApi = (name: string) =>
  (process.env.WASENDER_API_URL || "https://www.wasenderapi.com/api/send-message").replace(/\/send-message$/, `/${name}`);

async function readCapped(res: Response): Promise<Buffer> {
  if (!res.ok || !res.body) throw new Error(`media HTTP ${res.status}`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    total += c.length;
    if (total > MEDIA_MAX_BYTES) throw new Error("media too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** Only https download links, or the API's own host (local stand-in in tests). */
function checkUrl(raw: unknown, apiUrl: string, hosts?: RegExp): URL {
  const u = new URL(String(raw));
  if (u.host === new URL(apiUrl).host) return u;
  if (u.protocol !== "https:" || (hosts && !hosts.test(u.hostname))) throw new Error("unexpected media link");
  return u;
}

async function download(conn: NonNullable<Connection>, ref: MediaRef, signal: AbortSignal): Promise<Buffer> {
  if (conn.provider === "meta" && ref.provider === "meta") {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    if (!token || !/^[0-9A-Za-z_-]{1,100}$/.test(ref.id)) throw new Error("no media access");
    const headers = { Authorization: `Bearer ${token}` };
    const info = await fetch(`${graphBase()}/${graphVersion()}/${ref.id}`, { headers, signal });
    if (!info.ok) throw new Error(`media info HTTP ${info.status}`);
    const { url } = (await info.json()) as { url?: string };
    // The token only ever goes to Meta's own hosts.
    return readCapped(await fetch(checkUrl(url, graphBase(), /(?:^|\.)(?:fbsbx|facebook|fbcdn|whatsapp)\.(?:com|net)$/), { headers, signal }));
  }
  if (conn.provider === "wasender" && ref.provider === "wasender") {
    const api = wasenderApi("decrypt-media");
    const res = await fetch(api, {
      method: "POST",
      headers: { Authorization: `Bearer ${conn.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data: { messages: { key: { id: ref.keyId }, message: { [ref.type]: ref.content } } } }),
      signal,
    });
    const json = (await res.json().catch(() => ({}))) as { publicUrl?: string };
    if (!res.ok || !json.publicUrl) throw new Error(`decrypt-media HTTP ${res.status}`);
    return readCapped(await fetch(checkUrl(json.publicUrl, api), { signal }));
  }
  throw new Error("provider changed");
}

/** Never throws: without the file the message is handled as "could not be read". */
export async function storeMedia(
  db: SupabaseClient, conn: Connection, clinicId: string, messageId: string, kind: string, ref: MediaRef | undefined,
): Promise<StoredMedia | null> {
  if (!ref || !conn) return null;
  try {
    const bytes = await download(conn, ref, AbortSignal.timeout(12_000));
    const mime = sniffMime(bytes);
    // "ftyp" files are read as audio; accept them only for voice notes (not videos sent as a document).
    if (!mime || !MIME_EXT[mime] || (mimeKind(mime) === "audio") !== (kind === "audio")) throw new Error("file type not accepted");
    const path = `${clinicId}/${messageId}.${MIME_EXT[mime]}`;
    const up = await db.storage.from("wa-media").upload(path, bytes, { contentType: mime, upsert: true });
    if (up.error) throw new Error(`storage: ${up.error.message}`);
    const { data, error } = await db.from("message_media").insert({
      clinic_id: clinicId, message_id: messageId, kind: mimeKind(mime), storage_path: path, mime_type: mime, size_bytes: bytes.length,
    }).select("id").single();
    if (error || !data) {
      await db.storage.from("wa-media").remove([path]);
      throw new Error(`media row: ${error?.message}`);
    }
    return { id: data.id, kind: mimeKind(mime), mime, bytes, path };
  } catch (e) {
    console.error("[wa] media:", e instanceof Error ? e.message : "unknown");
    return null;
  }
}
