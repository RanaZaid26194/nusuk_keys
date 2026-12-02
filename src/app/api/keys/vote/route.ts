import { NextRequest, NextResponse } from "next/server";
import {
  getServerSupabase,
  isServerSupabaseConfigured,
  UUID_REGEX,
} from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { keyId?: string; type?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const keyId = String(body?.keyId || "").trim();
  const type = String(body?.type || "").trim();

  if (!UUID_REGEX.test(keyId)) {
    return NextResponse.json(
      { error: "Invalid key identifier" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (type !== "UP" && type !== "DOWN") {
    return NextResponse.json(
      { error: "Invalid vote type" },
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
    const { data, error } = await supabase.rpc("cast_vote", {
      p_key_id: keyId,
      p_type: type,
    });

    if (error) {
      console.error("/api/keys/vote error:", error);
      return NextResponse.json(
        { error: "Failed to record vote" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { success: true, data },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("/api/keys/vote exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
