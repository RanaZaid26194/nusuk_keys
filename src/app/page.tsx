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
import { supabase, isSupabaseConfigured, INITIAL_DEMO_KEYS } from "@/lib/supabase";
import { calculateSuccessRate } from "@/lib/utils";
import { getKeyStatus } from "@/lib/keyStatus";
import { loadUsedKeys, markUsed, unmarkUsed, clearUsedKeys, normalizeCode, STORAGE_KEY_USED } from "@/lib/usedKeys";
import { isValidKey, normalizeNumerals } from "@/lib/keyFormat";
import { translations } from "@/lib/translations";
import { playHapticSound } from "@/lib/audio";
import { safeGet, safeSet, safeRemove } from "@/lib/safeStorage";

const LOCAL_STORAGE_KEYS = "nusuk_keys_data_v1";
const LOCAL_STORAGE_CACHE = "nusuk_keys_cache_v2";
const LOCAL_STORAGE_VOTES = "nusuk_user_votes_v1";
const LOCAL_STORAGE_LANG = "nusuk_keys_lang_v1";
const LOCAL_STORAGE_COPY_COUNTED = "nusuk_copy_counted_v1";
const LOCAL_STORAGE_STAGED_FEEDBACK = "nusuk_staged_feedback_v1";
const LOCAL_STORAGE_STAGED_LEFT = "nusuk_staged_left_v1";
const COPY_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h soft anti-spam cooldown
const MAX_COPY_COUNTED_ENTRIES = 2000;
const PENDING_ACTION_TTL_MS = 15000; // 15s safety ttl for in-flight rpc
const HIDDEN_RELOAD_MIN_MS = 5 * 60 * 1000; // 5 mins away before re-fetching
const LOAD_KEYS_THROTTLE_MS = 30 * 1000; // max once per 30s from visibility
const LOCAL_KEEP_MS = 10 * 60 * 1000; // 10 mins keep time for local submissions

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

export default function Home()
{
  const [lang, setLang] = useState<Language>("en");
  const [keys, setKeys] = useState<ChallengeKey[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [searchQuery, setSearchQuery] = useState("");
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
  const langTimer1Ref = useRef<NodeJS.Timeout | null>(null);
  const langTimer2Ref = useRef<NodeJS.Timeout | null>(null);

  useEffect(() =>
  {
    keysRef.current = keys;
  }, [keys]);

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

  // Fetch initial keys with 4-stage progressive hydration
  const loadKeys = useCallback(async () =>
  {
    lastLoadedAtRef.current = Date.now();
    const userVotes = getUserVotes();

    if (isSupabaseConfigured && supabase)
    {
      const client = supabase;
      try
      {
        const STAGE_1_SIZE = 500;

        // ⭐ STAGE 1: Ultra-fast initial chunk (<100ms, 0 - 499 keys)
        const { data: stage1Data, count, error } = await client
          .from("challenge_keys")
          .select("*", { count: "exact" })
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(0, STAGE_1_SIZE - 1);

        if (error)
          console.error("Supabase loadKeys error:", error);
        else if (stage1Data && stage1Data.length > 0)
        {
          const totalCount = count || stage1Data.length;
          const stage1Complete = stage1Data.length >= totalCount;

          // Paint Stage 1 immediately in <100ms
          setKeys((prev) =>
          {
            const merged = mergeIncoming(prev, stage1Data, stage1Complete);
            if (stage1Complete)
              safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(merged));
            return merged;
          });
          setIsLoading(false);

          // If database has more than 500 keys, progressively hydrate Stages 2, 3, and 4 quietly in background
          if (totalCount > STAGE_1_SIZE)
          {
            const deferSync = async () =>
            {
              try
              {
                let accumulated: any[] = dedupeById([...stage1Data]);

                // ⭐ STAGE 2 (Background Sync): Next 500 keys (500 - 999)
                if (totalCount > 500)
                {
                  const { data: stage2Data } = await client
                    .from("challenge_keys")
                    .select("*")
                    .eq("is_active", true)
                    .order("created_at", { ascending: false })
                    .order("id", { ascending: true })
                    .range(500, Math.min(999, totalCount - 1));

                  if (stage2Data && stage2Data.length > 0)
                  {
                    accumulated = dedupeById(accumulated.concat(stage2Data));
                    const stage2Complete = accumulated.length >= totalCount;
                    setKeys((prev) =>
                    {
                      const merged = mergeIncoming(prev, accumulated, stage2Complete);
                      if (stage2Complete)
                      {
                        if (!safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(merged)))
                          safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(stage1Data));
                      }
                      return merged;
                    });
                  }
                }

                // Smooth delay between stages so UI remains responsive & rolling counter animates
                await new Promise((r) => setTimeout(r, 350));

                // ⭐ STAGE 3 (Background Sync): Next 500 keys (1,000 - 1,499)
                if (totalCount > 1000)
                {
                  const { data: stage3Data } = await client
                    .from("challenge_keys")
                    .select("*")
                    .eq("is_active", true)
                    .order("created_at", { ascending: false })
                    .order("id", { ascending: true })
                    .range(1000, Math.min(1499, totalCount - 1));

                  if (stage3Data && stage3Data.length > 0)
                  {
                    accumulated = dedupeById(accumulated.concat(stage3Data));
                    const stage3Complete = accumulated.length >= totalCount;
                    setKeys((prev) =>
                    {
                      const merged = mergeIncoming(prev, accumulated, stage3Complete);
                      if (stage3Complete)
                      {
                        if (!safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(merged)))
                          safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(stage1Data));
                      }
                      return merged;
                    });
                  }
                }

                // Smooth delay between stages so UI remains responsive & rolling counter animates
                await new Promise((r) => setTimeout(r, 450));

                // ⭐ STAGE 4 (Background Sync): All remaining keys (1,500 -> totalCount) in parallel
                if (totalCount > 1500)
                {
                  const remainingPromises = [];
                  for (let from = 1500; from < totalCount; from += 1000)
                  {
                    const to = Math.min(from + 999, totalCount - 1);
                    remainingPromises.push(
                      client
                        .from("challenge_keys")
                        .select("*")
                        .eq("is_active", true)
                        .order("created_at", { ascending: false })
                        .order("id", { ascending: true })
                        .range(from, to)
                    );
                  }

                  const remainingResults = await Promise.all(remainingPromises);
                  for (const res of remainingResults)
                  {
                    if (res.data && res.data.length > 0)
                      accumulated = accumulated.concat(res.data);
                  }
                  accumulated = dedupeById(accumulated);

                  const stage4Complete = accumulated.length >= totalCount || true;
                  setKeys((prev) =>
                  {
                    const allMerged = mergeIncoming(prev, accumulated, stage4Complete);
                    if (!safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(allMerged)))
                      safeSet(LOCAL_STORAGE_CACHE, JSON.stringify(stage1Data));
                    return allMerged;
                  });
                }
              }
              catch (e)
              {
                console.warn("Background hydration warning:", e);
              }
            };

            // Defer background stages until initial render & critical paints complete
            if (typeof window !== "undefined")
            {
              if ("requestIdleCallback" in window)
              {
                (window as any).requestIdleCallback(() =>
                {
                  setTimeout(deferSync, 600);
                }, { timeout: 3000 });
              }
              else
                setTimeout(deferSync, 1200);
            }
          }
          return;
        }
      }
      catch (err)
      {
        console.warn("Supabase fetch failed, falling back to local store:", err);
      }
    }

    // local / offline fallback
    const saved = safeGet(LOCAL_STORAGE_CACHE) || safeGet(LOCAL_STORAGE_KEYS);
    if (saved)
    {
      try
      {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed))
        {
          const mapped = parsed.map((k: any) => ({ ...k, userVoted: userVotes[k?.id] || null }));
          setKeys(dedupeById(mapped));
          setIsLoading(false);
          return;
        }
      }
      catch {}
    }

    // Default seed
    setKeys(dedupeById(INITIAL_DEMO_KEYS.map(k => ({ ...k, userVoted: userVotes[k.id] || null }))));
    setIsLoading(false);
  }, [getUserVotes, mergeIncoming]);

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
        loadKeys();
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
  }, [refreshUsedSnapshot, loadKeys, getUserVotes]);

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

    const savedLang = safeGet(LOCAL_STORAGE_LANG) as Language | null;
    if (savedLang === "en" || savedLang === "ar")
    {
      setLang(savedLang);
      document.documentElement.setAttribute("dir", savedLang === "ar" ? "rtl" : "ltr");
      document.documentElement.setAttribute("lang", savedLang);
    }
    else
    {
      document.documentElement.setAttribute("dir", "ltr");
      document.documentElement.setAttribute("lang", "en");
    }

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
  }, [getUserVotes]);

  // 150ms content fade before applying direction to prevent layout mirroring flash
  const handleLanguageChange = (newLang: Language) =>
  {
    if (newLang === lang)
      return;

    setIsLanguageFlipping(true);
    if (langTimer1Ref.current)
      clearTimeout(langTimer1Ref.current);
    if (langTimer2Ref.current)
      clearTimeout(langTimer2Ref.current);

    langTimer1Ref.current = setTimeout(() =>
    {
      try
      {
        setLang(newLang);
        safeSet(LOCAL_STORAGE_LANG, newLang);
        if (typeof document !== "undefined")
        {
          document.documentElement.setAttribute("dir", newLang === "ar" ? "rtl" : "ltr");
          document.documentElement.setAttribute("lang", newLang);
        }
      }
      finally
      {
        langTimer2Ref.current = setTimeout(() =>
        {
          setIsLanguageFlipping(false);
        }, 50);
      }
    }, 150);
  };

  useEffect(() =>
  {
    loadKeys();

    // Supabase Realtime Subscription if configured
    if (isSupabaseConfigured && supabase)
    {
      const client = supabase;
      let throttleTimer: NodeJS.Timeout | null = null;

      const channel = client
        .channel("realtime-challenge-keys")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "challenge_keys" },
          (payload: any) =>
          {
            // Direct in-place update for individual row edits (votes/copies)
            if (payload?.eventType === "UPDATE" && payload?.new?.id)
            {
              setKeys((prev) =>
              {
                const currentVotes = getUserVotes();
                const isPending = pendingIdsRef.current.has(payload.new.id);
                return prev.map((k) =>
                {
                  if (k.id === payload.new.id)
                  {
                    if (isPending)
                    {
                      return {
                        ...k,
                        ...payload.new,
                        copies_count: k.copies_count,
                        upvotes: k.upvotes,
                        downvotes: k.downvotes,
                        userVoted: k.userVoted ?? currentVotes[k.id] ?? null,
                      };
                    }
                    return {
                      ...k,
                      ...payload.new,
                      userVoted: k.userVoted ?? currentVotes[k.id] ?? null,
                    };
                  }
                  return k;
                });
              });
              return;
            }

            // For INSERT/DELETE, throttle loadKeys to avoid network waterfalls
            if (!throttleTimer)
            {
              throttleTimer = setTimeout(() =>
              {
                throttleTimer = null;
                loadKeys();
              }, 2500);
            }
          }
        )
        .subscribe();

      return () =>
      {
        if (throttleTimer)
          clearTimeout(throttleTimer);
        client.removeChannel(channel);
      };
    }
  }, [loadKeys, getUserVotes]);

  // save to localstorage when offline
  const persistOfflineKeys = (updated: ChallengeKey[]) =>
  {
    if (!isSupabaseConfigured)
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

    let votedCode = codeParam || "";
    if (!votedCode)
    {
      const found = keysRef.current.find(k => k.id === keyId);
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

    // Optimistic UI update
    setKeys((prevKeys) =>
    {
      const updated = prevKeys.map((k) =>
      {
        if (k.id === keyId)
        {
          const newUpvotes = type === 'UP' ? k.upvotes + 1 : k.upvotes;
          const newDownvotes = type === 'DOWN' ? k.downvotes + 1 : k.downvotes;
          return {
            ...k,
            upvotes: newUpvotes,
            downvotes: newDownvotes,
            userVoted: type,
          };
        }
        return k;
      });
      persistOfflineKeys(updated);
      return updated;
    });

    // Helper to rollback vote if server request fails
    const rollbackVote = () =>
    {
      const rollbackVotes = getUserVotes();
      delete rollbackVotes[keyId];
      safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(rollbackVotes));
      setKeys((prevKeys) =>
      {
        const rolled = prevKeys.map((k) =>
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
        persistOfflineKeys(rolled);
        return rolled;
      });
    };

    // Atomic server-side vote casting
    if (isSupabaseConfigured && supabase)
    {
      try
      {
        const { error } = await supabase.rpc("cast_vote", {
          p_key_id: keyId,
          p_type: type,
        });

        if (error)
        {
          console.error("Supabase cast_vote error:", error);
          rollbackVote();
        }
      }
      catch (err)
      {
        console.error("Supabase cast_vote exception:", err);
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
  }, [getUserVotes]);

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

    // Optimistic UI update
    setKeys((prevKeys) =>
    {
      const updated = prevKeys.map((k) =>
      {
        if (k.id === keyId)
          return { ...k, copies_count: (k.copies_count || 0) + 1 };
        return k;
      });
      persistOfflineKeys(updated);
      return updated;
    });

    // Atomic server-side counter increment
    if (isSupabaseConfigured && supabase)
    {
      try
      {
        const { error } = await supabase.rpc("increment_copy", {
          p_key_id: keyId,
        });

        if (error)
          console.error("Supabase increment_copy error:", error);
      }
      catch (err)
      {
        console.error("Supabase increment_copy exception:", err);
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

    await recordKeyCopy(keyId, targetCode);
  }, [recordKeyCopy]);

  // Open in Nusuk stages key for confirmed use, counts toward copies, and triggers feedback upon return
  const handleOpenNusuk = useCallback((code: string, idParam?: string) =>
  {
    setActiveFeedbackKey(null);

    const found = idParam
      ? undefined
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

    if (resolvedId)
      void recordKeyCopy(resolvedId, code);
  }, [recordKeyCopy]);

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
  }, []);

  // Submit New Key with strict format check and case-insensitive duplicate rejection
  const handleSubmitKey = async (code: string): Promise<{ success: boolean; error?: string }> =>
  {
    const cleanCode = code.trim();

    // 0. strict format validation first before any duplicate check or network call
    if (!isValidKey(cleanCode))
      return {
        success: false,
        error: translations[lang].modal.errorFormat
      };

    // 1. Instant local duplicate rejection (case-insensitive)
    const isLocalDuplicate = keysRef.current.some(k => Boolean(k?.code && k.code.trim().toUpperCase() === cleanCode.toUpperCase()));
    if (isLocalDuplicate)
      return {
        success: false,
        error: lang === 'ar'
          ? 'هذا الرمز تمت إضافته مسبقاً وهو موجود بالفعل في القائمة!'
          : 'This key has already been added and is already active in the list!'
      };

    // 2. Supabase duplicate check & insertion
    if (isSupabaseConfigured && supabase)
    {
      try
      {
        // Query Supabase directly in case another user added it from another device
        const { data: existingInDb } = await supabase
          .from("challenge_keys")
          .select("id, code")
          .ilike("code", cleanCode)
          .maybeSingle();

        if (existingInDb)
          return {
            success: false,
            error: lang === 'ar'
              ? 'هذا الرمز تمت إضافته مسبقاً وهو موجود بالفعل في قاعدة البيانات!'
              : 'This key has already been added and is already live in the database!'
          };

        // Insert into Supabase table preserving case
        const { data: insertedData, error: insertError } = await supabase
          .from("challenge_keys")
          .insert([
            {
              code: cleanCode,
              upvotes: 1,
              downvotes: 0,
              copies_count: 0,
              is_active: true,
            },
          ])
          .select()
          .single();

        if (insertError)
        {
          if (
            insertError.code === "23505" ||
            insertError.message?.toLowerCase().includes("duplicate") ||
            insertError.message?.toLowerCase().includes("unique")
          )
            return {
              success: false,
              error: lang === 'ar'
                ? 'هذا الرمز تمت إضافته مسبقاً وهو موجود بالفعل!'
                : 'This key has already been added and is already present!'
            };

          return {
            success: false,
            error: insertError.message || (lang === 'ar' ? 'فشل حفظ الرمز في قاعدة البيانات' : 'Failed to save key to database')
          };
        }

        // Add to local state with Supabase ID
        const newKey: ChallengeKey = {
          id: insertedData?.id || ("key-" + Date.now()),
          code: cleanCode,
          upvotes: 1,
          downvotes: 0,
          copies_count: 0,
          is_active: true,
          created_at: insertedData?.created_at || new Date().toISOString(),
          last_verified_at: new Date().toISOString(),
          userVoted: 'UP',
        };

        locallyAddedRef.current.set(newKey.id, Date.now());
        setKeys((prev) => [newKey, ...prev]);

        const userVotes = getUserVotes();
        userVotes[newKey.id] = 'UP';
        safeSet(LOCAL_STORAGE_VOTES, JSON.stringify(userVotes));

        return { success: true };
      }
      catch (err: any)
      {
        console.error("Supabase submission exception:", err);
        return {
          success: false,
          error: err?.message || (lang === 'ar' ? 'حدث خطأ في الاتصال بقاعدة البيانات' : 'Database connection error')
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

    return { success: true };
  };

  // Filter & Search Logic
  const filteredKeys = useMemo(() =>
  {
    let list = [...keys];
    const hasSearch = searchQuery.trim().length > 0;
    const q = normalizeNumerals(searchQuery.toLowerCase().trim());

    if (activeTab === "used")
    {
      // Show all keys that are in usedMap
      list = list.filter(k => Boolean(k?.code && usedMap[normalizeCode(k.code)]));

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
        // Sort: most recently used first
        list.sort((a, b) =>
        {
          const timeA = (a?.code && usedMap[normalizeCode(a.code)]) || 0;
          const timeB = (b?.code && usedMap[normalizeCode(b.code)]) || 0;
          return timeB - timeA;
        });
      }

      return list;
    }

    // keep verified tab showing all verified keys even after use; hide used keys in other main tabs unless searching
    if (hasSearch)
      list = list.filter(k => Boolean(k?.code && k.code.toLowerCase().includes(q)));
    else if (activeTab !== "verified")
      list = list.filter(k => Boolean(k?.code && !usedSnapshot.has(normalizeCode(k.code))));

    // Tabs
    if (activeTab === "verified")
      list = list.filter(k => getKeyStatus(k) === "verified");

    // Apply active SortOption across all standard tabs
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
      // 'newest' (default)
      const timeA = a?.created_at ? new Date(a.created_at).getTime() || 0 : 0;
      const timeB = b?.created_at ? new Date(b.created_at).getTime() || 0 : 0;
      return timeB - timeA;
    });

    return list;
  }, [keys, searchQuery, activeTab, sortBy, usedMap, usedSnapshot]);

  // Derived counts for used keys
  const usedCount = useMemo(() =>
  {
    return Object.keys(usedMap).length;
  }, [usedMap]);

  const hasUnvotedUsedKeys = useMemo(() =>
  {
    return keys.some(k => Boolean(usedMap[normalizeCode(k.code)]) && !k.userVoted);
  }, [keys, usedMap]);

  // Exact Real-Time Statistics Calculation (Strict math, zero hallucination)
  const stats: Stats = useMemo(() => {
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
  }, [keys]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col min-h-screen bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 selection:bg-emerald-500/20 selection:text-emerald-900 dark:selection:text-emerald-200 transition-colors">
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
            isConnectedToSupabase={isSupabaseConfigured}
            onOpenSubmit={handleOpenSubmitModal}
            onOpenInfo={handleOpenInfoModal}
          />

          <KeyGrid
            items={filteredKeys}
            isLoading={isLoading}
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
            <span className={lang === "ar" ? "font-arabic" : ""}>{translations[lang].shareCodeBtn}</span>
          </motion.button>
        </div>

        {/* Floating Back to Top Button */}
        <BackToTop lang={lang} hide={Boolean(activeFeedbackKey)} />

        {/* Gentle PWA Install Prompt */}
        <PWAInstallPrompt lang={lang} />

        {/* Share Modal Dialog */}
        <SubmitModal
          lang={lang}
          onSubmit={handleSubmitKey}
        />

        {/* Noble Motivation (i) Modal */}
        <InfoModal
          lang={lang}
          onOpenSubmit={handleOpenSubmitModal}
        />

        {/* Report Broken Key Modal (100% reliable on iOS & mobile) */}
        <ReportModal lang={lang} />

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
    </MotionConfig>
  );
}
