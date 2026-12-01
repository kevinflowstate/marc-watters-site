"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import GrowthNotes from "@/components/growth-engine/GrowthNotes";
import GrowthStatusView from "@/components/growth-engine/GrowthStatusView";
import { Icon } from "@/components/ops/workspace/WorkspaceUI";
import type { GrowthAdminClient } from "@/lib/growth-engine-admin";

/** Admin detail for one Growth Engine client: the status the client sees, plus the team's notes. */
export default function GrowthClientDrawer({ client, onClose }: { client: GrowthAdminClient; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.focus();
    }
  }, []);

  function close() {
    ref.current?.close();
    onClose();
  }

  const published = client.reports.filter((report) => report.status === "published");
  const drafts = client.reports.filter((report) => report.status === "draft").length;

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className="ws-drawer ws ge-drawer"
      aria-label={client.businessName || client.fullName}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === ref.current) close(); }}
    >
      <div className="ws-drawer-head">
        <div className="ws-drawer-crumb">
          <span>Growth Engine</span>
          <span className="ws-sep">/</span>
          <span>Live clients</span>
        </div>
        <button type="button" onClick={close} className="ws-btn ws-btn-quiet ws-btn-icon ws-focus ml-auto" aria-label="Close">
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="ws-drawer-body">
        <div>
          <h2 className="ws-drawer-title">{client.businessName || client.fullName}</h2>
          <p className="ws-caption mt-1">
            {client.fullName}
            {client.workspace?.strategy_title ? ` · ${client.workspace.strategy_title}` : ""}
            {drafts ? ` · ${drafts} draft report${drafts === 1 ? "" : "s"} to review` : ""}
          </p>
        </div>

        <div className="ge-status-stack ge-drawer-stack">
        <GrowthStatusView
          audience="admin"
          compact
          milestones={client.workspace?.implementation_milestones}
          reports={published}
          reportHref={() => `/admin/growth-engine/${client.id}`}
        />

        <GrowthNotes clientId={client.id} />
        </div>
      </div>

      <div className="ws-drawer-foot">
        <Link href={`/admin/growth-engine/${client.id}`} className="ws-btn ws-btn-primary ws-focus">
          Open full workspace
        </Link>
        <span className="ws-caption">Edit milestones, write reports and share files there.</span>
      </div>
    </dialog>
  );
}
