import React from "react";
import { Inter, Amiri, Noto_Sans_Bengali } from "next/font/google";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "@/app/globals.css";
import type { Language } from "@/lib/types";
import { isRtlLanguage } from "@/lib/i18n";
import { translations } from "@/lib/translations";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

// Next.js self-hosts Google Fonts at build time (zero external requests)
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const amiri = Amiri({
  subsets: ["arabic"],
  weight: ["400", "700"],
  variable: "--font-amiri",
  display: "swap",
});

const notoSansBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-bengali",
  display: "swap",
});

const THEME_BOOT_SCRIPT = `
  (function() {
    try {
      var mode = localStorage.getItem('nusuk_theme_mode');
      var isDark = mode === 'dark' || (!mode && window.matchMedia('(prefers-color-scheme: dark)').matches);
      if (isDark) {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
        document.documentElement.style.colorScheme = 'light';
      }
    } catch (e) {}
  })();
`;

function buildJsonLd(lang: Language) {
  const meta = translations[lang].meta;
  const faqs = translations[lang].seoGuide.faqs;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        alternateName: "مفاتيح نسك",
        url: SITE_URL,
        image: `${SITE_URL}/og-image.png`,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "All",
        description: meta.description,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "SAR",
        },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: meta.description,
        inLanguage: lang,
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq-${lang}`,
        inLanguage: lang,
        mainEntity: faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: { "@type": "Answer", text: faq.a },
        })),
      },
    ],
  };
}

export function RootShell({
  lang,
  children,
}: {
  lang: Language;
  children: React.ReactNode;
}) {
  const dir = isRtlLanguage(lang) ? "rtl" : "ltr";

  return (
    <html lang={lang} dir={dir} suppressHydrationWarning>
      <body
        className={`${inter.variable} ${amiri.variable} ${notoSansBengali.variable} font-sans antialiased bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 min-h-screen selection:bg-emerald-500/20 selection:text-emerald-900 dark:selection:text-emerald-200 transition-colors duration-200`}
      >
        {/* Runs synchronously before the tree paints, so the theme class is set first */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />

        {/* Preconnect to Critical Origins & Preload Nastaliq Font (hoisted to <head>) */}
        <link rel="preconnect" href="https://api.alquran.cloud" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://api.alquran.cloud" />
        <link rel="preload" href="/fonts/NotoNastaliqUrdu.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />

        {/* Schema.org Structured Data (localized) */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(buildJsonLd(lang)) }}
        />

        {children}

        {/* Vercel Web Analytics */}
        <Analytics />

        {/* Vercel Speed Insights (Core Web Vitals monitoring) */}
        <SpeedInsights />
      </body>
    </html>
  );
}
