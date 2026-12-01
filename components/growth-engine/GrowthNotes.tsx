"use client";

import { useCallback, useEffect, useState } from "react";
import "./growth-status.css";
import { SkeletonRows, fullDate, when } from "@/components/ops/workspace/WorkspaceUI";
import { useToast } from "@/components/ui/Toast";
import type { GrowthNote } from "@/lib/growth-engine";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "T";
}

/** Internal notes on one Growth Engine client, for Kevin, Marc and Eimear. Never shown to the client. */
export default function GrowthNotes({ clientId }: { clientId: string }) {
  const { toast } = useToast();
  const [notes, setNotes] = useState<GrowthNote[] | null>(null);
  const [viewerId, setViewerId] = useState("");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const apply = useCallback((data: { notes?: GrowthNote[]; viewerId?: string } | null) => {
    setNotes(Array.isArray(data?.notes) ? data.notes : []);
    setViewerId(data?.viewerId || "");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/growth-engine/clients/${clientId}/notes`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || "Notes could not be loaded.");
        apply(data);
      })
      .catch((loadError) => {
        if ((loadError as Error).name !== "AbortError") setError((loadError as Error).message);
      });
    return () => controller.abort();
  }, [clientId, apply]);

  async function add() {
    const body = draft.trim();
    if (!body) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/growth-engine/clients/${clientId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "The note could not be saved.");
      apply(data);
      setDraft("");
      toast("Note added");
    } catch (saveError) {
      toast((saveError as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove(noteId: string) {
    const response = await fetch(`/api/admin/growth-engine/clients/${clientId}/notes?id=${noteId}`, { method: "DELETE" });
    const data = await response.json().catch(() => null);
    if (!response.ok) return toast(data?.error || "The note could not be removed.", "error");
    apply(data);
    toast("Note removed");
  }

  return (
    <section className="ws-panel" aria-labelledby={`ge-notes-${clientId}`}>
      <header className="ws-panel-head">
        <div className="min-w-0 flex-1">
          <h2 id={`ge-notes-${clientId}`} className="ws-h2">Team notes</h2>
          <p className="ws-caption">Only Kevin, Marc and Eimear see these.</p>
        </div>
        {notes && notes.length > 0 && <span className="ws-caption">{notes.length}</span>}
      </header>
      <div className="ge-notes-form">
        <label className="sr-only" htmlFor={`ge-note-input-${clientId}`}>New note</label>
        <textarea
          id={`ge-note-input-${clientId}`}
          className="ws-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void add();
            }
          }}
          placeholder="What happened, what was agreed, what's next."
          maxLength={4000}
        />
        <div className="ge-notes-form-foot">
          <button type="button" className="ws-btn ws-btn-primary ws-focus" disabled={saving || !draft.trim()} onClick={() => void add()}>
            {saving ? "Saving..." : "Add note"}
          </button>
          <span className="ws-caption">Cmd + Enter to add</span>
        </div>
      </div>
      {error ? (
        <p className="ws-caption ge-status-empty">{error}</p>
      ) : !notes ? (
        <SkeletonRows count={2} />
      ) : notes.length === 0 ? (
        <p className="ws-caption ge-status-empty">No notes yet.</p>
      ) : (
        <div>
          {notes.map((note) => (
            <article key={note.id} className="ge-note">
              <span className="ws-avatar is-sm" aria-hidden>{initials(note.author_name)}</span>
              <div className="min-w-0">
                <div className="ge-note-head">
                  <span className="ge-note-who">{note.author_name.split(/\s+/)[0]}</span>
                  <span className="ws-caption" title={fullDate(note.created_at)}>{when(note.created_at)}</span>
                  {note.author_id === viewerId && (
                    <button type="button" className="ws-btn ws-btn-quiet ws-btn-sm ws-focus ge-note-del" onClick={() => void remove(note.id)}>
                      Remove
                    </button>
                  )}
                </div>
                <p className="ge-note-body">{note.body}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
