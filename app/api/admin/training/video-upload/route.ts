import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => null);
  if (typeof body?.name !== "string" || !/\.mp4$/i.test(body.name) ||
      !Number.isSafeInteger(body.size) || body.size < 1) {
    return NextResponse.json({ error: "Choose a non-empty MP4 file." }, { status: 400 });
  }
  const storage = createAdminClient().storage;
  const { data: bucket } = await storage.getBucket("lesson-media");
  if (!bucket || bucket.public) {
    return NextResponse.json({ error: "Private video storage is unavailable." }, { status: 503 });
  }
  if (body.size > (bucket.file_size_limit ?? 4 * 1024 ** 3)) {
    return NextResponse.json({ error: "This MP4 exceeds the lesson storage limit." }, { status: 413 });
  }
  const name = crypto.randomUUID() + ".mp4";
  const { data, error } = await storage.from("lesson-media").createSignedUploadUrl(`training/${name}`);
  if (error) return NextResponse.json({ error: "Could not start the upload. Try again." }, { status: 503 });
  return NextResponse.json({ name, token: data.token }, { headers: { "Cache-Control": "private, no-store" } });
}
