"use client";

import { createContext, useContext } from "react";
import { dirOf, translate, type Lang } from "@/lib/i18n";

const LangContext = createContext<Lang>("en");

/** Sets the language for everything inside (text direction, Urdu font, translations). */
export function LangProvider({ lang, children, className }: { lang: Lang; children: React.ReactNode; className?: string }) {
  return (
    <LangContext.Provider value={lang}>
      <div lang={lang} dir={dirOf(lang)} className={className}>{children}</div>
    </LangContext.Provider>
  );
}

export function useLang(): Lang {
  return useContext(LangContext);
}

export function useT() {
  const lang = useLang();
  return (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars);
}

/** Translated text, usable from server components: <T>Save</T>. */
export function T({ children, vars }: { children: string; vars?: Record<string, string | number> }) {
  return <>{useT()(children, vars)}</>;
}

/** Translate only when the node is a plain string. */
export function Tx({ children }: { children: React.ReactNode }) {
  const t = useT();
  return <>{typeof children === "string" ? t(children) : children}</>;
}
