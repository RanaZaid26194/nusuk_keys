import type { Metadata } from "next";
import type { Language } from "./types";
import { translations } from "./translations";

export const SITE_URL = "https://keys-nusuk.vercel.app";
export const SITE_NAME = "Nusuk Keys";

// Canonical path per language. English lives at /en; `/` always redirects there.
export const LOCALE_PATHS: Record<Language, string> = {
  en: "/en",
  ar: "/ar",
  id: "/id",
  bn: "/bn",
};

export const LOCALES: Language[] = ["en", "ar", "id", "bn"];

const OG_LOCALES: Record<Language, string> = {
  en: "en_US",
  ar: "ar_SA",
  id: "id_ID",
  bn: "bn_BD",
};

export function pathForLanguage(lang: Language): string {
  return LOCALE_PATHS[lang];
}

export function isLanguageSegment(value: unknown): value is Language {
  return value === "en" || value === "ar" || value === "id" || value === "bn";
}

export function languageAlternates(): Record<string, string> {
  return {
    en: LOCALE_PATHS.en,
    ar: LOCALE_PATHS.ar,
    id: LOCALE_PATHS.id,
    bn: LOCALE_PATHS.bn,
    "x-default": LOCALE_PATHS.en,
  };
}

const BASE_METADATA: Metadata = {
  metadataBase: new URL(SITE_URL),
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  applicationName: SITE_NAME,
  manifest: "/manifest.webmanifest",
  verification: {
    google: "googlea2294fd447f1f41b",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: SITE_NAME,
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

const KEYWORDS = [
  "Nusuk",
  "Nusuk App",
  "Nusuk Keys",
  "keys nusuk",
  "Nusuk Challenge Keys",
  "Nusuk Referral Keys",
  "Umrah Challenge Referral Keys",
  "Umrah Challenge",
  "Saudi Arabia",
  "Hajj",
  "Umrah",
  "NG Code",
  "مفاتيح نسك",
  "رموز نسك",
  "تحدي نسك",
  "اكواد نسك",
  "Kunci Tantangan Nusuk",
  "Kode Referral Nusuk",
  "Nusuk Umrah Indonesia",
  "নুসুক চ্যালেঞ্জ কী",
  "নুসুক রেফারেল কোড",
  "Nusuk Bangladesh",
];

export function getLocaleMetadata(lang: Language): Metadata {
  const meta = translations[lang].meta;
  const alternateLocale = LOCALES.filter((l) => l !== lang).map((l) => OG_LOCALES[l]);

  return {
    ...BASE_METADATA,
    title: meta.title,
    description: meta.description,
    keywords: KEYWORDS,
    alternates: {
      canonical: LOCALE_PATHS[lang],
      languages: languageAlternates(),
    },
    openGraph: {
      title: meta.title,
      description: meta.description,
      url: LOCALE_PATHS[lang],
      siteName: SITE_NAME,
      locale: OG_LOCALES[lang],
      alternateLocale,
      type: "website",
      images: [
        {
          url: `${SITE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          type: "image/png",
          alt: "Nusuk Keys - Live Verified Challenge Keys Directory",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: meta.title,
      description: meta.description,
      images: [`${SITE_URL}/og-image.png`],
      creator: "@nusuk_keys",
    },
  };
}
