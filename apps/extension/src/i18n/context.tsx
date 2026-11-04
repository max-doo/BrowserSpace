import React, { createContext, useContext, useMemo } from "react";
import type { Language, ResolvedLanguage } from "./types";
import { type TranslationKey, resolveLanguage, t as translate } from "./index";

interface I18nContextValue {
  lang: ResolvedLanguage;
  settingLang: Language;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  languageSetting,
  children,
}: {
  languageSetting?: Language;
  children: React.ReactNode;
}): React.JSX.Element {
  const settingLang = languageSetting ?? "auto";
  const lang = useMemo(() => resolveLanguage(settingLang), [settingLang]);

  const value = useMemo<I18nContextValue>(() => {
    return {
      lang,
      settingLang,
      t: (key, params) => translate(lang, key, params),
    };
  }, [lang, settingLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    const fallbackLang = resolveLanguage("auto");
    return {
      lang: fallbackLang,
      settingLang: "auto",
      t: (key, params) => translate(fallbackLang, key, params),
    };
  }
  return context;
}
