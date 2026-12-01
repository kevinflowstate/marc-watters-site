import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { FathomError, recentCalls } from "@/lib/business-plan-ai/fathom";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Last three Fathom recordings for the "Search Fathom" step, client-matched calls first. */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const url = new URL(request.url);
  const clientId = url.searchParams.get("clientId") || "";
  const limit = Math.min(10, Math.max(1, Number(url.searchParams.get("limit")) || 3));
  const admin = createAdminClient();
  const { data: profile } = await admin.from("client_profiles").select("user_id").eq("id", clientId).maybeSingle<{ user_id: string }>();
  if (!profile) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const { data: user } = await admin.from("users").select("email, full_name").eq("id", profile.user_id).maybeSingle<{ email: string | null; full_name: string | null }>();

  try {
    const calls = await recentCalls({ emails: user?.email ? [user.email] : [], name: user?.full_name || "" }, { limit });
    return NextResponse.json(
      { calls: calls.map((c) => ({ recording_id: c.recording_id, title: c.title, started_at: c.started_at, duration_minutes: c.duration_minutes, share_url: c.share_url, matches_client: c.matches_client })) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const status = error instanceof FathomError ? error.status : 502;
    const message = error instanceof FathomError ? error.message : "Could not reach Fathom";
    return NextResponse.json({ error: message }, { status });
  }
}
