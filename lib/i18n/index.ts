// UI language (Week 11): English or Urdu. Shared by server and client.
import { UR } from "./ur";

export type Lang = "en" | "ur";
export const LANGS: Lang[] = ["en", "ur"];
export const LANG_COOKIE = "mc_lang";

export function asLang(value: unknown): Lang {
  return value === "ur" ? "ur" : "en";
}

/** Translate an English UI string; unknown strings stay English. `{x}` placeholders are filled from vars. */
export function translate(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  let out = lang === "ur" ? (UR[text] ?? text) : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

export function dirOf(lang: Lang): "rtl" | "ltr" {
  return lang === "ur" ? "rtl" : "ltr";
}
