import type { Language, ResolvedLanguage } from "./types";
import { zh, type TranslationKey } from "./zh";
import { en } from "./en";

export * from "./types";
export * from "./zh";
export * from "./en";

const dictionaries: Record<ResolvedLanguage, Record<TranslationKey, string>> = {
  zh,
  en,
};

export function resolveLanguage(
  setting?: Language,
  envLang?: string,
): ResolvedLanguage {
  if (setting === "zh") return "zh";
  if (setting === "en") return "en";

  // auto or undefined: detect from envLang or browser/navigator
  const locale = (
    envLang ||
    (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage?.()) ||
    (typeof navigator !== "undefined" && (navigator.language || (navigator.languages && navigator.languages[0]))) ||
    "en"
  ).toLowerCase();

  return locale.startsWith("zh") ? "zh" : "en";
}

export function t(
  lang: ResolvedLanguage,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = dictionaries[lang] || dictionaries.en;
  let text: string = dict[key] ?? zh[key] ?? String(key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
