"use client";

import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, HelpCircle, Sparkles } from "lucide-react";
import { Language } from "@/lib/types";
import { translations } from "@/lib/translations";
import { getLangFontClass } from "@/lib/i18n";
import { playHapticSound } from "@/lib/audio";

interface SeoGuideProps {
  lang: Language;
  onOpenSubmit?: () => void;
}

export const SeoGuide: React.FC<SeoGuideProps> = ({ lang }) => {
  const g = translations[lang].seoGuide;
  const langFont = getLangFontClass(lang);
  const shouldReduceMotion = useReducedMotion();
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const toggleFaq = (index: number) => {
    playHapticSound("click");
    setOpenFaq(prev => (prev === index ? null : index));
  };

  return (
    <section
      aria-label={g.sectionAria}
      className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 mt-6 border-t border-zinc-200/60 dark:border-zinc-800/60"
    >
      {/* Semantic H2 Heading */}
      <div className="text-center max-w-3xl mx-auto mb-10">
        <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold tracking-wider mb-3 border border-emerald-500/20 ${lang === "en" || lang === "id" ? "uppercase" : langFont}`}>
          <Sparkles className="w-3.5 h-3.5" />
          <span>{g.badge}</span>
        </div>
        <h2 className={`text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white tracking-tight ${langFont}`}>
          {g.title}
        </h2>
        <p className={`mt-2 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed ${langFont}`}>
          {g.subtitle}
        </p>
      </div>

      {/* 3 Step Pillar Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
        <article className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 shadow-sm transition-all hover:border-emerald-500/40">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-base mb-4 border border-emerald-500/20">
            1
          </div>
          <h3 className={`text-base font-bold text-zinc-900 dark:text-zinc-100 mb-2 ${langFont}`}>
            {g.steps[0].title}
          </h3>
          <p className={`text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed ${langFont}`}>
            {g.steps[0].desc}
          </p>
        </article>

        <article className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 shadow-sm transition-all hover:border-emerald-500/40">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-base mb-4 border border-amber-500/20">
            2
          </div>
          <h3 className={`text-base font-bold text-zinc-900 dark:text-zinc-100 mb-2 ${langFont}`}>
            {g.steps[1].title}
          </h3>
          <p className={`text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed ${langFont}`}>
            {g.steps[1].desc}
          </p>
        </article>

        <article className="p-5 rounded-2xl bg-white dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 shadow-sm transition-all hover:border-emerald-500/40">
          <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center font-bold text-base mb-4 border border-teal-500/20">
            3
          </div>
          <h3 className={`text-base font-bold text-zinc-900 dark:text-zinc-100 mb-2 ${langFont}`}>
            {g.steps[2].title}
          </h3>
          <p className={`text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed ${langFont}`}>
            {g.steps[2].desc}
          </p>
        </article>
      </div>

      {/* Accordion FAQ for Structured Data matching */}
      <div className="max-w-3xl mx-auto">
        <h3 className={`text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 mb-4 flex items-center gap-2 ${langFont}`}>
          <HelpCircle className="w-5 h-5 text-emerald-500 flex-shrink-0" />
          <span>{g.faqHeading}</span>
        </h3>

        <div className="space-y-3">
          {g.faqs.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-900/40 overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  className="w-full flex items-center justify-between gap-3 p-4 text-start text-sm font-semibold text-zinc-900 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                  aria-expanded={isOpen}
                >
                  <span className={`${langFont} ${lang === "ar" ? "text-base" : ""}`}>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform duration-200 flex-shrink-0 ${isOpen ? "rotate-180 text-emerald-500" : ""}`} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={shouldReduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={shouldReduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      transition={{ duration: shouldReduceMotion ? 0.1 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 pt-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800/40">
                        <p className={langFont}>{item.a}</p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
