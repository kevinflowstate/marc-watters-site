import { redirect } from "next/navigation";
import ClientGrowthEngine from "@/components/growth-engine/ClientGrowthEngine";
import GrowthEngineOverview from "@/components/growth-engine/GrowthEngineOverview";
import { getClientGrowthAccess } from "@/lib/growth-engine";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Growth Engine members see their workspace (build progress and weekly reports).
 * Everyone else sees a short overview of what the Growth Engine includes and a way to book a call.
 * Membership is the active `cbb_growth_engine` entitlement, checked on the server.
 */
export default async function GrowthEnginePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=%2Fportal%2Fgrowth-engine");

  const access = await getClientGrowthAccess(user.id);
  return access.entitled ? <ClientGrowthEngine /> : <GrowthEngineOverview />;
}
