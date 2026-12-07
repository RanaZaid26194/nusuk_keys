import { NextRequest, NextResponse } from "next/server";
import {
  getServerSupabase,
  isServerSupabaseConfigured,
  UUID_REGEX,
} from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { keyId?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const keyId = String(body?.keyId || "").trim();
  if (!UUID_REGEX.test(keyId)) {
    return NextResponse.json(
      { error: "Invalid key identifier" },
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
    const { data, error } = await supabase.rpc("increment_copy", {
      p_key_id: keyId,
    });

    if (error) {
      console.error("/api/keys/copy error:", error);
      return NextResponse.json(
        { error: "Failed to record copy" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (data === null || data === undefined) {
      return NextResponse.json(
        { code: "NOT_FOUND", error: "Key is not available" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { success: true, copies_count: Number(data) },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("/api/keys/copy exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
