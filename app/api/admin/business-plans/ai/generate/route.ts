import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { isClientActive } from "@/lib/client-lifecycle";
import { callSource, FathomError } from "@/lib/business-plan-ai/fathom";
import {
  buildSystemPrompt,
  buildUserPrompt,
  loadCatalogue,
  loadClientContext,
  loadExamplePlans,
  loadGuidance,
} from "@/lib/business-plan-ai/context";
import { parseDraft, resolveTrainings } from "@/lib/business-plan-ai/parse";
import { planApiKey, streamPlan } from "@/lib/business-plan-ai/claude";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Streams a business plan draft as NDJSON events:
 *   {t:"meta", draftId, lessons:{T01:{id,title}}}  {t:"status", message}  {t:"text", d}
 *   {t:"done", warnings}  {t:"error", message}
 * Nothing is saved to the client's plan here; Marc reviews the draft in the builder and saves it himself.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = (await request.json().catch(() => ({}))) as {
    clientId?: string;
    recordingId?: number;
    recordingTitle?: string;
    recordingDate?: string | null;
    notes?: string;
    instructions?: string;
  };
  const clientId = String(body.clientId || "");
  const recordingId = Number(body.recordingId);
  const notes = String(body.notes || "").trim();
  const instructions = String(body.instructions || "").slice(0, 4000);
  const fromFathom = Number.isSafeInteger(recordingId) && recordingId > 0;

  if (!clientId) return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  if (!fromFathom && notes.length < 200) {
    return NextResponse.json({ error: "Paste the full call notes (at least a few paragraphs)." }, { status: 400 });
  }
  if (!planApiKey()) return NextResponse.json({ error: "Claude is not connected to the portal" }, { status: 503 });
  if (!(await isClientActive(clientId))) {
    return NextResponse.json({ error: "Archived client records are read-only." }, { status: 409 });
  }

  const admin = createAdminClient();
  const client = await loadClientContext(admin, clientId);
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (evt: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(evt)}\n`));
        } catch {
          closed = true;
        }
      };

      let draftId: string | null = null;
      try {
        send({ t: "status", message: fromFathom ? "Reading the call from Fathom" : "Reading your notes" });
        const [catalogue, guidance, source] = await Promise.all([
          loadCatalogue(admin),
          loadGuidance(admin),
          fromFathom ? callSource(recordingId) : Promise.resolve(null),
        ]);
        const examples = await loadExamplePlans(admin, catalogue, clientId);

        const { data: row } = await admin
          .from("business_plan_ai_drafts")
          .insert({
            client_id: clientId,
            created_by: auth.userId,
            source: fromFathom
              ? { type: "fathom", recording_id: recordingId, title: body.recordingTitle || null, date: body.recordingDate || null }
              : { type: "notes" },
            instructions,
            guidance_version: guidance?.version ?? null,
            status: "generating",
          })
          .select("id")
          .single<{ id: string }>();
        draftId = row?.id ?? null;

        send({
          t: "meta",
          draftId,
          guidanceVersion: guidance?.version ?? null,
          lessons: Object.fromEntries(catalogue.lessons.map((l) => [l.code, { id: l.content_id, title: l.title }])),
        });
        send({ t: "status", message: "Planning the phases" });

        const result = await streamPlan({
          system: buildSystemPrompt(catalogue, examples, guidance?.guidance ?? null),
          user: buildUserPrompt({
            client,
            source: source
              ? { kind: "fathom", title: body.recordingTitle || "Onboarding call", date: body.recordingDate || null, ...source }
              : { kind: "notes", notes },
            instructions,
          }),
          onText: (d) => send({ t: "text", d }),
          signal: request.signal,
        });

        const parsed = parseDraft(result.text, { final: true });
        const unknownCodes = parsed.phases.flatMap((p) => p.trainings.map((t) => t.code)).filter((c) => !catalogue.codes[c]);
        const stored = {
          summary: parsed.summary,
          phases: parsed.phases.map((p) => ({ name: p.name, notes: p.notes, items: p.items, trainings: resolveTrainings(p.trainings, catalogue.codes) })),
        };
        const warnings: string[] = [];
        if (result.stopReason === "max_tokens") warnings.push("The draft hit its length limit, so the last phase may be cut short.");
        if (result.stopReason === "refusal") warnings.push("Claude declined part of this draft. Check it carefully.");
        if (unknownCodes.length) warnings.push(`${unknownCodes.length} suggested training link${unknownCodes.length === 1 ? "" : "s"} did not match the library and were left out.`);
        if (!parsed.phases.length) warnings.push("No phases came back. Try again or paste the notes instead.");

        if (draftId) {
          await admin
            .from("business_plan_ai_drafts")
            .update({
              draft: stored,
              model: result.model,
              input_tokens: result.inputTokens,
              output_tokens: result.outputTokens,
              cost_pence: result.costPence,
              status: parsed.phases.length ? "generated" : "failed",
              error: parsed.phases.length ? null : "no_phases",
            })
            .eq("id", draftId);
        }
        send({ t: "done", warnings });
      } catch (error) {
        const message =
          error instanceof FathomError
            ? error.message
            : request.signal.aborted
              ? "Stopped"
              : "The draft could not be written. Try again in a minute.";
        console.error("business_plan_ai_generate_failed", error instanceof Error ? error.message : error);
        if (draftId) {
          await admin
            .from("business_plan_ai_drafts")
            .update({ status: "failed", error: (error instanceof Error ? error.message : String(error)).slice(0, 500) })
            .eq("id", draftId);
        }
        send({ t: "error", message });
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            /* already closed by the client */
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
