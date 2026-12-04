import { track } from "@vercel/analytics/react";
import type { Language } from "./types";

function safeTrack(
  name: string,
  properties?: Record<string, string | number | boolean | null>
): void
{
  if (typeof window === "undefined")
    return;
  try
  {
    track(name, properties);
  }
  catch
  {
    // Never let analytics blockers or offline state disrupt UX
  }
}

export function trackKeyCopy(lang: Language, source: "copy" | "nusuk_link"): void
{
  safeTrack("Key Copied", { lang, source });
}

export function trackKeyVote(lang: Language, voteType: "UP" | "DOWN"): void
{
  safeTrack("Key Voted", { lang, voteType });
}

export function trackKeySubmit(
  lang: Language,
  outcome: "success" | "duplicate" | "error"
): void
{
  safeTrack("Key Submitted", { lang, outcome });
}

export function trackLanguageSwitch(from: Language, to: Language): void
{
  safeTrack("Language Switched", { from, to });
}

export function trackSiteShare(
  lang: Language,
  method: "native" | "clipboard",
  surface: "info_modal" | "footer"
): void
{
  safeTrack("Site Shared", { lang, method, surface });
}
