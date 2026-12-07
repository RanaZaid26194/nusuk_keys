-- ==============================================================================
-- Integrity Migration (run AFTER supabase_atomic_counters.sql + supabase_proxy_lockdown.sql)
-- 1. Server-side vote de-duplication (one vote per voter per key)
-- 2. Exact rating ordering + fully paginated Verified tab (generated columns)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Vote ledger: unique (key_id, voter_hash) so the RPC can reject double votes
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenge_key_votes (
  key_id     UUID        NOT NULL REFERENCES public.challenge_keys(id) ON DELETE CASCADE,
  voter_hash TEXT        NOT NULL,
  vote_type  TEXT        NOT NULL CHECK (vote_type IN ('UP', 'DOWN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (key_id, voter_hash)
);

ALTER TABLE public.challenge_key_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.challenge_key_votes FROM anon, authenticated;

-- Total vote count per key, capped by actual usage: idempotent insert + conditional increment.
-- `p_voter_hash` is a server-computed HMAC (never the raw IP/cookie), so the ledger holds no PII.
CREATE OR REPLACE FUNCTION public.cast_vote(p_key_id UUID, p_type TEXT, p_voter_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_upvotes INT;
  v_downvotes INT;
  v_inserted INT := 0;
BEGIN
  IF p_type NOT IN ('UP', 'DOWN') THEN
    RAISE EXCEPTION 'Invalid vote type: %. Must be UP or DOWN.', p_type;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.challenge_keys WHERE id = p_key_id AND is_active = true
  ) THEN
    RETURN jsonb_build_object('ok', false, 'not_found', true);
  END IF;

  IF p_voter_hash IS NOT NULL AND length(p_voter_hash) BETWEEN 16 AND 128 THEN
    INSERT INTO public.challenge_key_votes (key_id, voter_hash, vote_type)
    VALUES (p_key_id, p_voter_hash, p_type)
    ON CONFLICT (key_id, voter_hash) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted = 0 THEN
      SELECT upvotes, downvotes INTO v_upvotes, v_downvotes
      FROM public.challenge_keys WHERE id = p_key_id;
      RETURN jsonb_build_object(
        'ok', true,
        'already_voted', true,
        'upvotes', COALESCE(v_upvotes, 0),
        'downvotes', COALESCE(v_downvotes, 0)
      );
    END IF;
  ELSE
    -- Caller without a voter hash (legacy clients): increment without ledger entry
    v_inserted := 1;
  END IF;

  IF p_type = 'UP' THEN
    UPDATE public.challenge_keys
    SET upvotes = COALESCE(upvotes, 0) + 1,
        last_verified_at = NOW()
    WHERE id = p_key_id AND is_active = true
    RETURNING upvotes, downvotes INTO v_upvotes, v_downvotes;
  ELSE
    UPDATE public.challenge_keys
    SET downvotes = COALESCE(downvotes, 0) + 1,
        last_verified_at = NOW()
    WHERE id = p_key_id AND is_active = true
    RETURNING upvotes, downvotes INTO v_upvotes, v_downvotes;
  END IF;

  IF v_upvotes IS NULL THEN
    -- Key vanished or was deactivated between the existence check and the update:
    -- remove our ledger entry so the voter is not permanently locked out.
    IF p_voter_hash IS NOT NULL AND length(p_voter_hash) BETWEEN 16 AND 128 THEN
      DELETE FROM public.challenge_key_votes
      WHERE key_id = p_key_id AND voter_hash = p_voter_hash;
    END IF;
    RETURN jsonb_build_object('ok', false, 'not_found', true);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'already_voted', false,
    'upvotes', v_upvotes,
    'downvotes', v_downvotes
  );
END;
$$;

-- Server-only execution (same policy as the rest of the RPC surface)
REVOKE ALL ON FUNCTION public.cast_vote(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cast_vote(UUID, TEXT, TEXT) TO service_role;

-- Legacy 2-arg overload: keep for rollback safety, but never re-grant it publicly.
REVOKE ALL ON FUNCTION public.cast_vote(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cast_vote(UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.increment_copy(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_copy(UUID) TO service_role;

-- ------------------------------------------------------------------------------
-- 2. Generated columns: exact success rate + verified flag (mirror getKeyStatus)
--    (brief table rewrite on add; negligible at this table size)
-- ------------------------------------------------------------------------------
ALTER TABLE public.challenge_keys
  ADD COLUMN IF NOT EXISTS success_rate INTEGER
  GENERATED ALWAYS AS (
    CASE
      WHEN COALESCE(upvotes, 0) + COALESCE(downvotes, 0) = 0 THEN 100
      ELSE ROUND(
        100.0 * COALESCE(upvotes, 0)
        / (COALESCE(upvotes, 0) + COALESCE(downvotes, 0))
      )::INTEGER
    END
  ) STORED;

ALTER TABLE public.challenge_keys
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN
  GENERATED ALWAYS AS (
    COALESCE(downvotes, 0) <= COALESCE(upvotes, 0) + 3
    AND COALESCE(upvotes, 0) >= 2
    AND (
      CASE
        WHEN COALESCE(upvotes, 0) + COALESCE(downvotes, 0) = 0 THEN 100
        ELSE ROUND(
          100.0 * COALESCE(upvotes, 0)
          / (COALESCE(upvotes, 0) + COALESCE(downvotes, 0))
        )::INTEGER
      END
    ) >= 75
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_challenge_keys_active_success_rate
  ON public.challenge_keys (success_rate DESC, upvotes DESC, created_at DESC, id ASC)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_challenge_keys_verified_exact
  ON public.challenge_keys (upvotes DESC, created_at DESC, id ASC)
  WHERE is_active = true AND is_verified = true;

-- ------------------------------------------------------------------------------
-- 3. Verification output
-- ------------------------------------------------------------------------------
SELECT
  (SELECT COUNT(*) FROM public.challenge_key_votes) AS stored_vote_rows,
  (SELECT COUNT(*) FROM public.challenge_keys WHERE is_active = true AND is_verified = true) AS verified_keys,
  has_function_privilege('anon', 'public.cast_vote(uuid,text,text)', 'EXECUTE') AS anon_can_vote;
