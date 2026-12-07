import { NextRequest, NextResponse } from "next/server";
import {
  getServerSupabase,
  isServerSupabaseConfigured,
  PUBLIC_KEY_COLUMNS,
} from "@/lib/supabaseServer";
import { INITIAL_DEMO_KEYS } from "@/lib/demoKeys";
import { isValidKey } from "@/lib/keyFormat";

export const dynamic = "force-dynamic";

const MAX_USED_LOOKUP = 100;
// Loose pre-filter only (demo keys / legacy localStorage); DB rows must match the strict 8-char format
const CANDIDATE_CODE_REGEX = /^NG-[A-Za-z0-9]{3,20}$/;

export async function POST(request: NextRequest) {
  let body: { codes?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawCodes = Array.isArray(body?.codes) ? body.codes : [];
  const validCodes: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rawCodes.length && validCodes.length < MAX_USED_LOOKUP; i++) {
    const code = String(rawCodes[i] || "").trim().toUpperCase();
    if (!CANDIDATE_CODE_REGEX.test(code) || seen.has(code)) continue;
    seen.add(code);
    validCodes.push(code);
  }

  if (validCodes.length === 0) {
    return NextResponse.json(
      { configured: isServerSupabaseConfigured, items: [] },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = getServerSupabase();
  if (!isServerSupabaseConfigured || !supabase) {
    const items = INITIAL_DEMO_KEYS.filter((k) =>
      seen.has(k.code.trim().toUpperCase())
    );
    return NextResponse.json(
      { configured: false, items },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    // Only strict-format codes can exist in the DB (CHECK constraint); demo/legacy
    // codes are handled by the unconfigured fallback above.
    const dbCodes = validCodes.filter((c) => isValidKey(c));
    if (dbCodes.length === 0) {
      return NextResponse.json(
        { configured: true, items: [] },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Match case-insensitively because usedKeys localStorage stores uppercase codes while DB preserves original case
    const orFilter = dbCodes.map((c) => `code.ilike.${c}`).join(",");
    const { data, error } = await supabase
      .from("challenge_keys")
      .select(PUBLIC_KEY_COLUMNS)
      .eq("is_active", true)
      .or(orFilter)
      .limit(MAX_USED_LOOKUP);

    if (error) {
      console.error("/api/keys/used error:", error);
      return NextResponse.json(
        { error: "Failed to lookup used keys" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { configured: true, items: data || [] },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("/api/keys/used exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
