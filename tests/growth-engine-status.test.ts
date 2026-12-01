import { describe, expect, it } from "vitest";
import {
  milestoneGroupLabel,
  milestoneOwnerLabel,
  normaliseMilestones,
  summariseMilestones,
} from "../lib/growth-engine-status";

const m = (id: string, status: string, owner = "Flow State") => ({ id, title: `Milestone ${id}`, owner, status });

describe("Growth Engine status summary", () => {
  it("counts progress and orders groups by what matters", () => {
    const summary = summariseMilestones([
      m("1", "complete"),
      m("2", "planned"),
      m("3", "waiting", "Client"),
      m("4", "in_progress"),
      m("5", "complete"),
    ]);
    expect(summary).toMatchObject({ total: 5, complete: 2, inProgress: 1, waiting: 1, planned: 1, percent: 40 });
    expect(summary.groups.map((group) => group.status)).toEqual(["in_progress", "waiting", "planned", "complete"]);
    expect(summary.next?.id).toBe("4");
  });

  it("falls back to waiting, then planned, for the next milestone", () => {
    expect(summariseMilestones([m("1", "planned"), m("2", "waiting")]).next?.id).toBe("2");
    expect(summariseMilestones([m("1", "complete"), m("2", "planned")]).next?.id).toBe("2");
    expect(summariseMilestones([m("1", "complete")]).next).toBeNull();
  });

  it("weights progress like the client's workstream tracker when weights are set", () => {
    const summary = summariseMilestones([
      { ...m("marketing", "in_progress"), weight: 45, progress: 20 },
      { ...m("website", "in_progress"), weight: 20, progress: 75 },
      { ...m("ai", "in_progress"), weight: 35, progress: 55 },
      { ...m("management", "planned"), weight: 0 },
      { ...m("discovery", "complete"), weight: 0 },
      { ...m("access", "waiting", "Client"), weight: 0 },
    ]);
    expect(summary.weighted).toBe(true);
    expect(summary.percent).toBe(43);
    expect(summary.complete).toBe(1);
  });

  it("treats missing or unknown data safely", () => {
    expect(summariseMilestones(null)).toMatchObject({ total: 0, percent: 0, next: null, groups: [] });
    expect(normaliseMilestones([m("1", "blocked"), null, { id: "x" }])).toEqual([
      { id: "1", title: "Milestone 1", owner: "Flow State", status: "planned" },
    ]);
  });

  it("uses positive client wording and plain admin wording", () => {
    expect(milestoneGroupLabel("waiting", "client")).toBe("Needs your input");
    expect(milestoneGroupLabel("waiting", "admin")).toBe("Waiting on client");
    expect(milestoneOwnerLabel("Client", "client")).toBe("You");
    expect(milestoneOwnerLabel("Flow State", "client")).toBe("Growth Engine team");
    expect(milestoneOwnerLabel("Flow State", "admin")).toBe("Flow State");
  });
});
