import { NextRequest, NextResponse } from "next/server";
import {
  getServerSupabase,
  isServerSupabaseConfigured,
  PUBLIC_KEY_COLUMNS,
} from "@/lib/supabaseServer";
import { INITIAL_DEMO_KEYS } from "@/lib/demoKeys";
import { getKeyStatus } from "@/lib/keyStatus";
import { isValidKey, normalizeNumerals } from "@/lib/keyFormat";
import { calculateSuccessRate } from "@/lib/utils";
import { ChallengeKey, FilterTab, SortOption } from "@/lib/types";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 24;
const MAX_BROWSE_OFFSET = 480; // Max 504 keys browsable per tab/sort
const MAX_SEARCH_OFFSET = 96;  // Max 120 keys per search query
const VERIFIED_SCAN_LIMIT = 1000;

function parseTab(raw: string | null): FilterTab {
  if (raw === "all" || raw === "verified" || raw === "popular" || raw === "latest") {
    return raw;
  }
  return "latest";
}

function parseSort(raw: string | null, tab: FilterTab): SortOption {
  if (raw === "newest" || raw === "copies" || raw === "rating") {
    return raw;
  }
  return tab === "popular" ? "copies" : "newest";
}

function sanitizeSearch(raw: string | null): string {
  if (!raw) return "";
  const normalized = normalizeNumerals(raw.trim());
  // Keep strictly alphanumeric and hyphen to prevent LIKE wildcard or PostgREST filter injection
  const safe = normalized.replace(/[^A-Za-z0-9-]/g, "");
  // Treat bare "N", "NG", or "NG-" prefix as empty browse so scrapers cannot enumerate via ?q=NG-
  const withoutPrefix = safe.replace(/^ng-?/i, "");
  if (!withoutPrefix) return "";
  return safe.slice(0, 24);
}

function sortKeys(list: ChallengeKey[], sort: SortOption): ChallengeKey[] {
  return [...list].sort((a, b) => {
    if (sort === "copies") {
      const diff = (b.copies_count || 0) - (a.copies_count || 0);
      if (diff !== 0) return diff;
      return (b.upvotes || 0) - (a.upvotes || 0);
    }
    if (sort === "rating") {
      const rateA = calculateSuccessRate(a.upvotes, a.downvotes);
      const rateB = calculateSuccessRate(b.upvotes, b.downvotes);
      if (rateB !== rateA) return rateB - rateA;
      return (b.upvotes || 0) - (a.upvotes || 0);
    }
    const timeA = a?.created_at ? new Date(a.created_at).getTime() || 0 : 0;
    const timeB = b?.created_at ? new Date(b.created_at).getTime() || 0 : 0;
    return timeB - timeA;
  });
}

function isMissingColumn(
  error: { code?: string; message?: string } | null,
  column: string
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    (error.message || "").toLowerCase().includes(column.toLowerCase())
  );
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tab = parseTab(searchParams.get("tab"));
  const sort = parseSort(searchParams.get("sort"), tab);
  const search = sanitizeSearch(searchParams.get("q"));
  const hasSearch = search.length > 0;

  const rawLimit = Number(searchParams.get("limit") || DEFAULT_PAGE_SIZE);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(rawLimit)))
    : DEFAULT_PAGE_SIZE;

  const rawOffset = Number(searchParams.get("offset") || 0);
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.floor(rawOffset))
    : 0;

  const maxOffset = hasSearch ? MAX_SEARCH_OFFSET : MAX_BROWSE_OFFSET;

  const supabase = getServerSupabase();
  if (!isServerSupabaseConfigured || !supabase) {
    let demo = [...INITIAL_DEMO_KEYS];
    if (hasSearch) {
      const lower = search.toLowerCase();
      demo = demo.filter((k) => k.code.toLowerCase().includes(lower));
    }
    if (tab === "verified") {
      demo = demo.filter((k) => getKeyStatus(k) === "verified");
    }
    const sorted = sortKeys(demo, sort);
    const slice = sorted.slice(offset, offset + limit);
    return NextResponse.json(
      {
        configured: false,
        items: slice,
        totalCount: sorted.length,
        hasMore: offset + slice.length < sorted.length,
        capped: false,
        nextOffset: offset + slice.length,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Enforce server-side deep-pagination cap to block bulk scraping
  if (offset > maxOffset) {
    return NextResponse.json(
      {
        configured: true,
        items: [],
        totalCount: 0,
        hasMore: false,
        capped: true,
        nextOffset: offset,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
        },
      }
    );
  }

  try {
    // Verified tab: exact server-side filter once the is_verified generated
    // column exists, so pagination and totals are no longer capped at a scan pool
    if (tab === "verified") {
      let exactQuery = supabase
        .from("challenge_keys")
        .select(PUBLIC_KEY_COLUMNS, { count: "exact" })
        .eq("is_active", true)
        .eq("is_verified", true);

      if (hasSearch) {
        exactQuery = exactQuery.ilike("code", `%${search}%`);
      }

      if (sort === "copies") {
        exactQuery = exactQuery
          .order("copies_count", { ascending: false })
          .order("upvotes", { ascending: false })
          .order("created_at", { ascending: false });
      } else if (sort === "rating") {
        exactQuery = exactQuery
          .order("success_rate", { ascending: false })
          .order("upvotes", { ascending: false })
          .order("created_at", { ascending: false });
      } else {
        exactQuery = exactQuery.order("created_at", { ascending: false });
      }

      const exact = await exactQuery.order("id", { ascending: true }).range(offset, offset + limit - 1);

      if (!exact.error) {
        const items = (exact.data || []) as ChallengeKey[];
        const totalCount = exact.count ?? items.length;
        const nextOffset = offset + items.length;
        const moreExist = nextOffset < totalCount;
        const capped = moreExist && nextOffset > maxOffset;

        return NextResponse.json(
          {
            configured: true,
            items,
            totalCount,
            hasMore: moreExist && !capped,
            capped,
            nextOffset,
          },
          {
            status: 200,
            headers: {
              "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
            },
          }
        );
      }

      if (!isMissingColumn(exact.error, "is_verified")) {
        console.error("/api/keys verified error:", exact.error);
        return NextResponse.json(
          { error: "Failed to fetch verified keys" },
          { status: 500, headers: { "Cache-Control": "no-store" } }
        );
      }

      // Fallback before the integrity migration: bounded client-parity scan
      let query = supabase
        .from("challenge_keys")
        .select(PUBLIC_KEY_COLUMNS)
        .eq("is_active", true)
        .gte("upvotes", 2)
        .order("upvotes", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(VERIFIED_SCAN_LIMIT);

      if (hasSearch) {
        query = query.ilike("code", `%${search}%`);
      }

      const { data, error } = await query;
      if (error) {
        console.error("/api/keys verified error:", error);
        return NextResponse.json(
          { error: "Failed to fetch verified keys" },
          { status: 500, headers: { "Cache-Control": "no-store" } }
        );
      }

      const verifiedList = sortKeys(
        ((data || []) as ChallengeKey[]).filter((k) => getKeyStatus(k) === "verified"),
        sort
      );
      const slice = verifiedList.slice(offset, offset + limit);
      const nextOffset = offset + slice.length;
      const moreExist = nextOffset < verifiedList.length;
      const capped = moreExist && nextOffset > maxOffset;

      return NextResponse.json(
        {
          configured: true,
          items: slice,
          totalCount: verifiedList.length,
          hasMore: moreExist && !capped,
          capped,
          nextOffset,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
          },
        }
      );
    }

    const buildMainQuery = (exactRating: boolean) => {
      let query = supabase
        .from("challenge_keys")
        .select(PUBLIC_KEY_COLUMNS, { count: "exact" })
        .eq("is_active", true);

      if (hasSearch) {
        query = query.ilike("code", `%${search}%`);
      }

      if (sort === "copies") {
        query = query
          .order("copies_count", { ascending: false })
          .order("upvotes", { ascending: false })
          .order("created_at", { ascending: false });
      } else if (sort === "rating") {
        query = exactRating
          ? query
              .order("success_rate", { ascending: false })
              .order("upvotes", { ascending: false })
          : query
              .order("downvotes", { ascending: true })
              .order("upvotes", { ascending: false });
        query = query.order("created_at", { ascending: false });
      } else {
        query = query.order("created_at", { ascending: false });
      }

      return query.order("id", { ascending: true }).range(offset, offset + limit - 1);
    };

    let page = await buildMainQuery(true);
    if (sort === "rating" && isMissingColumn(page.error, "success_rate")) {
      page = await buildMainQuery(false);
    }

    const { data, count, error } = page;

    if (error) {
      console.error("/api/keys query error:", error);
      return NextResponse.json(
        { error: "Failed to fetch challenge keys" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    let items = (data || []) as ChallengeKey[];
    if (sort === "rating") {
      items = sortKeys(items, "rating");
    }

    const totalCount = count ?? items.length;
    const nextOffset = offset + items.length;
    const moreExist = nextOffset < totalCount;
    const capped = moreExist && nextOffset > maxOffset;

    return NextResponse.json(
      {
        configured: true,
        items,
        totalCount,
        hasMore: moreExist && !capped,
        capped,
        nextOffset,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": hasSearch
            ? "public, s-maxage=5, stale-while-revalidate=15"
            : "public, s-maxage=10, stale-while-revalidate=20",
        },
      }
    );
  } catch (err) {
    console.error("/api/keys GET exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: { code?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cleanCode = normalizeNumerals(String(body?.code || "").trim());
  if (!isValidKey(cleanCode)) {
    return NextResponse.json(
      { error: "Invalid key format. Expected NG- followed by 8 alphanumeric characters.", code: "INVALID_FORMAT" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = getServerSupabase();
  if (!isServerSupabaseConfigured || !supabase) {
    return NextResponse.json(
      { configured: false },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const { data: existingInDb, error: lookupError } = await supabase
      .from("challenge_keys")
      .select("id, code")
      .ilike("code", cleanCode)
      .maybeSingle();

    if (lookupError) {
      console.error("/api/keys POST lookup error:", lookupError);
      return NextResponse.json(
        { error: "Failed to verify key uniqueness" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (existingInDb) {
      return NextResponse.json(
        {
          error: "This key has already been added and is already live in the database!",
          code: "DUPLICATE",
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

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
      .select(PUBLIC_KEY_COLUMNS)
      .single();

    if (insertError) {
      const msg = insertError.message?.toLowerCase() || "";
      if (insertError.code === "23505" || msg.includes("duplicate") || msg.includes("unique")) {
        return NextResponse.json(
          {
            error: "This key has already been added and is already present!",
            code: "DUPLICATE",
          },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }

      console.error("/api/keys POST insert error:", insertError);
      return NextResponse.json(
        { error: insertError.message || "Failed to save key to database" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { success: true, key: insertedData },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("/api/keys POST exception:", err);
    return NextResponse.json(
      { error: "Database connection error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
