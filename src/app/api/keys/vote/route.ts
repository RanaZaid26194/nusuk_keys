import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomBytes } from "crypto";
import {
  getServerSupabase,
  isServerSupabaseConfigured,
  UUID_REGEX,
} from "@/lib/supabaseServer";
import { getClientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const VOTER_COOKIE = "nk_vid";
const VOTER_ID_REGEX = /^[a-f0-9]{32}$/;
const NO_STORE = { "Cache-Control": "no-store" };

type VoteRpcResult = {
  ok?: boolean;
  not_found?: boolean;
  already_voted?: boolean;
  upvotes?: number | null;
  downvotes?: number | null;
};

function resolveVoter(request: NextRequest): { vid: string; voterHash: string } {
  const existing = (request.cookies.get(VOTER_COOKIE)?.value || "").trim().toLowerCase();
  const hasCookie = VOTER_ID_REGEX.test(existing);
  const vid = hasCookie ? existing : randomBytes(16).toString("hex");

  // Cookie-less clients (scripts) fall back to IP+UA so they cannot get a fresh
  // vote identity per request; real browsers get a stable httpOnly cookie.
  const material = hasCookie
    ? `vid:${vid}`
    : `ipua:${getClientIp(request.headers)}|${request.headers.get("user-agent") || ""}`;

  const salt =
    process.env.VOTE_HASH_SALT ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "nusuk-keys-local-salt";

  const voterHash = createHmac("sha256", salt).update(material).digest("hex");
  return { vid, voterHash };
}

function withVoterCookie(response: NextResponse, vid: string): NextResponse {
  response.cookies.set({
    name: VOTER_COOKIE,
    value: vid,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}

export async function POST(request: NextRequest) {
  let body: { keyId?: string; type?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400, headers: NO_STORE }
    );
  }

  const keyId = String(body?.keyId || "").trim();
  const type = String(body?.type || "").trim();

  if (!UUID_REGEX.test(keyId)) {
    return NextResponse.json(
      { error: "Invalid key identifier" },
      { status: 400, headers: NO_STORE }
    );
  }

  if (type !== "UP" && type !== "DOWN") {
    return NextResponse.json(
      { error: "Invalid vote type" },
      { status: 400, headers: NO_STORE }
    );
  }

  const supabase = getServerSupabase();
  if (!isServerSupabaseConfigured || !supabase) {
    return NextResponse.json(
      { configured: false },
      { status: 503, headers: NO_STORE }
    );
  }

  const { vid, voterHash } = resolveVoter(request);

  try {
    let { data, error } = await supabase.rpc("cast_vote", {
      p_key_id: keyId,
      p_type: type,
      p_voter_hash: voterHash,
    });

    // Migration not applied yet: fall back to the legacy 2-arg RPC (no dedupe)
    if (
      error &&
      (error.code === "PGRST202" ||
        /could not find the function|function .* does not exist/i.test(error.message || ""))
    ) {
      ({ data, error } = await supabase.rpc("cast_vote", {
        p_key_id: keyId,
        p_type: type,
      }));
    }

    if (error) {
      console.error("/api/keys/vote error:", error);
      return NextResponse.json(
        { error: "Failed to record vote" },
        { status: 500, headers: NO_STORE }
      );
    }

    const payload = (data || {}) as VoteRpcResult;
    if (
      payload.not_found ||
      payload.upvotes === null ||
      payload.upvotes === undefined ||
      payload.downvotes === null ||
      payload.downvotes === undefined
    ) {
      return withVoterCookie(
        NextResponse.json(
          { code: "NOT_FOUND", error: "Key is not available" },
          { status: 404, headers: NO_STORE }
        ),
        vid
      );
    }

    const upvotes = Number(payload.upvotes);
    const downvotes = Number(payload.downvotes);

    if (payload.already_voted) {
      return withVoterCookie(
        NextResponse.json(
          { code: "ALREADY_VOTED", upvotes, downvotes },
          { status: 409, headers: NO_STORE }
        ),
        vid
      );
    }

    return withVoterCookie(
      NextResponse.json(
        { success: true, upvotes, downvotes },
        { status: 200, headers: NO_STORE }
      ),
      vid
    );
  } catch (err) {
    console.error("/api/keys/vote exception:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: NO_STORE }
    );
  }
}
