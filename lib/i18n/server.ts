import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { asLang, LANG_COOKIE, translate, type Lang } from "./index";

/** The device's chosen UI language (cookie). Call inside a Suspense boundary. */
export const getLang = cache(async (): Promise<Lang> => asLang((await cookies()).get(LANG_COOKIE)?.value));

/** Server-side translator bound to the current language. */
export async function getT() {
  const lang = await getLang();
  return (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars);
}
