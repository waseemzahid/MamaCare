"use server";

import { cookies } from "next/headers";
import { asLang, LANG_COOKIE } from "./index";

/** Switch the UI language on this device (not a security setting, so a plain cookie is fine). */
export async function setLanguage(formData: FormData) {
  (await cookies()).set(LANG_COOKIE, asLang(formData.get("lang")), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  });
}
