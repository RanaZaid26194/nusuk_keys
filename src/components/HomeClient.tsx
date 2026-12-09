"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { MotionConfig, motion } from "framer-motion";
import { Plus } from "lucide-react";
import { ChallengeKey, FilterTab, Language, Stats, SortOption } from "@/lib/types";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { KeyGrid } from "@/components/KeyGrid";
import { SubmitModal } from "@/components/SubmitModal";
import { InfoModal } from "@/components/InfoModal";
import { ReportModal } from "@/components/ReportModal";
import { Footer } from "@/components/Footer";
import { BackToTop } from "@/components/BackToTop";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { FeedbackDock } from "@/components/FeedbackDock";
import { SeoGuide } from "@/components/SeoGuide";
import { INITIAL_DEMO_KEYS } from "@/lib/demoKeys";
import { calculateSuccessRate } from "@/lib/utils";
import { getKeyStatus } from "@/lib/keyStatus";
import { loadUsedKeys, markUsed, unmarkUsed, clearUsedKeys, normalizeCode, STORAGE_KEY_USED } from "@/lib/usedKeys";
import { isValidKey, normalizeNumerals } from "@/lib/keyFormat";
import { translations } from "@/lib/translations";
import { isValidLanguage, isRtlLanguage, getLangFontClass, detectBrowserLanguage } from "@/lib/i18n";
import { pathForLanguage } from "@/lib/seo";
import { trackKeyCopy, trackKeyVote, trackKeySubmit, trackLanguageSwitch } from "@/lib/analytics";
import { playHapticSound } from "@/lib/audio";
import { safeGet, safeSet, safeRemove } from "@/lib/safeStorage";

const LOCAL_STORAGE_KEYS = "nusuk_keys_data_v1";
const LOCAL_STORAGE_CACHE = "nusuk_keys_cache_v3";
const LOCAL_STORAGE_STATS_CACHE = "nusuk_stats_cache_v1";
const LOCAL_STORAGE_USED_OBJECTS = "nusuk_used_objects_v1";
const LOCAL_STORAGE_VOTES = "nusuk_user_votes_v1";
const LOCAL_STORAGE_LANG = "nusuk_keys_lang_v1";
const LOCAL_STORAGE_COPY_COUNTED = "nusuk_copy_counted_v1";
const LOCAL_STORAGE_STAGED_FEEDBACK = "nusuk_staged_feedback_v1";
const LOCAL_STORAGE_STAGED_LEFT = "nusuk_staged_left_v1";
const COPY_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h soft anti-spam cooldown
const MAX_COPY_COUNTED_ENTRIES = 2000;
const PENDING_ACTION_TTL_MS = 15000; // 15s safety ttl for in-flight api call
const HIDDEN_RELOAD_MIN_MS = 5 * 60 * 1000; // 5 mins away before re-fetching
const LOAD_KEYS_THROTTLE_MS = 30 * 1000; // max once per 30s from visibility
const LOCAL_KEEP_MS = 10 * 60 * 1000; // 10 mins keep time for local submissions
const PAGE_SIZE = 24;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// keep the first occurrence of each id
const dedupeById = <T extends { id: string }>(list: T[]): T[] =>
{
  const seen = new Set<string>();
  const result: T[] = [];
  for (let i = 0; i < list.length; i++)
  {
    const item = list[i];
    if (!item?.id || seen.has(item.id))
      continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
};

export default function HomeClient({ initialLang }: { initialLang: Language })
{
  const [lang, setLang] = useState<Language>(initialLang);
  const [keys, setKeys] = useState<ChallengeKey[]>([]);
  const [usedKeysList, setUsedKeysList] = useState<ChallengeKey[]>([]);
  const [serverStats, setServerStats] = useState<Stats | null>(null);
  const [isConnectedToApi, setIsConnectedToApi] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [totalMatchingCount, setTotalMatchingCount] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isCapped, setIsCapped] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeTab, setActiveTab] = useState<FilterTab>("latest");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [isMounted, setIsMounted] = useState(false);
  const [isLanguageFlipping, setIsLanguageFlipping] = useState(false);

  // Floating feedback dock state & confirmed-use tracking
  const [activeFeedbackKey, setActiveFeedbackKey] = useState<{ id: string; code: string } | null>(null);
  const stagedKeyRef = useRef<{ id: string; code: string; stagedAt: number } | null>(null);
  const hasLeftSinceStagedRef = useRef(false);

  // in-flight action tracker and visibility reload timestamps
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const locallyAddedRef = useRef<Map<string, number>>(new Map());
  const hiddenAtRef = useRef<number | null>(null);
  const lastLoadedAtRef = useRef<number>(0);
  const keysRef = useRef<ChallengeKey[]>(keys);
  const nextOffsetRef = useRef<number>(0);
  const isConnectedRef = useRef<boolean>(true);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const langTimer1Ref = useRef<NodeJS.Timeout | null>(null);
  const langTimer2Ref = useRef<NodeJS.Timeout | null>(null);

  useEffect(() =>
  {
    keysRef.current = keys;
  }, [keys]);

  useEffect(() =>
  {
    isConnectedRef.current = isConnectedToApi;
  }, [isConnectedToApi]);

  useEffect(() =>
  {
    const trimmed = searchQuery.trim();
    if (!trimmed)
    {
      setDebouncedSearch("");
      return;
    }
    const timer = setTimeout(() =>
    {
      setDebouncedSearch(trimmed);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() =>
  {
    return () =>
    {
      if (langTimer1Ref.current)
        clearTimeout(langTimer1Ref.current);
      if (langTimer2Ref.current)
        clearTimeout(langTimer2Ref.current);
    };
  }, []);

  const handleOpenSubmitModal = useCallback(() =>
  {
    if (typeof window !== "undefined")
      window.dispatchEvent(new CustomEvent("open-submit-modal"));
  }, []);

  const handleOpenInfoModal = useCallback(() =>
  {
    if (typeof window !== "undefined")
      window.dispatchEvent(new CustomEvent("open-info-modal"));
  }, []);

  // local history for used keys
  const [usedMap, setUsedMap] = useState<Record<string, number>>({});
  const [usedSnapshot, setUsedSnapshot] = useState<Set<string>>(new Set());
  const [shouldPulseUsedBadge, setShouldPulseUsedBadge] = useState(false);

  // snapshot refresh and badge pulse
  const refreshUsedSnapshot = useCallback((targetTab?: FilterTab) =>
  {
    const currentTab = targetTab || activeTab;
    const currentMap = loadUsedKeys();
    setUsedMap(currentMap);
    const nextCodes = new Set(Object.keys(currentMap).map(c => normalizeCode(c)));

    setUsedSnapshot((prevSnapshot) =>
    {
      let hasLeavingKey = false;
      if (currentTab !== "used" && currentTab !== "verified")
      {
        const currentCodes = Object.keys(currentMap);
        for (let i = 0; i < currentCodes.length; i++)
        {
          const code = normalizeCode(currentCodes[i]);
          if (!prevSnapshot.has(code))
          {
            hasLeavingKey = true;
            break;
          }
        }
      }

      if (hasLeavingKey)
      {
        setShouldPulseUsedBadge(true);
        setTimeout(() =>
        {
          setShouldPulseUsedBadge(false);
        }, 800);
      }

      return nextCodes;
    });
  }, [activeTab]);

  // load user votes from localstorage
  const getUserVotes = useCallback((): Record<string, "UP" | "DOWN"> =>
  {
    const saved = safeGet(LOCAL_STORAGE_VOTES);
    if (!saved)
      return {};
    try
    {
      return JSON.parse(saved);
    }
    catch
    {
      return {};
    }
  }, []);

  // merge incoming server keys into local state
  const mergeIncoming = useCallback((prev: ChallengeKey[], incomingList: any[], complete: boolean = false) =>
  {
    const currentVotes = getUserVotes();
    const incomingIds = new Set(incomingList.map((d: any) => d.id));
    const now = Date.now();

    // drop ghost keys unless pending or added recently
    const localOnly = prev.filter((k) =>
    {
      if (incomingIds.has(k.id))
        return false;
      if (!complete)
        return true;
      if (pendingIdsRef.current.has(k.id))
        return true;
      const addedAt = locallyAddedRef.current.get(k.id);
      if (addedAt !== undefined && now - addedAt < LOCAL_KEEP_MS)
        return true;
      return false;
    });

    const prevMap = new Map(prev.map((p) => [p.id, p]));

    const merged = incomingList.map((d: any) =>
    {
      const existing = prevMap.get(d.id);
      const isPending = pendingIdsRef.current.has(d.id);
      return {
        ...d,
        userVoted: existing?.userVoted ?? currentVotes[d.id] ?? null,
        copies_count: isPending && existing ? existing.copies_count : (d.copies_count ?? 0),
        upvotes: isPending && existing ? existing.upvotes : (d.upvotes ?? 0),
        downvotes: isPending && existing ? existing.downvotes : (d.downvotes ?? 0),
      };
    });

    return dedupeById([...localOnly, ...merged]);
  }, [getUserVotes]);

  // Fetch aggregate Hero stats via server proxy
  const loadStats = useCallback(async () =>
  {
    try
    {
      const res = await fetch("/api/stats", { method: "GET" });
      if (!res.ok)
        return;
      const data = await res.json();
      if (typeof data?.configured === "boolean")
        setIsConnectedToApi(data.configured);
      if (data?.stats)
      {
        setServerStats(data.stats);
        if (data.configured)
          safeSet(LOCAL_STORAGE_STATS_CACHE, JSON.stringify(data.stats));
      }
    }
    catch (err)
    {
      console.warn("Stats fetch warning:", err);
    }
  }, []);

  // Keep local used key objects cache fresh so "Used by Me" renders instantly
  const rememberUsedKey = useCallback((item?: ChallengeKey | null) =>
  {
    if (!item?.id || !item?.code)
      return;
    setUsedKeysList((prev) =>
    {
      const merged = dedupeById([item, ...prev]).slice(0, 200);
      safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(merged));
      return merged;
    });
  }, []);

  // Sync full details for keys marked as used in localStorage
  const syncUsedKeys = useCallback(async () =>
  {
    const currentUsed = loadUsedKeys();
    const codes = Object.keys(currentUsed).slice(0, 100);
    const userVotes = getUserVotes();

    if (codes.length === 0)
    {
      setUsedKeysList([]);
      return;
    }

    try
    {
      const res = await fetch("/api/keys/used", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codes }),
      });
      if (!res.ok)
        return;
      const data = await res.json();
      if (typeof data?.configured === "boolean")
        setIsConnectedToApi(data.configured);
      if (Array.isArray(data?.items))
      {
        setUsedKeysList((prev) =>
        {
          const merged = mergeIncoming(prev, data.items, true).map((k) => ({
            ...k,
            userVoted: k.userVoted ?? userVotes[k.id] ?? null,
          }));
          safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(merged));
          return merged;
        });
      }
    }
    catch (err)
    {
      console.warn("Used keys sync warning:", err);
    }
  }, [getUserVotes, mergeIncoming]);

  // Fetch paginated keys via Next.js server API proxy
  const loadKeys = useCallback(async (opts?: {
    reset?: boolean;
    offsetOverride?: number;
    tabOverride?: FilterTab;
    sortOverride?: SortOption;
    queryOverride?: string;
  }) =>
  {
    const reset = opts?.reset !== false;
    const targetTab = opts?.tabOverride ?? activeTab;
    const targetSort = opts?.sortOverride ?? sortBy;
    const targetQuery = opts?.queryOverride !== undefined ? opts.queryOverride : debouncedSearch;

    if (targetTab === "used")
    {
      lastLoadedAtRef.current = Date.now();
      await syncUsedKeys();
      setIsLoading(false);
      return;
    }

    lastLoadedAtRef.current = Date.now();
    const userVotes = getUserVotes();
    const startOffset = reset ? 0 : (opts?.offsetOverride ?? nextOffsetRef.current);

    if (reset && activeFetchAbortRef.current)
      activeFetchAbortRef.current.abort();

    const controller = new AbortController();
    if (reset)
      activeFetchAbortRef.current = controller;

    if (reset)
      setIsLoading(keysRef.current.length === 0);
    else
      setIsLoadingMore(true);

    try
    {
      const params = new URLSearchParams({
        tab: targetTab,
        sort: targetSort,
        limit: String(PAGE_SIZE),
        offset: String(startOffset),
      });
      if (targetQuery.trim())
        params.set("q", targetQuery.trim());

      const res = await fetch(`/api/keys?${params.toString()}`, {
        method: "GET",
        signal: controller.signal,
      });

      if (!res.ok)
      {
        if (res.status === 429 || res.status === 403)
        {
          // Preserve existing real keys rather than reverting to offline demo keys on rate-limit
          return;
        }
        throw new Error(`API status ${res.status}`);
      }

      const payload = await res.json();
      const configured = Boolean(payload?.configured);
      isConnectedRef.current = configured;
      setIsConnectedToApi(configured);

      let collected: ChallengeKey[] = Array.isArray(payload?.items) ? payload.items : [];
      let currentHasMore = Boolean(payload?.hasMore);
      let currentCapped = Boolean(payload?.capped);
      let currentNextOffset = Number(payload?.nextOffset ?? startOffset + collected.length);
      const totalCount = Number(payload?.totalCount ?? collected.length);

      // If reset on a standard tab and user already used many top keys, quietly top up once or twice so the grid stays populated
      if (reset && configured && !targetQuery.trim() && targetTab !== "verified")
      {
        const currentUsedSnap = new Set(Object.keys(loadUsedKeys()).map(c => normalizeCode(c)));
        let unusedCount = collected.filter(k => k?.code && !currentUsedSnap.has(normalizeCode(k.code))).length;
        let hops = 0;

        while (unusedCount < 16 && currentHasMore && hops < 2)
        {
          hops++;
          const topUpParams = new URLSearchParams({
            tab: targetTab,
            sort: targetSort,
            limit: String(PAGE_SIZE),
            offset: String(currentNextOffset),
          });
          const topRes = await fetch(`/api/keys?${topUpParams.toString()}`, {
            method: "GET",
            signal: controller.signal,
          });
          if (!topRes.ok)
            break;
          const topData = await topRes.json();
          const moreItems: ChallengeKey[] = Array.isArray(topData?.items) ? topData.items : [];
          if (moreItems.length === 0)
          {
            currentHasMore = false;
            break;
          }
          collected = dedupeById([...collected, ...moreItems]);
          currentHasMore = Boolean(topData?.hasMore);
          currentCapped = Boolean(topData?.capped);
          currentNextOffset = Number(topData?.nextOffset ?? currentNextOffset + moreItems.length);
          unusedCount = collected.filter(k => k?.code && !currentUsedSnap.has(normalizeCode(k.code))).length;
        }
      }

      if (configured)
      {
        setKeys((prev) =>
        {
          const baseList = reset ? [] : prev;
          const merged = mergeIncoming(baseList, collected, false);
          if (reset && targetTab === "latest" && targetSort === "newest" && !targetQuery.trim())
            safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(merged.slice(0, PAGE_SIZE)));
          return merged;
        });
        setTotalMatchingCount(totalCount);
        setHasMore(currentHasMore);
        setIsCapped(currentCapped);
        nextOffsetRef.current = currentNextOffset;
        setIsLoading(false);
        setIsLoadingMore(false);
        return;
      }
    }
    catch (err: any)
    {
      if (err?.name === "AbortError")
        return;
      console.warn("API keys fetch failed, falling back to local store:", err);
    }
    finally
    {
      if (reset)
        setIsLoading(false);
      setIsLoadingMore(false);
    }

    // local / offline fallback
    const saved = safeGet(LOCAL_STORAGE_CACHE) || safeGet(LOCAL_STORAGE_KEYS);
    if (saved)
    {
      try
      {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0)
        {
          const mapped = parsed.map((k: any) => ({ ...k, userVoted: userVotes[k?.id] || null }));
          const deduped = dedupeById(mapped);
          setKeys(deduped);
          setTotalMatchingCount(deduped.length);
          setHasMore(false);
          setIsLoading(false);
          return;
        }
      }
      catch {}
    }

    // Default demo seed
    const demo = dedupeById(INITIAL_DEMO_KEYS.map(k => ({ ...k, userVoted: userVotes[k.id] || null })));
    setKeys(demo);
    setTotalMatchingCount(demo.length);
    setHasMore(false);
    setIsLoading(false);
  }, [activeTab, sortBy, debouncedSearch, getUserVotes, mergeIncoming, syncUsedKeys]);

  // load used keys after mount & attach tab sync listeners
  useEffect(() =>
  {
    const initialMap = loadUsedKeys();
    setUsedMap(initialMap);
    setUsedSnapshot(new Set(Object.keys(initialMap).map(c => normalizeCode(c))));

    const handleStorage = (e: StorageEvent) =>
    {
      if (e.key === STORAGE_KEY_USED)
      {
        const updatedMap = loadUsedKeys();
        setUsedMap(updatedMap);
        setUsedSnapshot(new Set(Object.keys(updatedMap).map(c => normalizeCode(c))));
      }
    };

    const handleAppLeave = () =>
    {
      hiddenAtRef.current = Date.now();
      let staged = stagedKeyRef.current;
      if (!staged)
      {
        try
        {
          const raw = safeGet(LOCAL_STORAGE_STAGED_FEEDBACK);
          if (raw)
            staged = JSON.parse(raw);
        }
        catch {}
      }

      if (staged)
      {
        hasLeftSinceStagedRef.current = true;
        safeSet(LOCAL_STORAGE_STAGED_LEFT, "true");
        const nextUsed = markUsed(staged.code);
        setUsedMap(nextUsed);
      }
    };

    const handleAppReturn = () =>
    {
      refreshUsedSnapshot();

      let staged = stagedKeyRef.current;

      if (!staged)
      {
        try
        {
          const raw = safeGet(LOCAL_STORAGE_STAGED_FEEDBACK);
          if (raw)
            staged = JSON.parse(raw);
        }
        catch {}
      }

      if (staged)
      {
        const now = Date.now();
        if (now - (staged.stagedAt || 0) < 30 * 60 * 1000)
        {
          setActiveFeedbackKey({ id: staged.id, code: staged.code });
        }
        stagedKeyRef.current = null;
        hasLeftSinceStagedRef.current = false;
        safeRemove(LOCAL_STORAGE_STAGED_FEEDBACK);
        safeRemove(LOCAL_STORAGE_STAGED_LEFT);
      }

      const now = Date.now();
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;

      const wasHiddenLongEnough = hiddenAt !== null && now - hiddenAt >= HIDDEN_RELOAD_MIN_MS;
      const isThrottled = now - lastLoadedAtRef.current < LOAD_KEYS_THROTTLE_MS;

      if (wasHiddenLongEnough && !isThrottled)
      {
        lastLoadedAtRef.current = now;
        loadStats();
        loadKeys({ reset: true });
      }
    };

    const onVisibilityChange = () =>
    {
      if (document.visibilityState === "hidden")
        handleAppLeave();
      else if (document.visibilityState === "visible")
        handleAppReturn();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", handleAppReturn);
    window.addEventListener("pageshow", handleAppReturn);
    window.addEventListener("pagehide", handleAppLeave);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () =>
    {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleAppReturn);
      window.removeEventListener("pageshow", handleAppReturn);
      window.removeEventListener("pagehide", handleAppLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshUsedSnapshot, loadKeys, loadStats, getUserVotes]);

  // handle tab change with snapshot refresh
  const handleTabChange = (tab: FilterTab) =>
  {
    setActiveTab(tab);
    if (tab === "popular")
      setSortBy("copies");
    else if (tab === "latest")
      setSortBy("newest");
    refreshUsedSnapshot(tab);
  };

  // Post-mount hydration sync: restores local cache & saved language safely without SSR mismatch
  useEffect(() =>
  {
    setIsMounted(true);

    const cached = safeGet(LOCAL_STORAGE_CACHE);
    if (cached)
    {
      try
      {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0)
        {
          setKeys(dedupeById(parsed));
          setIsLoading(false);
        }
      }
      catch {}
    }

    const cachedStats = safeGet(LOCAL_STORAGE_STATS_CACHE);
    if (cachedStats)
    {
      try
      {
        const parsedStats = JSON.parse(cachedStats);
        if (parsedStats && typeof parsedStats.totalKeys === "number")
        {
          setServerStats(parsedStats);
          setTotalMatchingCount(parsedStats.totalKeys);
        }
      }
      catch {}
    }

    const cachedUsedObjects = safeGet(LOCAL_STORAGE_USED_OBJECTS);
    if (cachedUsedObjects)
    {
      try
      {
        const parsedUsed = JSON.parse(cachedUsedObjects);
        if (Array.isArray(parsedUsed) && parsedUsed.length > 0)
          setUsedKeysList(dedupeById(parsedUsed));
      }
      catch {}
    }

    // URL locale wins. The /en page may forward a returning visitor (stored choice)
    // or a first-time visitor (browser language) to their localized route.
    const urlLangRaw = typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("lang")?.toLowerCase()
      : null;

    if (isValidLanguage(urlLangRaw) && urlLangRaw !== initialLang)
    {
      safeSet(LOCAL_STORAGE_LANG, urlLangRaw);
      window.location.replace(pathForLanguage(urlLangRaw));
      return;
    }

    if (initialLang === "en")
    {
      const savedLang = safeGet(LOCAL_STORAGE_LANG);
      const preferred = isValidLanguage(savedLang) ? savedLang : detectBrowserLanguage();
      if (preferred !== "en")
      {
        safeSet(LOCAL_STORAGE_LANG, preferred);
        window.location.replace(pathForLanguage(preferred));
        return;
      }
    }
    else
    {
      safeSet(LOCAL_STORAGE_LANG, initialLang);
    }

    document.documentElement.setAttribute("dir", isRtlLanguage(initialLang) ? "rtl" : "ltr");
    document.documentElement.setAttribute("lang", initialLang);

    // Restore feedback dock if user returned from Nusuk after mobile browser page reload
    try
    {
      const rawStaged = safeGet(LOCAL_STORAGE_STAGED_FEEDBACK);
      if (rawStaged)
      {
        const staged = JSON.parse(rawStaged);
        const now = Date.now();
        if (staged?.id && staged?.code && now - (staged.stagedAt || 0) < 30 * 60 * 1000)
        {
          setActiveFeedbackKey({ id: staged.id, code: staged.code });
        }
        safeRemove(LOCAL_STORAGE_STAGED_FEEDBACK);
        safeRemove(LOCAL_STORAGE_STAGED_LEFT);
      }
    }
    catch {}
  }, [getUserVotes, initialLang]);

  // Keep the address bar/share link on the active locale route without a navigation
  const syncLocaleToUrl = useCallback((next: Language) =>
  {
    if (typeof window === "undefined")
      return;
    window.history.replaceState(null, "", pathForLanguage(next));
    document.title = translations[next].meta.title;
  }, []);

  // Instant swap for same-direction switches (EN/ID/BN), 120ms crossfade only across LTR <-> RTL
  const handleLanguageChange = (newLang: Language) =>
  {
    if (newLang === lang)
      return;

    trackLanguageSwitch(lang, newLang);

    if (langTimer1Ref.current)
      clearTimeout(langTimer1Ref.current);
    if (langTimer2Ref.current)
      clearTimeout(langTimer2Ref.current);

    const dirChanges = isRtlLanguage(newLang) !== isRtlLanguage(lang);

    if (!dirChanges)
    {
      setIsLanguageFlipping(false);
      setLang(newLang);
      safeSet(LOCAL_STORAGE_LANG, newLang);
      if (typeof document !== "undefined")
      {
        document.documentElement.setAttribute("dir", isRtlLanguage(newLang) ? "rtl" : "ltr");
        document.documentElement.setAttribute("lang", newLang);
      }
      syncLocaleToUrl(newLang);
      return;
    }

    setIsLanguageFlipping(true);
    langTimer1Ref.current = setTimeout(() =>
    {
      try
      {
        setLang(newLang);
        safeSet(LOCAL_STORAGE_LANG, newLang);
        if (typeof document !== "undefined")
        {
          document.documentElement.setAttribute("dir", isRtlLanguage(newLang) ? "rtl" : "ltr");
          document.documentElement.setAttribute("lang", newLang);
        }
        syncLocaleToUrl(newLang);
      }
      finally
      {
        langTimer2Ref.current = setTimeout(() =>
        {
          setIsLanguageFlipping(false);
        }, 40);
      }
    }, 120);
  };

  // Fetch fresh stats & sync any locally marked used keys on mount, and quietly poll stats while visible
  useEffect(() =>
  {
    loadStats();
    if (Object.keys(loadUsedKeys()).length > 0)
      void syncUsedKeys();
    const interval = setInterval(() =>
    {
      if (typeof document !== "undefined" && document.visibilityState === "visible")
        loadStats();
    }, 60000);
    return () => clearInterval(interval);
  }, [loadStats, syncUsedKeys]);

  // Fetch paginated keys when tab, sort, or search changes
  useEffect(() =>
  {
    loadKeys({ reset: true });
  }, [loadKeys]);

  // Load next page of keys via server proxy
  const handleLoadMore = useCallback(() =>
  {
    if (!hasMore || isLoadingMore)
      return;
    loadKeys({ reset: false });
  }, [hasMore, isLoadingMore, loadKeys]);

  // save to localstorage when offline
  const persistOfflineKeys = (updated: ChallengeKey[]) =>
  {
    if (!isConnectedRef.current)
      safeSet(LOCAL_STORAGE_KEYS, JSON.stringify(updated));
  };

  // Upvote / Downvote Handler with optimistic update and rollback on failure
  const handleVote = useCallback(async (keyId: string, type: 'UP' | 'DOWN', codeParam?: string) =>
  {
    // Dismiss feedback dock if voting directly on a card or via the dock
    setActiveFeedbackKey((prev) => (prev?.id === keyId ? null : prev));
    if (stagedKeyRef.current?.id === keyId)
    {
      stagedKeyRef.current = null;
      hasLeftSinceStagedRef.current = false;
    }
    safeRemove(LOCAL_STORAGE_STAGED_FEEDBACK);
    safeRemove(LOCAL_STORAGE_STAGED_LEFT);

    const userVotes = getUserVotes();
    if (userVotes[keyId])
      return; // Already voted

    userVotes[keyId] = type;
    safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(userVotes));
    trackKeyVote(lang, type);

    let votedCode = codeParam || "";
    if (!votedCode)
    {
      const found = keysRef.current.find(k => k.id === keyId) || usedKeysList.find(k => k.id === keyId);
      if (found?.code)
        votedCode = found.code;
    }

    if (votedCode)
    {
      const nextUsed = markUsed(votedCode);
      setUsedMap(nextUsed);
    }

    // track action in flight with 15s safety ttl
    pendingIdsRef.current.add(keyId);
    const pendingTimer = setTimeout(() =>
    {
      pendingIdsRef.current.delete(keyId);
    }, PENDING_ACTION_TTL_MS);

    const applyVote = (list: ChallengeKey[]) =>
      list.map((k) =>
      {
        if (k.id === keyId)
        {
          return {
            ...k,
            upvotes: type === 'UP' ? k.upvotes + 1 : k.upvotes,
            downvotes: type === 'DOWN' ? k.downvotes + 1 : k.downvotes,
            userVoted: type,
          };
        }
        return k;
      });

    // Optimistic UI update
    setKeys((prevKeys) =>
    {
      const updated = applyVote(prevKeys);
      persistOfflineKeys(updated);
      return updated;
    });
    setUsedKeysList((prev) =>
    {
      const existing = prev.some(k => k.id === keyId)
        ? prev
        : (() => {
            const fromMain = keysRef.current.find(k => k.id === keyId);
            return fromMain ? [fromMain, ...prev] : prev;
          })();
      const updated = applyVote(existing);
      safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(updated));
      return updated;
    });

    // Helper to rollback vote if server request fails
    const rollbackVote = () =>
    {
      const rollbackVotes = getUserVotes();
      delete rollbackVotes[keyId];
      safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(rollbackVotes));
      const revertVote = (list: ChallengeKey[]) =>
        list.map((k) =>
        {
          if (k.id === keyId)
          {
            return {
              ...k,
              upvotes: type === 'UP' ? Math.max(0, k.upvotes - 1) : k.upvotes,
              downvotes: type === 'DOWN' ? Math.max(0, k.downvotes - 1) : k.downvotes,
              userVoted: null,
            };
          }
          return k;
        });

      setKeys((prevKeys) =>
      {
        const rolled = revertVote(prevKeys);
        persistOfflineKeys(rolled);
        return rolled;
      });
      setUsedKeysList((prev) =>
      {
        const rolled = revertVote(prev);
        safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(rolled));
        return rolled;
      });
    };

    // Server already holds an earlier vote from this browser: adopt the
    // authoritative counts instead of reverting to a stale local number
    const reconcileVote = (upvotes: number, downvotes: number) =>
    {
      const applyServer = (list: ChallengeKey[]) =>
        list.map((k) =>
          k.id === keyId ? { ...k, upvotes, downvotes, userVoted: type } : k
        );

      setKeys((prevKeys) =>
      {
        const updated = applyServer(prevKeys);
        persistOfflineKeys(updated);
        return updated;
      });
      setUsedKeysList((prev) =>
      {
        const updated = applyServer(prev);
        safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(updated));
        return updated;
      });
    };

    // Atomic server-side vote casting via API proxy
    if (isConnectedRef.current && UUID_REGEX.test(keyId))
    {
      try
      {
        const res = await fetch("/api/keys/vote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keyId, type }),
        });

        if (res.status === 409)
        {
          const payload = (await res.json().catch(() => null)) as
            | { upvotes?: number; downvotes?: number }
            | null;

          if (payload && typeof payload.upvotes === "number" && typeof payload.downvotes === "number")
            reconcileVote(payload.upvotes, payload.downvotes);
          else
            rollbackVote();
        }
        else if (!res.ok)
        {
          console.error("/api/keys/vote failed:", res.status);
          rollbackVote();
        }
      }
      catch (err)
      {
        console.error("/api/keys/vote exception:", err);
        rollbackVote();
      }
      finally
      {
        clearTimeout(pendingTimer);
        pendingIdsRef.current.delete(keyId);
      }
    }
    else
    {
      clearTimeout(pendingTimer);
      pendingIdsRef.current.delete(keyId);
    }
  }, [getUserVotes, lang, usedKeysList]);

  // Record a key usage/copy with 24h soft anti-spam cooldown per browser
  const recordKeyCopy = useCallback(async (keyId: string, codeParam?: string) =>
  {
    if (!keyId)
      return;

    let targetCode = codeParam || "";
    if (!targetCode)
    {
      const found = keysRef.current.find(k => k.id === keyId);
      if (found?.code)
        targetCode = found.code;
    }

    // Soft anti-spam: count only once per key per 24 hours per browser
    let shouldCount = true;
    const cleanCode = targetCode ? normalizeCode(targetCode) : "";
    if (cleanCode)
    {
      try
      {
        const raw = safeGet(LOCAL_STORAGE_COPY_COUNTED);
        const map: Record<string, number> = raw ? JSON.parse(raw) : {};
        const lastCounted = map[cleanCode];
        const now = Date.now();

        if (lastCounted && now - lastCounted < COPY_COOLDOWN_MS)
          shouldCount = false;
        else
        {
          map[cleanCode] = now;
          const entries = Object.entries(map);
          let finalMap = map;
          if (entries.length > MAX_COPY_COUNTED_ENTRIES)
          {
            entries.sort((a, b) => b[1] - a[1]);
            finalMap = Object.fromEntries(entries.slice(0, MAX_COPY_COUNTED_ENTRIES));
          }
          safeSet(LOCAL_STORAGE_COPY_COUNTED, JSON.stringify(finalMap));
        }
      }
      catch
      {
        // storage disabled or quota exceeded
      }
    }

    if (!shouldCount)
      return;

    // track copy in flight with 15s safety ttl
    pendingIdsRef.current.add(keyId);
    const copyTimer = setTimeout(() =>
    {
      pendingIdsRef.current.delete(keyId);
    }, PENDING_ACTION_TTL_MS);

    const applyCopy = (list: ChallengeKey[]) =>
      list.map((k) => (k.id === keyId ? { ...k, copies_count: (k.copies_count || 0) + 1 } : k));

    // Optimistic UI update
    setKeys((prevKeys) =>
    {
      const updated = applyCopy(prevKeys);
      persistOfflineKeys(updated);
      return updated;
    });
    setUsedKeysList((prev) =>
    {
      const updated = applyCopy(prev);
      safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(updated));
      return updated;
    });
    setServerStats((prev) => (prev ? { ...prev, totalCopies: prev.totalCopies + 1 } : prev));

    // Roll back the optimistic copy when the server rejects it (404/5xx)
    const rollbackCopy = () =>
    {
      const revert = (list: ChallengeKey[]) =>
        list.map((k) =>
          k.id === keyId ? { ...k, copies_count: Math.max(0, (k.copies_count || 0) - 1) } : k
        );

      setKeys((prevKeys) =>
      {
        const reverted = revert(prevKeys);
        persistOfflineKeys(reverted);
        return reverted;
      });
      setUsedKeysList((prev) =>
      {
        const reverted = revert(prev);
        safeSet(LOCAL_STORAGE_USED_OBJECTS, JSON.stringify(reverted));
        return reverted;
      });
      setServerStats((prev) =>
        prev ? { ...prev, totalCopies: Math.max(0, prev.totalCopies - 1) } : prev
      );
    };

    // Atomic server-side counter increment via API proxy
    if (isConnectedRef.current && UUID_REGEX.test(keyId))
    {
      try
      {
        const res = await fetch("/api/keys/copy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keyId }),
        });

        if (!res.ok)
        {
          console.error("/api/keys/copy error:", res.status);
          rollbackCopy();
        }
      }
      catch (err)
      {
        console.error("/api/keys/copy exception:", err);
        rollbackCopy();
      }
      finally
      {
        clearTimeout(copyTimer);
        pendingIdsRef.current.delete(keyId);
      }
    }
    else
    {
      clearTimeout(copyTimer);
      pendingIdsRef.current.delete(keyId);
    }
  }, []);

  // Copy Count Increment with Soft Anti-Spam
  const handleCopy = useCallback(async (keyId: string, codeParam?: string) =>
  {
    let targetCode = codeParam || "";
    if (!targetCode)
    {
      const found = keysRef.current.find(k => k.id === keyId);
      if (found?.code)
        targetCode = found.code;
    }

    // Dismiss old dock immediately if user copies another key
    setActiveFeedbackKey(null);

    // Stage this key: confirmed used and prompted for feedback only when user leaves app
    if (targetCode)
    {
      const staged = {
        id: keyId,
        code: targetCode,
        stagedAt: Date.now(),
      };
      stagedKeyRef.current = staged;
      hasLeftSinceStagedRef.current = false;
      safeSet(LOCAL_STORAGE_STAGED_FEEDBACK, JSON.stringify(staged));
      safeRemove(LOCAL_STORAGE_STAGED_LEFT);
    }

    const matchedKey = keysRef.current.find(k => k.id === keyId);
    if (matchedKey)
      rememberUsedKey(matchedKey);

    trackKeyCopy(lang, "copy");
    await recordKeyCopy(keyId, targetCode);
  }, [lang, recordKeyCopy, rememberUsedKey]);

  // Open in Nusuk stages key for confirmed use, counts toward copies, and triggers feedback upon return
  const handleOpenNusuk = useCallback((code: string, idParam?: string) =>
  {
    setActiveFeedbackKey(null);
    trackKeyCopy(lang, "nusuk_link");

    const found = idParam
      ? keysRef.current.find(k => k.id === idParam)
      : keysRef.current.find(k => k.code && normalizeCode(k.code) === normalizeCode(code));
    const resolvedId = idParam || found?.id;
    const keyId = resolvedId || code;

    const staged = {
      id: keyId,
      code: code,
      stagedAt: Date.now(),
    };
    stagedKeyRef.current = staged;
    hasLeftSinceStagedRef.current = true;
    safeSet(LOCAL_STORAGE_STAGED_FEEDBACK, JSON.stringify(staged));
    safeSet(LOCAL_STORAGE_STAGED_LEFT, "true");
    const nextUsed = markUsed(code);
    setUsedMap(nextUsed);
    if (found)
      rememberUsedKey(found);

    if (resolvedId)
      void recordKeyCopy(resolvedId, code);
  }, [lang, recordKeyCopy, rememberUsedKey]);

  // Mark as unused sends key back to main tabs immediately
  const handleToggleUsed = useCallback((code: string) =>
  {
    setActiveFeedbackKey((prev) => (prev && normalizeCode(prev.code) === normalizeCode(code) ? null : prev));
    if (stagedKeyRef.current && normalizeCode(stagedKeyRef.current.code) === normalizeCode(code))
    {
      stagedKeyRef.current = null;
      hasLeftSinceStagedRef.current = false;
    }
    safeRemove(LOCAL_STORAGE_STAGED_FEEDBACK);
    safeRemove(LOCAL_STORAGE_STAGED_LEFT);
    const nextUsed = unmarkUsed(code);
    setUsedMap(nextUsed);
    const norm = normalizeCode(code);
    setUsedSnapshot((prev) =>
    {
      const next = new Set(prev);
      next.delete(norm);
      return next;
    });
  }, []);

  // Clear all used keys history
  const handleClearUsed = useCallback(() =>
  {
    clearUsedKeys();
    setUsedMap({});
    setUsedSnapshot(new Set());
    setUsedKeysList([]);
    safeRemove(LOCAL_STORAGE_USED_OBJECTS);
  }, []);

  // Submit New Key with strict format check and case-insensitive duplicate rejection
  const handleSubmitKey = async (code: string): Promise<{ success: boolean; error?: string }> =>
  {
    const cleanCode = code.trim();

    // 0. strict format validation first before any duplicate check or network call
    if (!isValidKey(cleanCode))
    {
      trackKeySubmit(lang, "error");
      return {
        success: false,
        error: translations[lang].modal.errorFormat
      };
    }

    // 1. Instant local duplicate rejection (case-insensitive)
    const isLocalDuplicate = keysRef.current.some(k => Boolean(k?.code && k.code.trim().toUpperCase() === cleanCode.toUpperCase()));
    if (isLocalDuplicate)
    {
      trackKeySubmit(lang, "duplicate");
      return {
        success: false,
        error: translations[lang].modal.errorAlreadyActive
      };
    }

    // 2. Server-side duplicate check & insertion via API proxy
    if (isConnectedRef.current)
    {
      try
      {
        const res = await fetch("/api/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: cleanCode }),
        });

        const payload = await res.json().catch(() => ({}));

        if (res.status === 409 || payload?.code === "DUPLICATE")
        {
          trackKeySubmit(lang, "duplicate");
          return {
            success: false,
            error: translations[lang].modal.errorAlreadyInDb
          };
        }

        if (!res.ok)
        {
          if (res.status !== 503)
          {
            trackKeySubmit(lang, "error");
            return {
              success: false,
              error: payload?.error || translations[lang].modal.errorSaveFailed
            };
          }
        }
        else
        {
          const insertedData = payload?.key;
          const newKey: ChallengeKey = {
            id: insertedData?.id || ("key-" + Date.now()),
            code: insertedData?.code || cleanCode,
            upvotes: 1,
            downvotes: 0,
            copies_count: 0,
            is_active: true,
            created_at: insertedData?.created_at || new Date().toISOString(),
            last_verified_at: insertedData?.last_verified_at || new Date().toISOString(),
            userVoted: 'UP',
          };

          locallyAddedRef.current.set(newKey.id, Date.now());
          setKeys((prev) => dedupeById([newKey, ...prev]));
          setTotalMatchingCount((prev) => prev + 1);
          setServerStats((prev) =>
            prev
              ? { ...prev, totalKeys: prev.totalKeys + 1, activeKeys: prev.activeKeys + 1 }
              : prev
          );

          const userVotes = getUserVotes();
          userVotes[newKey.id] = 'UP';
          safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(userVotes));

          trackKeySubmit(lang, "success");
          return { success: true };
        }
      }
      catch (err: any)
      {
        console.error("/api/keys submission exception:", err);
        trackKeySubmit(lang, "error");
        return {
          success: false,
          error: err?.message || translations[lang].modal.errorDbConnection
        };
      }
    }

    // 3. Fallback for offline/local-only mode
    const newKey: ChallengeKey = {
      id: "key-" + Date.now(),
      code: cleanCode,
      upvotes: 1,
      downvotes: 0,
      copies_count: 0,
      is_active: true,
      created_at: new Date().toISOString(),
      last_verified_at: new Date().toISOString(),
      userVoted: 'UP',
    };

    locallyAddedRef.current.set(newKey.id, Date.now());
    setKeys((prev) =>
    {
      const updated = [newKey, ...prev];
      persistOfflineKeys(updated);
      return updated;
    });

    const userVotes = getUserVotes();
    userVotes[newKey.id] = 'UP';
    safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(userVotes));

    trackKeySubmit(lang, "success");
    return { success: true };
  };

  // Filter & Search Logic (used tab + immediate client polish on top of server pagination)
  const filteredKeys = useMemo(() =>
  {
    const hasSearch = searchQuery.trim().length > 0;
    const q = normalizeNumerals(searchQuery.toLowerCase().trim());

    if (activeTab === "used")
    {
      // Combine synced used keys with any in-memory keys matching usedMap
      let list = dedupeById([...usedKeysList, ...keys]).filter(k => Boolean(k?.code && usedMap[normalizeCode(k.code)]));

      if (hasSearch)
        list = list.filter(k => Boolean(k?.code && k.code.toLowerCase().includes(q)));

      if (sortBy === "copies")
        list.sort((a, b) => (b.copies_count || 0) - (a.copies_count || 0) || (b.upvotes || 0) - (a.upvotes || 0));
      else if (sortBy === "rating")
      {
        list.sort((a, b) =>
        {
          const rateA = calculateSuccessRate(a.upvotes, a.downvotes);
          const rateB = calculateSuccessRate(b.upvotes, b.downvotes);
          return rateB - rateA || (b.upvotes || 0) - (a.upvotes || 0);
        });
      }
      else
      {
        list.sort((a, b) =>
        {
          const timeA = (a?.code && usedMap[normalizeCode(a.code)]) || 0;
          const timeB = (b?.code && usedMap[normalizeCode(b.code)]) || 0;
          return timeB - timeA;
        });
      }

      return list;
    }

    let list = [...keys];

    if (isConnectedToApi)
    {
      // Server already handles tab, sort, and debounced search across full DB.
      // Hide previously used keys on standard non-search tabs, and apply instant local filter during debounce window.
      if (!hasSearch && activeTab !== "verified")
        list = list.filter(k => Boolean(k?.code && !usedSnapshot.has(normalizeCode(k.code))));
      else if (hasSearch && searchQuery.trim() !== debouncedSearch)
        list = list.filter(k => Boolean(k?.code && k.code.toLowerCase().includes(q)));

      return list;
    }

    // Offline / demo fallback: full local filter & sort
    if (hasSearch)
      list = list.filter(k => Boolean(k?.code && k.code.toLowerCase().includes(q)));
    else if (activeTab !== "verified")
      list = list.filter(k => Boolean(k?.code && !usedSnapshot.has(normalizeCode(k.code))));

    if (activeTab === "verified")
      list = list.filter(k => getKeyStatus(k) === "verified");

    list.sort((a, b) =>
    {
      if (sortBy === "copies")
      {
        const diff = (b.copies_count || 0) - (a.copies_count || 0);
        if (diff !== 0)
          return diff;
        return (b.upvotes || 0) - (a.upvotes || 0);
      }
      if (sortBy === "rating")
      {
        const rateA = calculateSuccessRate(a.upvotes, a.downvotes);
        const rateB = calculateSuccessRate(b.upvotes, b.downvotes);
        if (rateB !== rateA)
          return rateB - rateA;
        return (b.upvotes || 0) - (a.upvotes || 0);
      }
      const timeA = a?.created_at ? new Date(a.created_at).getTime() || 0 : 0;
      const timeB = b?.created_at ? new Date(b.created_at).getTime() || 0 : 0;
      return timeB - timeA;
    });

    return list;
  }, [keys, usedKeysList, searchQuery, debouncedSearch, isConnectedToApi, activeTab, sortBy, usedMap, usedSnapshot]);

  // Derived counts for used keys
  const usedCount = useMemo(() =>
  {
    return Object.keys(usedMap).length;
  }, [usedMap]);

  const hasUnvotedUsedKeys = useMemo(() =>
  {
    const pool = dedupeById([...usedKeysList, ...keys]);
    return pool.some(k => Boolean(usedMap[normalizeCode(k.code)]) && !k.userVoted);
  }, [keys, usedKeysList, usedMap]);

  // Exact Real-Time Statistics Calculation (backed by /api/stats when connected)
  const stats: Stats = useMemo(() => {
    if (serverStats)
      return serverStats;

    const totalKeys = keys.length;
    const totalCopies = keys.reduce((acc, k) => acc + (k.copies_count || 0), 0);
    const totalUpvotes = keys.reduce((acc, k) => acc + (k.upvotes || 0), 0);
    const totalDownvotes = keys.reduce((acc, k) => acc + (k.downvotes || 0), 0);
    const totalVotes = totalUpvotes + totalDownvotes;

    const successRate = totalVotes > 0 ? Math.round((totalUpvotes / totalVotes) * 100) : 100;

    return {
      totalKeys,
      activeKeys: keys.filter(k => k.is_active).length,
      totalCopies,
      successRate,
    };
  }, [serverStats, keys]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 selection:bg-emerald-500/20 selection:text-emerald-900 dark:selection:text-emerald-200 transition-colors">
        {/* Page shell — inerted while a modal is open (see lib/modalLayer) */}
        <div id="app-shell" className="flex flex-col min-h-screen">
          {/* Top Navbar */}
          <Header
            lang={lang}
            onLanguageChange={handleLanguageChange}
            onOpenSubmit={handleOpenSubmitModal}
            onOpenInfo={handleOpenInfoModal}
          />

          {/* Main Content Area with smooth 150ms language crossfade */}
          <main className={`flex-1 transition-opacity duration-150 ease-out ${isLanguageFlipping ? "opacity-0" : "opacity-100"}`}>
            <Hero
              lang={lang}
              stats={stats}
              isConnectedToSupabase={isConnectedToApi}
              onOpenSubmit={handleOpenSubmitModal}
              onOpenInfo={handleOpenInfoModal}
            />

            <KeyGrid
              items={filteredKeys}
              isLoading={isLoading}
              totalCount={activeTab === "used" ? filteredKeys.length : totalMatchingCount}
              hasMore={activeTab === "used" ? false : hasMore}
              isLoadingMore={isLoadingMore}
              isCapped={isCapped}
              lang={lang}
              searchQuery={searchQuery}
              activeTab={activeTab}
              sortBy={sortBy}
              usedMap={usedMap}
              usedCount={usedCount}
              shouldPulseUsedBadge={shouldPulseUsedBadge}
              hasUnvotedUsedKeys={hasUnvotedUsedKeys}
              onSearchChange={setSearchQuery}
              onTabChange={handleTabChange}
              onSortChange={setSortBy}
              onLoadMore={isConnectedToApi ? handleLoadMore : undefined}
              onVote={handleVote}
              onCopy={handleCopy}
              onOpenSubmit={handleOpenSubmitModal}
              onOpenNusuk={handleOpenNusuk}
              onToggleUsed={handleToggleUsed}
              onClearUsed={handleClearUsed}
            />

            {/* Semantic SEO & Umrah Challenge Guide Section */}
            <SeoGuide lang={lang} onOpenSubmit={handleOpenSubmitModal} />
          </main>

          {/* Mobile Floating Action Button (Bottom right / RTL bottom left, safe area aware) */}
          <div className={`fixed bottom-5 right-4 rtl:right-auto rtl:left-4 z-40 sm:hidden pb-[env(safe-area-inset-bottom)] transition-all duration-200 ${activeFeedbackKey ? "pointer-events-none opacity-0 scale-90" : "opacity-100 scale-100"}`}>
            <motion.button
              type="button"
              onClick={() =>
              {
                handleOpenSubmitModal();
                playHapticSound('click');
              }}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-xl shadow-emerald-950/30 border border-emerald-400/30 backdrop-blur-md transition-colors touch-manipulation cursor-pointer"
              aria-label={translations[lang].shareCodeBtn}
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span className={getLangFontClass(lang)}>{translations[lang].shareCodeBtn}</span>
            </motion.button>
          </div>

          {/* Floating Back to Top Button */}
          <BackToTop lang={lang} hide={Boolean(activeFeedbackKey)} />

          {/* Gentle PWA Install Prompt */}
          <PWAInstallPrompt lang={lang} />

          {/* Floating Feedback Dock (Did the last key work?) */}
          <FeedbackDock
            keyItem={activeFeedbackKey}
            lang={lang}
            onVote={handleVote}
            onMarkUnused={handleToggleUsed}
            onDismiss={() => {
              setActiveFeedbackKey(null);
              safeRemove(LOCAL_STORAGE_STAGED_FEEDBACK);
              safeRemove(LOCAL_STORAGE_STAGED_LEFT);
            }}
          />

          {/* Footer */}
          <Footer lang={lang} />
        </div>

        {/* Dialogs live outside the inert shell */}
        <SubmitModal
          lang={lang}
          onSubmit={handleSubmitKey}
        />

        <InfoModal
          lang={lang}
          onOpenSubmit={handleOpenSubmitModal}
        />

        <ReportModal lang={lang} />
      </div>
    </MotionConfig>
  );
}
