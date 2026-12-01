-- Growth Engine admin notes (Kevin, 1 Dec 2026).
-- Kevin, Marc and Eimear keep running notes on each Growth Engine client from
-- Admin > Growth Engine. Notes are internal: never returned by any portal route.
-- Service role only: the admin API checks the signed-in admin before reading or writing.

CREATE TABLE IF NOT EXISTS public.cbb_growth_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.client_profiles(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS cbb_growth_notes_client ON public.cbb_growth_notes(client_id, created_at DESC);

ALTER TABLE public.cbb_growth_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cbb_growth_notes FROM anon, authenticated;
