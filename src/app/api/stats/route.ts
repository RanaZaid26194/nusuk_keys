import { NextResponse } from "next/server";
import { getServerSupabase, isServerSupabaseConfigured } from "@/lib/supabaseServer";
import { INITIAL_DEMO_KEYS } from "@/lib/demoKeys";
import { Stats } from "@/lib/types";

export const dynamic = "force-dynamic";

function computeSuccessRate(upvotes: number, downvotes: number): number {
  const totalVotes = upvotes + downvotes;
  return totalVotes > 0 ? Math.round((upvotes / totalVotes) * 100) : 100;
}

function getDemoStats(): Stats {
  const totalKeys = INITIAL_DEMO_KEYS.length;
  const activeKeys = INITIAL_DEMO_KEYS.filter((k) => k.is_active).length;
  const totalCopies = INITIAL_DEMO_KEYS.reduce((acc, k) => acc + (k.copies_count || 0), 0);
  const totalUpvotes = INITIAL_DEMO_KEYS.reduce((acc, k) => acc + (k.upvotes || 0), 0);
  const totalDownvotes = INITIAL_DEMO_KEYS.reduce((acc, k) => acc + (k.downvotes || 0), 0);
  return {
    totalKeys,
    activeKeys,
    totalCopies,
    successRate: computeSuccessRate(totalUpvotes, totalDownvotes),
  };
}

export async function GET() {
  const supabase = getServerSupabase();
  if (!isServerSupabaseConfigured || !supabase) {
    return NextResponse.json(
      { configured: false, stats: getDemoStats() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    // Prefer single-query SQL aggregate RPC when available
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "get_challenge_keys_stats"
    );

    if (!rpcError && rpcData) {
      const totalKeys = Number(rpcData.total_keys ?? 0);
      const activeKeys = Number(rpcData.active_keys ?? totalKeys);
      const totalCopies = Number(rpcData.total_copies ?? 0);
      const totalUpvotes = Number(rpcData.total_upvotes ?? 0);
      const totalDownvotes = Number(rpcData.total_downvotes ?? 0);

      return NextResponse.json(
        {
          configured: true,
          stats: {
            totalKeys,
            activeKeys,
            totalCopies,
            successRate: computeSuccessRate(totalUpvotes, totalDownvotes),
          },
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
          },
        }
      );
    }

    // Fallback before SQL migration is run: aggregate minimal counter columns server-side
    const PAGE = 1000;
    const { data: firstPage, count, error: firstErr } = await supabase
      .from("challenge_keys")
      .select("upvotes, downvotes, copies_count", { count: "exact" })
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(0, PAGE - 1);

    if (firstErr) {
      console.error("/api/stats fallback error:", firstErr);
      return NextResponse.json(
        { error: "Failed to fetch statistics" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const totalKeys = count ?? firstPage?.length ?? 0;
    const allRows = [...(firstPage || [])];

    if (totalKeys > PAGE) {
      const promises = [];
      for (let from = PAGE; from < totalKeys; from += PAGE) {
        const to = Math.min(from + PAGE - 1, totalKeys - 1);
        promises.push(
          supabase
            .from("challenge_keys")
            .select("upvotes, downvotes, copies_count")
            .eq("is_active", true)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to)
        );
      }
      const results = await Promise.all(promises);
      for (const res of results) {
        if (res.data) allRows.push(...res.data);
      }
    }

    let totalCopies = 0;
    let totalUpvotes = 0;
    let totalDownvotes = 0;
    for (let i = 0; i < allRows.length; i++) {
      const row = allRows[i];
      totalCopies += row.copies_count || 0;
      totalUpvotes += row.upvotes || 0;
      totalDownvotes += row.downvotes || 0;
    }

    return NextResponse.json(
      {
        configured: true,
        stats: {
          totalKeys,
          activeKeys: totalKeys,
          totalCopies,
          successRate: computeSuccessRate(totalUpvotes, totalDownvotes),
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
        },
      }
    );
  } catch (err) {
    console.error("/api/stats exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
