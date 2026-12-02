-- ==============================================================================
-- Supabase API-Proxy Lockdown Migration
-- Run in Supabase Dashboard -> SQL Editor AFTER setting SUPABASE_SERVICE_ROLE_KEY
-- in Vercel Environment Variables and deploying the /api/* proxy routes.
-- ==============================================================================

-- 1. Partial composite indexes for fast server-side pagination, sorting & tabs
CREATE INDEX IF NOT EXISTS idx_challenge_keys_active_copies
  ON public.challenge_keys (copies_count DESC, upvotes DESC, created_at DESC, id ASC)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_challenge_keys_active_rating
  ON public.challenge_keys (downvotes ASC, upvotes DESC, created_at DESC, id ASC)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_challenge_keys_verified_pool
  ON public.challenge_keys (upvotes DESC, created_at DESC)
  WHERE is_active = true AND upvotes >= 2;

-- 2. Single-query aggregate RPC for /api/stats (avoids scanning full rows into Node)
CREATE OR REPLACE FUNCTION public.get_challenge_keys_stats()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total_keys', COUNT(*)::BIGINT,
    'active_keys', COUNT(*)::BIGINT,
    'total_copies', COALESCE(SUM(COALESCE(copies_count, 0)), 0)::BIGINT,
    'total_upvotes', COALESCE(SUM(COALESCE(upvotes, 0)), 0)::BIGINT,
    'total_downvotes', COALESCE(SUM(COALESCE(downvotes, 0)), 0)::BIGINT
  )
  FROM public.challenge_keys
  WHERE is_active = true;
$$;

-- 3. Lock down RLS & table privileges on public.challenge_keys for anon & authenticated
ALTER TABLE public.challenge_keys ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'challenge_keys'
  ) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.challenge_keys', r.policyname);
  END LOOP;
END $$;

REVOKE ALL ON TABLE public.challenge_keys FROM anon, authenticated;

-- 4. Restrict RPC execution strictly to server-side service_role
REVOKE ALL ON FUNCTION public.get_challenge_keys_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_challenge_keys_stats() TO service_role;

REVOKE ALL ON FUNCTION public.increment_copy(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_copy(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.cast_vote(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cast_vote(UUID, TEXT) TO service_role;

-- 5. Verification output (expected: 0 policies, false for anon privileges, live stats JSON)
SELECT
  has_table_privilege('anon', 'public.challenge_keys', 'SELECT') AS anon_can_select,
  has_table_privilege('anon', 'public.challenge_keys', 'INSERT') AS anon_can_insert,
  has_table_privilege('anon', 'public.challenge_keys', 'UPDATE') AS anon_can_update,
  (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'challenge_keys') AS remaining_public_policies,
  public.get_challenge_keys_stats() AS live_stats;
