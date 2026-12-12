"use client";

import React, { useState, useEffect } from "react";
import { Shield, ExternalLink, Github, Flag, Share2, Check } from "lucide-react";
import { Language } from "@/lib/types";
import { translations } from "@/lib/translations";
import { isRtlLanguage, getLangFontClass, SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { pathForLanguage } from "@/lib/seo";
import { shareNusukSite } from "@/lib/shareSite";
import { checkReportRateLimit, recordReportRateLimit } from "@/lib/security";
import { playHapticSound } from "@/lib/audio";
import { Tooltip } from "./Tooltip";

interface FooterProps {
  lang: Language;
}

const FooterComponent: React.FC<FooterProps> = ({ lang }) =>
{
  const [syncTime, setSyncTime] = useState<string>("Live");
  const [cooldown, setCooldown] = useState<number>(0);
  const [showWarning, setShowWarning] = useState<boolean>(false);
  const [siteShared, setSiteShared] = useState<boolean>(false);
  const t = translations[lang];
  const isRtl = isRtlLanguage(lang);
  const langFont = getLangFontClass(lang);

  useEffect(() =>
  {
    const updateTime = () =>
    {
      const now = new Date();
      const locale = lang === 'ar' ? 'ar-SA' : lang === 'id' ? 'id-ID' : lang === 'bn' ? 'bn-BD' : 'en-US';
      setSyncTime(now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 60000);
    return () => clearInterval(interval);
  }, [lang]);

  // Sync remaining cooldown on mount
  useEffect(() =>
  {
    const rateCheck = checkReportRateLimit();
    if (!rateCheck.allowed && rateCheck.waitSeconds)
      setCooldown(rateCheck.waitSeconds);
  }, []);

  // Cooldown countdown interval
  useEffect(() =>
  {
    if (cooldown <= 0)
      return;
    const timer = setInterval(() =>
    {
      setCooldown((prev) =>
      {
        if (prev <= 1)
        {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleReportClick = (e: React.MouseEvent) =>
  {
    e.preventDefault();
    playHapticSound('click');
    if (cooldown > 0)
    {
      setShowWarning(true);
      setTimeout(() => setShowWarning(false), 3000);
      return;
    }
    if (typeof window !== "undefined")
    {
      window.dispatchEvent(new CustomEvent("open-report-modal"));
    }
  };

  return (
    <footer className="w-full border-t border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-100/70 dark:bg-zinc-950 py-8 px-4 sm:px-6 lg:px-8 mt-auto transition-colors pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.5rem))] sm:pb-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-start">
          {/* Disclaimer */}
          <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-500 max-w-2xl">
            <Shield className="w-4 h-4 text-zinc-500 dark:text-zinc-400 flex-shrink-0" />
            <p className={langFont}>{t.footer.disclaimer}</p>
          </div>

          {/* Quick Actions & Live Sync Indicator */}
          <div className="flex items-center flex-wrap justify-center gap-3 sm:gap-4 text-xs">
            {/* Live Sync Status with custom tooltip */}
            <Tooltip
              content={t.footer.liveSyncTooltip}
              position="top"
              align={isRtl ? "end" : "start"}
              dotColor="emerald"
            >
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-200/60 dark:bg-zinc-900 border border-zinc-300/60 dark:border-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-default">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span className={langFont}>
                  {t.footer.lastSync}: <span className="font-mono">{syncTime}</span>
                </span>
              </div>
            </Tooltip>

            {/* Report a broken key with rate-limit protection and theme tooltip */}
            <div className="relative inline-flex items-center">
              <Tooltip
                content={
                  cooldown > 0
                    ? t.footer.reportCooldown.replace("{s}", cooldown.toString())
                    : t.footer.reportTooltip
                }
                position="top"
                align={isRtl ? "start" : "end"}
                dotColor={cooldown > 0 ? "amber" : "none"}
              >
                <button
                  type="button"
                  onClick={handleReportClick}
                  className={`group flex items-center gap-1 text-xs transition-colors cursor-pointer ${
                    cooldown > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-zinc-600 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400"
                  }`}
                  aria-label={t.footer.reportBroken}
                >
                  <Flag className={`w-3.5 h-3.5 transition-colors ${cooldown > 0 ? "text-amber-500 animate-pulse" : "text-zinc-400 group-hover:text-rose-500"}`} />
                  <span className={langFont}>
                    {cooldown > 0
                      ? t.footer.waitSeconds.replace("{s}", cooldown.toString())
                      : t.footer.reportBroken}
                  </span>
                </button>
              </Tooltip>

              {/* Toast warning on attempted spam/rate-limit hit - viewport safe floating toast, 100% immune to screen edge clipping */}
              {showWarning && (
                <div
                  role="alert"
                  className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 text-xs font-medium rounded-xl bg-zinc-900/95 dark:bg-zinc-800/95 text-amber-300 border border-amber-500/40 shadow-2xl backdrop-blur-md max-w-[calc(100vw-2rem)] w-max text-center pointer-events-none animate-in fade-in slide-in-from-bottom-2 ${langFont}`}
                >
                  {t.footer.reportCooldown.replace("{s}", cooldown.toString())}
                </div>
              )}
            </div>

            {/* 1-Tap Mobile / WhatsApp Site Share */}
            <Tooltip
              content={t.shareSite.tooltip}
              position="top"
              align={isRtl ? "start" : "end"}
              dotColor="emerald"
            >
              <button
                type="button"
                onClick={async () => {
                  playHapticSound("click");
                  const outcome = await shareNusukSite(lang, "footer");
                  if (outcome === "copied" || outcome === "shared")
                  {
                    setSiteShared(true);
                    setTimeout(() => setSiteShared(false), 2400);
                  }
                }}
                className={`group flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                  siteShared
                    ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                    : "text-zinc-600 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400"
                }`}
                aria-label={t.shareSite.buttonLabel}
              >
                {siteShared ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 opacity-80 group-hover:opacity-100 text-emerald-600 dark:text-emerald-400" />
                )}
                <span className={langFont}>{siteShared ? t.shareSite.copiedLabel : t.shareSite.footerLabel}</span>
              </button>
            </Tooltip>

            {/* GitHub Repo */}
            <Tooltip
              content={t.footer.githubTooltip}
              position="top"
              align={isRtl ? "start" : "end"}
            >
              <a
                href="https://github.com/RanaZaid26194/nusuk_keys"
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-1.5 text-xs text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition-colors"
                aria-label={t.footer.github}
              >
                <Github className="w-3.5 h-3.5 opacity-80 group-hover:opacity-100" />
                <span className={langFont}>{t.footer.github}</span>
              </a>
            </Tooltip>

            {/* Official Nusuk Portal Link */}
            <Tooltip
              content={t.footer.nusukTooltip}
              position="top"
              align={isRtl ? "start" : "end"}
              dotColor="emerald"
            >
              <a
                href="https://services.nusuk.sa"
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-1 text-xs text-zinc-600 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 transition-colors"
                aria-label="services.nusuk.sa"
              >
                <span>services.nusuk.sa</span>
                <ExternalLink className="w-3 h-3 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-200" />
              </a>
            </Tooltip>
          </div>
        </div>

        {/* Crawlable locale links — one real <a> per language in the initial HTML */}
        <nav
          aria-label={t.nav.switchLanguage}
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-4 border-t border-zinc-200/60 dark:border-zinc-800/60 text-xs"
        >
          {SUPPORTED_LANGUAGES.map((opt) =>
          {
            const isCurrent = opt.code === lang;
            return (
              <a
                key={opt.code}
                href={pathForLanguage(opt.code)}
                hrefLang={opt.code}
                lang={opt.code}
                dir={opt.dir}
                aria-current={isCurrent ? "page" : undefined}
                className={`rounded px-0.5 transition-colors ${getLangFontClass(opt.code)} ${
                  isCurrent
                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                    : "text-zinc-600 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400"
                }`}
              >
                {opt.nativeName}
              </a>
            );
          })}
        </nav>
      </div>
    </footer>
  );
};

export const Footer = React.memo(FooterComponent);
Footer.displayName = "Footer";
