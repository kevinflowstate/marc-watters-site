"use client";

import { useEffect, useState } from "react";
import GrowthStatusView from "@/components/growth-engine/GrowthStatusView";
import { WsNotice as InlineNotice, WsPageSkeleton as PageSkeleton } from "@/components/portal/WsState";
import type { GrowthAsset, GrowthReport, GrowthWorkspace } from "@/lib/growth-engine";

type GrowthResponse =
  | { entitled: false }
  | { entitled: true; workspace: GrowthWorkspace | null; reports: GrowthReport[]; assets: GrowthAsset[] };

/** The Growth Engine member's workspace: build progress and weekly reports, the same view the team sees. */
export default function ClientGrowthEngine() {
  const [data, setData] = useState<GrowthResponse | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setError("");
      try {
        const response = await fetch("/api/portal/growth-engine", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("load failed");
        setData(await response.json());
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError("We couldn't load your Growth Engine workspace. Please try again.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [reloadKey]);

  if (!data && !error) return <PageSkeleton rows={4} />;

  if (error || !data?.entitled) {
    return (
      <div className="ws ws-page">
        <InlineNotice
          tone="error"
          action={<button type="button" onClick={() => setReloadKey((key) => key + 1)} className="ws-btn ws-btn-sm ws-focus">Try again</button>}
        >
          {error || "We couldn't load your Growth Engine workspace. Please try again."}
        </InlineNotice>
      </div>
    );
  }

  const workspace = data.workspace;

  return (
    <div className="ws ws-page">
      <header className="ws-ph">
        <div className="min-w-0">
          <h1 className="ws-title">Growth Engine</h1>
          <p className="ws-meta mt-1 max-w-2xl">
            {workspace?.strategy_title ? `${workspace.strategy_title} ` : ""}
            Your build progress and weekly reports, kept up to date by the team.
          </p>
        </div>
      </header>

      <GrowthStatusView
        audience="client"
        milestones={workspace?.implementation_milestones}
        reports={data.reports}
        reportHref={(id) => `/portal/growth-engine/reports/${id}`}
      />

      {data.assets.length > 0 && (
        <section className="ws-panel" aria-labelledby="ge-files">
          <header className="ws-panel-head">
            <h2 id="ge-files" className="ws-h2">Shared with you</h2>
          </header>
          <div>
            {data.assets.map((asset) => (
              <a key={asset.id} href={`/api/portal/growth-engine/assets/${asset.id}/download`} className="ws-row ws-focus no-underline">
                <span />
                <span className="min-w-0">
                  <span className="ws-row-title">{asset.title}</span>
                  <span className="ws-row-sub">{asset.original_name || asset.mime_type || "Document"}</span>
                </span>
                <span className="ws-link">Download</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
