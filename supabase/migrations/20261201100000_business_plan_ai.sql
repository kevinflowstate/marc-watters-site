-- AI business plan drafts from onboarding calls, and the guidance Claude learns from Marc's edits.
-- Service-role only: RLS on, no policies. Admin routes read and write through the service client.

CREATE TABLE IF NOT EXISTS public.business_plan_ai_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES public.client_profiles(id) ON DELETE CASCADE,
  created_by UUID,
  -- { "type": "fathom", "recording_id": 123, "title": "...", "date": "..." } or { "type": "notes" }
  source JSONB NOT NULL DEFAULT '{}'::jsonb,
  instructions TEXT NOT NULL DEFAULT '',
  -- Parsed draft as generated: { summary, phases: [{ name, notes, items: [], trainings: [{ content_id, why }] }] }
  draft JSONB,
  guidance_version INTEGER,
  model TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_pence NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'generating'
    CHECK (status IN ('generating', 'generated', 'failed', 'saved', 'learned')),
  error TEXT,
  plan_id UUID,
  -- What Marc changed between the draft and the saved plan, used for learning.
  diff JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  saved_at TIMESTAMPTZ,
  learned_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_bp_ai_drafts_client ON public.business_plan_ai_drafts(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bp_ai_drafts_plan ON public.business_plan_ai_drafts(plan_id);

-- Versioned learned guidance. The highest version is current; history is kept so a bad lesson can be rolled back.
CREATE TABLE IF NOT EXISTS public.business_plan_ai_guidance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version INTEGER NOT NULL UNIQUE,
  guidance TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  source_draft_id UUID REFERENCES public.business_plan_ai_drafts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.business_plan_ai_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_plan_ai_guidance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_plan_ai_drafts FROM anon, authenticated;
REVOKE ALL ON public.business_plan_ai_guidance FROM anon, authenticated;
