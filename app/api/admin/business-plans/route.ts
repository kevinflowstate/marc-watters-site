import { requireAdmin } from "@/lib/admin-auth";
import { getClients, savePlan, completePlan } from "@/lib/admin-data";
import { notifyPortalUsers } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { isClientActive } from "@/lib/client-lifecycle";
import { NextResponse, after } from "next/server";
import { learnFromSavedPlan } from "@/lib/business-plan-ai/learn";

export const dynamic = "force-dynamic";
// Learning from an AI draft runs after the response and makes one Claude call.
export const maxDuration = 300;
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const clients = await getClients();

  const plans = clients.flatMap(client =>
    client.business_plan.map(plan => ({
      ...plan,
      client_name: client.name,
      client_id_profile: client.id,
      client_business: client.business_name,
      client_status: client.status,
    }))
  );

  const clientsWithoutPlan = clients
    .filter(c => !c.business_plan.some(p => p.status === "active"))
    .map(c => ({ id: c.id, name: c.name, business_name: c.business_name, status: c.status }));

  const allClients = clients.map(c => ({ id: c.id, name: c.name, business_name: c.business_name }));

  return NextResponse.json(
    { plans, clientsWithoutPlan, allClients },
    { headers: NO_STORE_HEADERS },
  );
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json();

  // If action is "complete", mark a plan as completed
  if (body.action === "complete" && body.plan_id) {
    const admin = createAdminClient();
    const { data: plan } = await admin.from("business_plans").select("client_id").eq("id", body.plan_id).maybeSingle();
    if (!plan || !(await isClientActive(plan.client_id))) {
      return NextResponse.json({ error: "Archived client records are read-only." }, { status: 409 });
    }
    const result = await completePlan(body.plan_id);
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  }

  // Otherwise, save/update a full plan
  if (!body.plan) {
    return NextResponse.json({ error: "plan is required" }, { status: 400 });
  }

  if (!(await isClientActive(body.plan.client_id))) {
    return NextResponse.json({ error: "Archived client records are read-only." }, { status: 409 });
  }

  const admin = createAdminClient();
  const { data: existingPlan } = await admin
    .from("business_plans")
    .select("id")
    .eq("id", body.plan.id)
    .maybeSingle<{ id: string }>();

  // An AI-drafted plan carries its draft id so learning can run after the save; it is not plan data.
  const aiDraftId: string | null =
    typeof body.plan.ai_draft_id === "string" ? body.plan.ai_draft_id : typeof body.ai_draft_id === "string" ? body.ai_draft_id : null;
  delete body.plan.ai_draft_id;

  const result = await savePlan(body.plan);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  const { data: clientProfile } = await admin
    .from("client_profiles")
    .select("user_id")
    .eq("id", body.plan.client_id)
    .single<{ user_id: string }>();

  // The plan started as an AI draft: once it is saved, compare Marc's final plan with the draft
  // and fold what he changed into the guidance for the next draft. Runs after the response.
  const savedPlanId = result.planId || body.plan.id;
  if (aiDraftId && savedPlanId) {
    after(async () => {
      try {
        await learnFromSavedPlan(createAdminClient(), aiDraftId, savedPlanId);
      } catch (error) {
        console.error("business_plan_ai_learn_failed", error instanceof Error ? error.message : error);
      }
    });
  }

  if (clientProfile?.user_id) {
    const created = !existingPlan;
    const title = created ? "Business plan issued" : "Business plan updated";
    await notifyPortalUsers(admin, [{
      userId: clientProfile.user_id,
      title,
      message: created
        ? "Marc has issued your business plan. Open the portal to review it."
        : "Marc has updated your business plan. Open the portal to review the latest version.",
      link: "/portal/plan",
      pushTag: `business-plan-${body.plan.id}`,
    }]);
  }

  return NextResponse.json(
    {
      success: true,
      planId: result.planId,
      phaseCount: result.phaseCount,
      itemCount: result.itemCount,
      trainingLinkCount: result.trainingLinkCount,
      pdfUrl: result.pdfUrl,
    },
    { headers: NO_STORE_HEADERS },
  );
}
