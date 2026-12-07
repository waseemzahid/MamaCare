import "server-only";

/**
 * Google Gemini (Design Document Section 6) over plain fetch, no SDK.
 * FREE TIER = FAKE DATA ONLY: Google may use free-tier data to improve its
 * services. Real patients only with the paid tier (production project).
 *
 * Off unless AI_ASSISTANT_ENABLED=true and GEMINI_API_KEY are set.
 */
const BASE = () => (process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";
const EMBED_MODEL = () => process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001";
export const EMBED_DIM = 768;

export const aiConfigured = () => process.env.AI_ASSISTANT_ENABLED === "true" && Boolean(process.env.GEMINI_API_KEY);

async function call(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const res = await fetch(`${BASE()}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(json.error?.message ?? "").slice(0, 200)}`);
  return json;
}

/** One JSON answer that follows `schema` (Gemini structured output). `media`: one recording, photo or PDF, sent inline and not stored as a file at Google. */
export async function generateJson<T>(opts: { system: string; prompt: string; schema: object; timeoutMs?: number; media?: { mime: string; bytes: Buffer } }): Promise<T> {
  const json = (await call(`models/${MODEL()}:generateContent`, {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: "user", parts: [{ text: opts.prompt }, ...(opts.media ? [{ inlineData: { mimeType: opts.media.mime === "audio/mp4" ? "audio/m4a" : opts.media.mime, data: opts.media.bytes.toString("base64") } }] : [])] }],
    // Thinking counts towards the output limit, so leave room for it.
    generationConfig: { maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "LOW" }, responseMimeType: "application/json", responseSchema: opts.schema },
  }, opts.timeoutMs ?? 20_000)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  // Cut-off or blocked answers are not valid JSON, so JSON.parse below throws and the caller hands over to a person.
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return JSON.parse(text) as T; // throws on anything that is not the JSON we asked for
}

/** 768-number embedding for knowledge-base search (pgvector). */
export async function embed(text: string, task: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"): Promise<number[]> {
  const json = (await call(`models/${EMBED_MODEL()}:embedContent`, {
    content: { parts: [{ text: text.slice(0, 6000) }] },
    taskType: task,
    outputDimensionality: EMBED_DIM,
  }, 10_000)) as { embedding?: { values?: number[] } };
  const v = json.embedding?.values;
  if (!v || v.length !== EMBED_DIM) throw new Error("Gemini returned no embedding");
  // Shortened gemini-embedding vectors are not unit length: normalise for cosine search.
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export const toVector = (v: number[]) => `[${v.join(",")}]`;
