import { notFound } from "next/navigation";
import HomeClient from "@/components/HomeClient";
import { isLanguageSegment } from "@/lib/seo";

export default async function LocalePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLanguageSegment(lang)) notFound();

  return <HomeClient initialLang={lang} />;
}
