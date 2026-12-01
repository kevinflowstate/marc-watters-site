import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAccessibleModuleIds } from "@/lib/portal-training-access";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.mp4$/.test(file)) {
    return NextResponse.json({ error: "Video not found" }, { status: 404 });
  }

  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const admin = createAdminClient();
  const { data: viewer } = await admin.from("users").select("role").eq("id", user.id).single();
  if (viewer?.role !== "admin") {
    const { data: profile } = await admin.from("client_profiles").select("id")
      .eq("user_id", user.id).is("archived_at", null).maybeSingle();
    if (!profile) return NextResponse.json({ error: "Not assigned" }, { status: 403 });

    const allowed = await getAccessibleModuleIds(admin, profile.id);
    const { data: lessons } = await admin.from("module_content")
      .select("module_id, training_modules!inner(is_published)")
      .eq("training_modules.is_published", true)
      .eq("content_type", "video").eq("content_url", `/api/media/training-video/${file}`);
    if (!lessons?.some(({ module_id }) => allowed.has(module_id))) {
      return NextResponse.json({ error: "Not assigned" }, { status: 403 });
    }
  }

  const { data, error } = await admin.storage.from("lesson-media")
    .createSignedUrl(`training/${file}`, 3600);
  if (error) return NextResponse.json({ error: "Video unavailable" }, { status: 404 });
  return NextResponse.redirect(data.signedUrl, {
    status: 302, headers: { "Cache-Control": "private, no-store" },
  });
}
