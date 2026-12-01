import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireGrowthManager, type GrowthNote } from "@/lib/growth-engine";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Internal notes on a Growth Engine client. Admin only; no portal route ever reads this table. */
async function loadNotes(clientId: string): Promise<GrowthNote[] | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("cbb_growth_notes")
    .select("id, client_id, author_id, body, created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return null;
  const authorIds = [...new Set((data || []).map((note) => note.author_id).filter(Boolean))] as string[];
  const { data: authors } = authorIds.length
    ? await admin.from("users").select("id, full_name").in("id", authorIds)
    : { data: [] as { id: string; full_name: string | null }[] };
  const nameById = new Map((authors || []).map((author) => [author.id, author.full_name || ""]));
  return (data || []).map((note) => ({
    ...note,
    author_name: (note.author_id && nameById.get(note.author_id)) || "Team",
  }));
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ clientId: string }> }) {
  const viewer = await requireGrowthManager();
  if (!viewer.authorized) return NextResponse.json({ error: viewer.error }, { status: viewer.status });
  const { clientId } = await params;
  if (!UUID.test(clientId)) return NextResponse.json({ error: "Unknown client." }, { status: 404 });

  const notes = await loadNotes(clientId);
  if (!notes) return NextResponse.json({ error: "Notes could not be loaded." }, { status: 500 });
  return NextResponse.json({ notes, viewerId: viewer.userId });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ clientId: string }> }) {
  const viewer = await requireGrowthManager();
  if (!viewer.authorized) return NextResponse.json({ error: viewer.error }, { status: viewer.status });
  const { clientId } = await params;
  if (!UUID.test(clientId)) return NextResponse.json({ error: "Unknown client." }, { status: 404 });

  const body = await request.json().catch(() => null);
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 4000) : "";
  if (!text) return NextResponse.json({ error: "Write a note first." }, { status: 400 });

  const admin = createAdminClient();
  const { data: client } = await admin.from("client_profiles").select("id").eq("id", clientId).maybeSingle();
  if (!client) return NextResponse.json({ error: "Unknown client." }, { status: 404 });

  const { error } = await admin.from("cbb_growth_notes").insert({ client_id: clientId, author_id: viewer.userId, body: text });
  if (error) return NextResponse.json({ error: "The note could not be saved." }, { status: 500 });

  const notes = await loadNotes(clientId);
  return NextResponse.json({ notes: notes || [], viewerId: viewer.userId });
}

/** Authors can remove their own notes. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ clientId: string }> }) {
  const viewer = await requireGrowthManager();
  if (!viewer.authorized) return NextResponse.json({ error: viewer.error }, { status: viewer.status });
  const { clientId } = await params;
  const noteId = request.nextUrl.searchParams.get("id") || "";
  if (!UUID.test(clientId) || !UUID.test(noteId)) return NextResponse.json({ error: "Unknown note." }, { status: 404 });

  const admin = createAdminClient();
  const { data: deleted, error } = await admin
    .from("cbb_growth_notes")
    .delete()
    .eq("id", noteId)
    .eq("client_id", clientId)
    .eq("author_id", viewer.userId)
    .select("id");
  if (error) return NextResponse.json({ error: "The note could not be removed." }, { status: 500 });
  if (!deleted?.length) return NextResponse.json({ error: "Only the person who wrote a note can remove it." }, { status: 403 });

  const notes = await loadNotes(clientId);
  return NextResponse.json({ notes: notes || [], viewerId: viewer.userId });
}
