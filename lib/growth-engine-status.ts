import type { GrowthMilestone, GrowthMilestoneStatus } from "@/lib/growth-engine";

/** The order a status view reads in: what is moving, what needs the client, what is next, what is done. */
export const MILESTONE_GROUP_ORDER: GrowthMilestoneStatus[] = ["in_progress", "waiting", "planned", "complete"];

export type StatusAudience = "client" | "admin";

const GROUP_LABELS: Record<StatusAudience, Record<GrowthMilestoneStatus, string>> = {
  client: {
    in_progress: "In progress",
    waiting: "Needs your input",
    planned: "Coming up",
    complete: "Done",
  },
  admin: {
    in_progress: "In progress",
    waiting: "Waiting on client",
    planned: "Planned",
    complete: "Done",
  },
};

export function milestoneGroupLabel(status: GrowthMilestoneStatus, audience: StatusAudience) {
  return GROUP_LABELS[audience][status];
}

/** Client-facing owner wording. Admin screens show the stored value. */
export function milestoneOwnerLabel(owner: GrowthMilestone["owner"], audience: StatusAudience) {
  if (audience === "admin") return owner;
  if (owner === "Client") return "You";
  if (owner === "Shared") return "Together";
  return "Growth Engine team";
}

export function normaliseMilestones(value: unknown): GrowthMilestone[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is GrowthMilestone =>
      Boolean(item) && typeof item === "object" && typeof (item as GrowthMilestone).title === "string",
  ).map((item) => ({
    ...item,
    status: MILESTONE_GROUP_ORDER.includes(item.status) ? item.status : "planned",
  }));
}

export interface MilestoneSummary {
  total: number;
  complete: number;
  inProgress: number;
  waiting: number;
  planned: number;
  /** Whole-number overall progress: weighted when milestones carry weight/progress, else the share complete. */
  percent: number;
  /** True when percent comes from milestone weights and progress (matches a workstream tracker). */
  weighted: boolean;
  /** The first milestone still moving, else the first waiting, else the first planned. */
  next: GrowthMilestone | null;
  groups: { status: GrowthMilestoneStatus; items: GrowthMilestone[] }[];
}

export function summariseMilestones(value: unknown): MilestoneSummary {
  const milestones = normaliseMilestones(value);
  const byStatus = (status: GrowthMilestoneStatus) => milestones.filter((m) => m.status === status);
  const groups = MILESTONE_GROUP_ORDER.map((status) => ({ status, items: byStatus(status) })).filter((g) => g.items.length);
  const complete = byStatus("complete").length;
  const weighted = milestones.some((m) => typeof m.weight === "number" || typeof m.progress === "number");
  const progressOf = (m: GrowthMilestone) =>
    m.status === "complete" ? 100 : typeof m.progress === "number" ? Math.max(0, Math.min(100, m.progress)) : 0;
  const weightOf = (m: GrowthMilestone) => (typeof m.weight === "number" ? Math.max(0, m.weight) : 1);
  const totalWeight = milestones.reduce((sum, m) => sum + weightOf(m), 0);
  const percent = !milestones.length
    ? 0
    : weighted
      ? totalWeight
        ? Math.round(milestones.reduce((sum, m) => sum + weightOf(m) * progressOf(m), 0) / totalWeight)
        : 0
      : Math.round((complete / milestones.length) * 100);
  const next = byStatus("in_progress")[0] || byStatus("waiting")[0] || byStatus("planned")[0] || null;
  return {
    total: milestones.length,
    complete,
    inProgress: byStatus("in_progress").length,
    waiting: byStatus("waiting").length,
    planned: byStatus("planned").length,
    percent,
    weighted,
    next,
    groups,
  };
}

/** Status glyph tone per milestone status, matching the flat admin StatusIcon semantics. */
export function milestoneTone(status: GrowthMilestoneStatus): "open" | "running" | "decide" | "ok" {
  if (status === "complete") return "ok";
  if (status === "in_progress") return "running";
  if (status === "waiting") return "decide";
  return "open";
}
