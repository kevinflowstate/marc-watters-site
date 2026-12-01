import Link from "next/link";
import "./growth-status.css";
import { StatusIcon, fullDate, when } from "@/components/ops/workspace/WorkspaceUI";
import type { GrowthMilestoneStatus } from "@/lib/growth-engine";
import {
  milestoneGroupLabel,
  milestoneOwnerLabel,
  milestoneTone,
  summariseMilestones,
  type StatusAudience,
} from "@/lib/growth-engine-status";

export interface StatusReportSummary {
  id: string;
  title: string;
  published_at: string | null;
  period_start?: string | null;
  period_end?: string | null;
}

const GROUP_COLOUR: Record<GrowthMilestoneStatus, string> = {
  in_progress: "var(--ws-accent-ink)",
  waiting: "var(--ws-decide)",
  planned: "var(--ws-ink-4)",
  complete: "var(--ws-ok)",
};

function shortDay(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * One status view for a Growth Engine client, shared by the client's own workspace
 * and the admin drawer so both see the same picture: progress, milestones in the order
 * they matter, and published weekly reports.
 */
export default function GrowthStatusView({
  milestones,
  reports,
  audience,
  reportHref,
  compact = false,
}: {
  milestones: unknown;
  /** Published reports only, newest first. */
  reports: StatusReportSummary[];
  audience: StatusAudience;
  reportHref?: (reportId: string) => string;
  compact?: boolean;
}) {
  const summary = summariseMilestones(milestones);
  const latest = reports[0];
  const waitingLabel = milestoneGroupLabel("waiting", audience);

  return (
    <div className="ge-status">
      <section className="ws-strip" aria-label="Progress summary">
        <div className="ws-stat is-static">
          <p className="ws-stat-l">Progress</p>
          <p className="ws-stat-n">
            {!summary.total ? "-" : summary.weighted ? `${summary.percent}%` : `${summary.complete} of ${summary.total}`}
          </p>
          <p className="ws-stat-s">
            {!summary.total
              ? "Plan being set up"
              : summary.weighted
                ? `${summary.complete} of ${summary.total} milestones done`
                : `${summary.percent}% complete`}
          </p>
        </div>
        <div className="ws-stat is-static">
          <p className="ws-stat-l">In progress</p>
          <p className="ws-stat-n">{summary.inProgress}</p>
          <p className="ws-stat-s ge-status-clip">{summary.next ? `Next: ${summary.next.title}` : "Nothing under way yet"}</p>
        </div>
        <div className="ws-stat is-static">
          <p className="ws-stat-l">{waitingLabel}</p>
          <p className="ws-stat-n">{summary.waiting}</p>
          <p className={`ws-stat-s ${summary.waiting ? "is-accent" : ""}`}>
            {summary.waiting ? (audience === "client" ? "See below" : "Chase with the client") : "All clear"}
          </p>
        </div>
        <div className="ws-stat is-static">
          <p className="ws-stat-l">Weekly reports</p>
          <p className="ws-stat-n">{reports.length}</p>
          <p className="ws-stat-s" title={latest?.published_at ? fullDate(latest.published_at) : undefined}>
            {latest?.published_at ? `Latest ${when(latest.published_at)}` : audience === "client" ? "First one on its way" : "None published yet"}
          </p>
        </div>
      </section>

      <div className={compact ? "ge-status-stack" : "ge-status-cols"}>
        <section className="ws-panel" aria-labelledby="ge-status-build">
          <header className="ws-panel-head">
            <div className="min-w-0 flex-1">
              <h2 id="ge-status-build" className="ws-h2">{audience === "client" ? "What we're building for you" : "Build progress"}</h2>
            </div>
            {summary.total > 0 && <span className="ws-caption ws-num">{summary.percent}%</span>}
          </header>
          {summary.total > 0 && (
            <div className="ge-status-bar">
              <span className="ws-bar"><i style={{ width: `${summary.percent}%` }} /></span>
            </div>
          )}
          {summary.total === 0 ? (
            <p className="ws-caption ge-status-empty">
              {audience === "client" ? "Your build plan will appear here once it's agreed." : "No milestones yet. Add them in the full workspace."}
            </p>
          ) : (
            <div>
              {summary.groups.map((group) => (
                <div key={group.status}>
                  <div className="ws-group">
                    <span className="ws-dot" style={{ color: GROUP_COLOUR[group.status] }} />
                    {milestoneGroupLabel(group.status, audience)}
                    <span className="ws-cnt">{group.items.length}</span>
                  </div>
                  {group.items.map((milestone) => {
                    const sub = [
                      group.status !== "complete" && typeof milestone.progress === "number" && milestone.progress > 0
                        ? `${milestone.progress}%`
                        : "",
                      milestoneOwnerLabel(milestone.owner, audience),
                      milestone.targetDate ? `Target ${shortDay(milestone.targetDate)}` : "",
                    ].filter(Boolean).join(" · ");
                    return (
                      <div key={milestone.id} className={`ge-ms-row${group.status === "complete" ? " is-done" : ""}`}>
                        <StatusIcon tone={milestoneTone(group.status)} />
                        <span className="min-w-0">
                          <span className="ws-row-title ws-wrap">{milestone.title}</span>
                          {milestone.note && <span className="ws-row-sub ws-wrap">{milestone.note}</span>}
                        </span>
                        <span className="ws-caption ge-ms-meta">{sub}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="ws-panel" aria-labelledby="ge-status-reports">
          <header className="ws-panel-head">
            <h2 id="ge-status-reports" className="ws-h2">Weekly reports</h2>
          </header>
          {reports.length === 0 ? (
            <p className="ws-caption ge-status-empty">
              {audience === "client"
                ? "Your first weekly report will land here as soon as it's published."
                : "No published reports yet. Drafts are reviewed in the full workspace."}
            </p>
          ) : (
            <div>
              {reports.slice(0, compact ? 6 : 12).map((report, index) => {
                const href = reportHref?.(report.id);
                const inner = (
                  <>
                    <StatusIcon tone={index === 0 ? "running" : "closed"} />
                    <span className="min-w-0">
                      <span className="ws-row-title">{report.title}</span>
                      {report.period_start && report.period_end && (
                        <span className="ws-row-sub">{shortDay(report.period_start)} to {shortDay(report.period_end)}</span>
                      )}
                    </span>
                    <span className="ws-row-time" title={report.published_at ? fullDate(report.published_at) : undefined}>
                      {report.published_at ? when(report.published_at) : ""}
                    </span>
                  </>
                );
                return href ? (
                  <Link key={report.id} href={href} className="ws-row ws-focus no-underline">{inner}</Link>
                ) : (
                  <div key={report.id} className="ge-ms-row">{inner}</div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
