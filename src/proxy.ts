import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";

const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "OPTIONS"]);

// Programmatic scraper & automation signatures (applied ONLY to /api/*, never public pages)
const SCRAPER_UA_REGEX =
  /python-requests|python-urllib|urllib3|aiohttp|httpx|scrapy|curl\/|wget\/|httpie|go-http-client|java\/|okhttp\/|axios\/|node-fetch|undici|libwww-perl|phantomjs|slimerjs|playwright|puppeteer|mechanize|selenium|postmanruntime|insomnia\//i;

const HEADLESS_BROWSER_REGEX = /headlesschrome/i;

interface LimitRule {
  bucket: string;
  limit: number;
  windowMs: number;
}

function getRateLimitRule(pathname: string, method: string): LimitRule {
  if (pathname === "/api/keys" && method === "POST") {
    return { bucket: "keys-submit", limit: 5, windowMs: 10 * 60 * 1000 };
  }
  if (pathname === "/api/keys/vote") {
    return { bucket: "keys-vote", limit: 20, windowMs: 60 * 1000 };
  }
  if (pathname === "/api/keys/copy") {
    return { bucket: "keys-copy", limit: 35, windowMs: 60 * 1000 };
  }
  if (pathname === "/api/keys/used") {
    return { bucket: "keys-used", limit: 25, windowMs: 60 * 1000 };
  }
  if (pathname === "/api/stats") {
    return { bucket: "stats-read", limit: 30, windowMs: 60 * 1000 };
  }
  return { bucket: "keys-read", limit: 30, windowMs: 60 * 1000 };
}

function attachRateHeaders(
  response: NextResponse,
  limit: number,
  remaining: number,
  resetAt: number
) {
  response.headers.set("X-RateLimit-Limit", String(limit));
  response.headers.set("X-RateLimit-Remaining", String(remaining));
  response.headers.set("X-RateLimit-Reset", String(resetAt));
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();

  if (!ALLOWED_METHODS.has(method)) {
    return NextResponse.json(
      { error: "Method not allowed" },
      { status: 405, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (method === "OPTIONS") {
    return new NextResponse(null, { status: 204 });
  }

  // 1. Fetch-Metadata & Bot/Scraper User-Agent rejection on /api/*
  const fetchSite = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  const userAgent = (request.headers.get("user-agent") || "").trim();

  if (userAgent.length < 8 || SCRAPER_UA_REGEX.test(userAgent)) {
    return NextResponse.json(
      { error: "Automated requests are not permitted" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Allow Lighthouse/PageSpeed same-origin audits while blocking direct HeadlessChrome API scraping
  if (HEADLESS_BROWSER_REGEX.test(userAgent) && fetchSite !== "same-origin") {
    return NextResponse.json(
      { error: "Direct automated API requests are not permitted" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 2. Fetch-Metadata & Origin validation (blocks cross-site hotlinking & CSRF)
  if (fetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Cross-site API access denied" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (method === "POST") {
    const origin = request.headers.get("origin");
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== request.nextUrl.host) {
          return NextResponse.json(
            { error: "Invalid request origin" },
            { status: 403, headers: { "Cache-Control": "no-store" } }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Malformed request origin" },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
    }
  }

  // 3. Per-IP sliding-window rate limiting
  const ip = getClientIp(request.headers);
  const rule = getRateLimitRule(pathname, method);
  const result = await checkRateLimit({
    key: `${rule.bucket}:${ip}`,
    limit: rule.limit,
    windowMs: rule.windowMs,
  });

  if (!result.allowed) {
    const blocked = NextResponse.json(
      {
        error: "Too many requests. Please slow down and try again shortly.",
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(result.retryAfterSeconds),
        },
      }
    );
    attachRateHeaders(blocked, result.limit, 0, result.resetAt);
    return blocked;
  }

  const response = NextResponse.next();
  attachRateHeaders(response, result.limit, result.remaining, result.resetAt);
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
