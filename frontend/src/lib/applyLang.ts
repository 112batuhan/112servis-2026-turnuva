import { readString, writeString } from "./storage";

/** The site is Turkish; staff sign-up (the guide and /apply) also speaks English, for applicants from abroad. */
export type Lang = "tr" | "en";

const LANG_KEY = "apply-lang";

/** The language staff sign-up opens in: the last one picked there, else the browser's. */
export function initialLang(): Lang {
  const saved = readString(LANG_KEY);
  if (saved === "tr" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en";
}

/** Remembers the pick, so the guide and the application page open in the same language. */
export function saveLang(lang: Lang) {
  writeString(LANG_KEY, lang);
}
