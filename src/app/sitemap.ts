import { MetadataRoute } from 'next';
import { LOCALES, LOCALE_PATHS, SITE_URL, languageAlternates } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  const languages = Object.fromEntries(
    Object.entries(languageAlternates()).map(([key, path]) => [key, `${SITE_URL}${path}`])
  );

  return [
    ...LOCALES.map((lang) => ({
      url: `${SITE_URL}${LOCALE_PATHS[lang]}`,
      lastModified,
      changeFrequency: 'hourly' as const,
      priority: lang === 'en' ? 1.0 : 0.9,
      alternates: { languages },
    })),
    {
      url: `${SITE_URL}/llms.txt`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.5,
    },
  ];
}
