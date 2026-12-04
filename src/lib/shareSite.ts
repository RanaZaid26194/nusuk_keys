import { translations } from "./translations";
import { copyToClipboard } from "./clipboard";
import { trackSiteShare } from "./analytics";
import type { Language } from "./types";

const BASE_SITE_URL = "https://keys-nusuk.vercel.app";

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export function getLocalizedShareUrl(lang: Language): string
{
  return lang === "en" ? BASE_SITE_URL : `${BASE_SITE_URL}/?lang=${lang}`;
}

export async function shareNusukSite(
  lang: Language,
  surface: "info_modal" | "footer"
): Promise<ShareOutcome>
{
  const shareCopy = translations[lang].shareSite;
  const shareUrl = getLocalizedShareUrl(lang);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function")
  {
    try
    {
      await navigator.share({
        title: shareCopy.shareTitle,
        text: shareCopy.shareText,
        url: shareUrl,
      });
      trackSiteShare(lang, "native", surface);
      return "shared";
    }
    catch (err: any)
    {
      if (err?.name === "AbortError")
        return "cancelled";
      // Fall through to clipboard fallback if Web Share throws unexpectedly
    }
  }

  const fallbackPayload = `${shareCopy.shareText}\n${shareUrl}`;
  const copied = await copyToClipboard(fallbackPayload);
  if (copied)
  {
    trackSiteShare(lang, "clipboard", surface);
    return "copied";
  }

  return "failed";
}
