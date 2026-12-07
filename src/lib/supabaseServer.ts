import { createClient, SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl =
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "";

const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "";

// Temporary fallback only during rollout before SUPABASE_SERVICE_ROLE_KEY is added to Vercel.
// Once RLS lockdown is applied, SUPABASE_SERVICE_ROLE_KEY is required for all server queries.
const fallbackAnonKey =
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

const isPlaceholder = (val: string) =>
  !val || val === "your_supabase_anon_key_here" || val === "your_supabase_service_role_key_here";

const activeKey = !isPlaceholder(serviceRoleKey)
  ? serviceRoleKey
  : !isPlaceholder(fallbackAnonKey)
  ? fallbackAnonKey
  : "";

export const isServerSupabaseConfigured =
  Boolean(supabaseUrl) && Boolean(activeKey);

export const isUsingServiceRole =
  Boolean(supabaseUrl) && !isPlaceholder(serviceRoleKey);

let cachedClient: SupabaseClient | null = null;

export function getServerSupabase(): SupabaseClient | null {
  if (!isServerSupabaseConfigured) return null;
  if (!cachedClient) {
    if (process.env.NODE_ENV === "production" && !isUsingServiceRole) {
      console.warn(
        "[supabase] SUPABASE_SERVICE_ROLE_KEY is missing; falling back to the anon key. " +
          "Writes (submit/vote/copy) fail once RLS lockdown is applied."
      );
    }
    cachedClient = createClient(supabaseUrl, activeKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedClient;
}

export const PUBLIC_KEY_COLUMNS =
  "id, code, upvotes, downvotes, copies_count, is_active, created_at, last_verified_at";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
