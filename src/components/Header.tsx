"use client";

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { KeyRound, Plus, Globe, ChevronDown, Check } from "lucide-react";
import { Language } from "@/lib/types";
import { translations } from "@/lib/translations";
import { SUPPORTED_LANGUAGES, getLanguageOption, getLangFontClass } from "@/lib/i18n";
import { pathForLanguage } from "@/lib/seo";
import { playHapticSound } from "@/lib/audio";
import { ThemeToggle } from "./ThemeToggle";
import { Tooltip } from "./Tooltip";

interface HeaderProps {
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  onOpenSubmit: () => void;
  onOpenInfo: () => void;
}

const HeaderComponent: React.FC<HeaderProps> = ({
  lang,
  onLanguageChange,
  onOpenSubmit,
  onOpenInfo,
}) =>
{
  const [scrolled, setScrolled] = React.useState(false);
  const [langMenuOpen, setLangMenuOpen] = React.useState(false);
  const langMenuRef = React.useRef<HTMLDivElement>(null);
  const t = translations[lang];
  const langFont = getLangFontClass(lang);
  const currentLangOption = getLanguageOption(lang);

  // listen to page scroll for compact header on both desktop and mobile
  React.useEffect(() =>
  {
    const handleScroll = () =>
    {
      const y = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
      setScrolled(y > 8);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  React.useEffect(() =>
  {
    if (!langMenuOpen)
      return;
    const handlePointerDown = (e: PointerEvent) =>
    {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node))
        setLangMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) =>
    {
      if (e.key === "Escape")
        setLangMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () =>
    {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [langMenuOpen]);

  const handleLang = (newLang: Language) =>
  {
    playHapticSound('click');
    setLangMenuOpen(false);
    if (newLang !== lang)
      onLanguageChange(newLang);
  };

  const handleOpenSubmit = () =>
  {
    onOpenSubmit();
    playHapticSound('click');
  };

  const handleOpenInfo = () =>
  {
    onOpenInfo();
    playHapticSound('click');
  };

  return (
    <header className={`sticky top-0 z-40 w-full transition-all duration-300 pt-[env(safe-area-inset-top,0px)] ${scrolled ? 'bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border-b border-zinc-200/90 dark:border-zinc-800/90 shadow-md shadow-zinc-950/5 dark:shadow-black/50' : 'bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md border-b border-zinc-200/40 dark:border-zinc-800/40'}`}>
      <div className={`max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 transition-all duration-300 ${scrolled ? 'h-[52px] sm:h-[56px]' : 'h-16 sm:h-[72px]'}`}>
        {/* Brand / Logo */}
        <motion.div
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex items-center gap-2 sm:gap-3 select-none min-w-0"
        >
          <motion.div
            whileHover={{ rotate: 14, scale: 1.08 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className={`flex items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm transition-all duration-300 cursor-pointer flex-shrink-0 ${
              scrolled ? "w-7 h-7 sm:w-8 sm:h-8" : "w-8 h-8 sm:w-10 sm:h-10"
            }`}
          >
            <KeyRound className={`transition-all duration-300 ${scrolled ? "w-3.5 h-3.5 sm:w-4 sm:h-4" : "w-4 h-4 sm:w-5 sm:h-5"}`} />
          </motion.div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`font-bold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap truncate transition-colors duration-200 ${scrolled ? "text-sm sm:text-base" : "text-sm sm:text-lg"} ${lang === 'ar' ? (scrolled ? 'font-arabic text-base sm:text-lg' : 'font-arabic text-base sm:text-xl') : langFont}`}>
                {t.siteTitle}
              </span>
            </div>
            <p className={`text-[11px] text-zinc-500 dark:text-zinc-400 hidden sm:block whitespace-nowrap transition-all duration-300 ${scrolled ? 'opacity-0 max-h-0 -translate-y-1 overflow-hidden pointer-events-none' : 'opacity-100 max-h-4 translate-y-0'} ${langFont}`}>
              {t.siteSubtitle}
            </p>
          </div>
        </motion.div>

        {/* Action Controls */}
        <motion.div
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2.5 flex-shrink-0"
        >
          {/* Theme Switcher (Light / Dark) */}
          <ThemeToggle lang={lang} />

          {/* Compact 4-Language Switcher Dropdown */}
          <div className="relative" ref={langMenuRef}>
            <motion.button
              type="button"
              onClick={() => {
                playHapticSound('click');
                setLangMenuOpen((prev) => !prev);
              }}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              aria-haspopup="listbox"
              aria-expanded={langMenuOpen}
              aria-label={t.nav.switchLanguage}
              className={`flex items-center gap-1 min-[360px]:gap-1.5 h-8 sm:h-9 px-1.5 min-[360px]:px-2 sm:px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-medium shadow-sm transition-colors cursor-pointer touch-manipulation ${langFont}`}
            >
              <Globe className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0 transition-transform duration-200 ${langMenuOpen ? 'scale-110 rotate-12' : ''}`} />
              <span className="leading-none whitespace-nowrap">{currentLangOption.shortLabel}</span>
              <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 transition-transform duration-200 ${langMenuOpen ? 'rotate-180' : ''}`} />
            </motion.button>

            <AnimatePresence>
              {langMenuOpen && (
                <motion.div
                  role="listbox"
                  aria-label={t.nav.switchLanguage}
                  initial={{ opacity: 0, y: -4, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.94 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute right-0 rtl:right-auto rtl:left-0 origin-top-right rtl:origin-top-left mt-2 w-44 p-1.5 rounded-2xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-zinc-200 dark:border-zinc-800 shadow-xl shadow-zinc-950/10 dark:shadow-black/50 z-50"
                >
                  {SUPPORTED_LANGUAGES.map((opt) =>
                  {
                    const isSelected = opt.code === lang;
                    const optFont = getLangFontClass(opt.code);
                    return (
                      <motion.a
                        key={opt.code}
                        href={pathForLanguage(opt.code)}
                        hrefLang={opt.code}
                        role="option"
                        aria-selected={isSelected}
                        dir={opt.dir}
                        whileTap={{ scale: 0.98 }}
                        onClick={(e) =>
                        {
                          e.preventDefault();
                          handleLang(opt.code);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${optFont} ${
                          isSelected
                            ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold"
                            : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80"
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span className="inline-flex items-center justify-center min-w-[24px] px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono text-zinc-600 dark:text-zinc-300">
                            {opt.code.toUpperCase()}
                          </span>
                          <span className="truncate leading-[1.4]">{opt.nativeName}</span>
                        </span>
                        {isSelected && (
                          <motion.span
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: "spring", stiffness: 500, damping: 25 }}
                            className="flex-shrink-0"
                          >
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          </motion.span>
                        )}
                      </motion.a>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Share Your Key Button with Apple-style corner (i) button */}
          <div className="relative inline-flex items-center">
            <motion.button
              onClick={handleOpenSubmit}
              whileHover={{ scale: 1.03, y: -0.5 }}
              whileTap={{ scale: 0.96 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              aria-label={t.shareCodeBtn}
              className="group flex items-center justify-center gap-1.5 p-2 sm:px-4 sm:py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs sm:text-sm transition-colors duration-150 shadow-sm shadow-emerald-600/20 hover:shadow-emerald-600/35 touch-manipulation cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5] group-hover:rotate-90 transition-transform duration-300" />
              <span className={`hidden sm:inline ${langFont} ${lang === 'ar' ? 'text-sm' : ''}`}>{t.shareCodeBtn}</span>
            </motion.button>

            {/* Apple-style single circle (i) button overlapping the top-right corner */}
            <div className="absolute -top-1 -right-1 sm:-top-1.5 sm:-right-1.5 rtl:-left-1 rtl:right-auto sm:rtl:-left-1.5 sm:rtl:right-auto z-20">
              <Tooltip
                content={t.hook.title}
                position="bottom"
                align="end"
                dotColor="emerald"
              >
                <motion.button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenInfo();
                  }}
                  whileHover={{ scale: 1.15 }}
                  whileTap={{ scale: 0.9 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  aria-label={t.hook.infoButtonAria}
                  className="w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-full bg-emerald-950 hover:bg-emerald-900 text-emerald-200 hover:text-white border border-emerald-400/50 shadow-md flex items-center justify-center transition-colors cursor-pointer"
                >
                  <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3" viewBox="0 0 12 12" fill="currentColor">
                    <circle cx="6" cy="2.5" r="1.1" />
                    <path d="M5 5h1.6v4.2H7.6v.8H4.4v-.8h1.2V5.8H5V5z" />
                  </svg>
                </motion.button>
              </Tooltip>
            </div>
          </div>
        </motion.div>
      </div>
    </header>
  );
};

export const Header = React.memo(HeaderComponent);
Header.displayName = "Header";
