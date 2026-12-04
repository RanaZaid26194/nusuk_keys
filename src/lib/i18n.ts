import type { Language } from "./types";

export interface LanguageOption {
  code: Language;
  shortLabel: string;
  nativeName: string;
  dir: "ltr" | "rtl";
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "en", shortLabel: "EN", nativeName: "English", dir: "ltr" },
  { code: "ar", shortLabel: "العربية", nativeName: "العربية", dir: "rtl" },
  { code: "id", shortLabel: "ID", nativeName: "Bahasa Indonesia", dir: "ltr" },
  { code: "bn", shortLabel: "বাংলা", nativeName: "বাংলা", dir: "ltr" },
];

export function isValidLanguage(value: unknown): value is Language {
  return value === "en" || value === "ar" || value === "id" || value === "bn";
}

export function isRtlLanguage(lang: Language): boolean {
  return lang === "ar";
}

export function getLangFontClass(lang: Language): string {
  if (lang === "ar") return "font-arabic";
  if (lang === "bn") return "font-bengali";
  return "";
}

export function getLanguageOption(lang: Language): LanguageOption {
  return SUPPORTED_LANGUAGES.find((opt) => opt.code === lang) || SUPPORTED_LANGUAGES[0];
}

// Detect preferred language from browser settings on a visitor's first visit
export function detectBrowserLanguage(): Language {
  if (typeof navigator === "undefined") return "en";
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];

  for (const raw of candidates) {
    const code = (raw || "").toLowerCase().trim();
    if (!code) continue;
    if (code === "ar" || code.startsWith("ar-")) return "ar";
    // "in" is the legacy Android/Java ISO code for Indonesian alongside "id"
    if (code === "id" || code.startsWith("id-") || code === "in" || code.startsWith("in-")) return "id";
    if (code === "bn" || code.startsWith("bn-")) return "bn";
    if (code === "en" || code.startsWith("en-")) return "en";
  }

  return "en";
}
