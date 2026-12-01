"use client";

import { useRef, useState } from "react";
import { Chip, Icon, when } from "@/components/ops/workspace/WorkspaceUI";

export type AiLessons = Record<string, { id: string; title: string }>;

type Call = {
  recording_id: number;
  title: string;
  started_at: string | null;
  duration_minutes: number | null;
  share_url: string | null;
  matches_client: boolean;
};

type Step = "idle" | "searching" | "calls" | "notes";

export type AiStreamHandlers = {
  onStart: (label: string) => void;
  onMeta: (meta: { draftId: string | null; lessons: AiLessons; guidanceVersion: number | null }) => void;
  onStatus: (message: string) => void;
  onText: (fullText: string) => void;
  onDone: (warnings: string[]) => void;
  onError: (message: string) => void;
};

/**
 * First step of a new plan: find the onboarding call in Fathom (or paste notes) and stream a draft
 * from Claude into the builder. Nothing is saved until Marc saves the plan.
 */
export default function PlanAiStart({
  clientId,
  handlers,
  onSkip,
  abortRef,
}: {
  clientId: string;
  handlers: AiStreamHandlers;
  onSkip: () => void;
  abortRef: React.MutableRefObject<AbortController | null>;
}) {
  const [step, setStep] = useState<Step>("idle");
  const [calls, setCalls] = useState<Call[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [instructions, setInstructions] = useState("");
  const [showInstructions, setShowInstructions] = useState(false);
  const searchSeq = useRef(0);

  async function searchFathom(limit = 3) {
    const seq = ++searchSeq.current;
    setStep("searching");
    setError(null);
    try {
      const res = await fetch(`/api/admin/business-plans/ai/calls?clientId=${encodeURIComponent(clientId)}&limit=${limit}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (seq !== searchSeq.current) return;
      if (!res.ok) throw new Error(data.error || "Could not reach Fathom");
      setCalls(data.calls || []);
      setStep("calls");
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setError(e instanceof Error ? e.message : "Could not reach Fathom");
      setStep("idle");
    }
  }

  async function generate(source: { recordingId: number; recordingTitle: string; recordingDate: string | null } | { notes: string }, label: string) {
    const controller = new AbortController();
    abortRef.current = controller;
    handlers.onStart(label);

    let text = "";
    let finished = false;
    try {
      const res = await fetch("/api/admin/business-plans/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, instructions, ...source }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "The draft could not be started");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let pending = false;
      const flush = () => {
        pending = false;
        handlers.onText(text);
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          let evt: { t: string; [k: string]: unknown };
          try {
            evt = JSON.parse(line);
          } catch {
            continue;
          }
          if (evt.t === "text") {
            text += String(evt.d ?? "");
            // One builder update per frame keeps the stream smooth on long plans.
            if (!pending) {
              pending = true;
              requestAnimationFrame(flush);
            }
          } else if (evt.t === "meta") {
            handlers.onMeta({
              draftId: (evt.draftId as string) ?? null,
              lessons: (evt.lessons as AiLessons) || {},
              guidanceVersion: (evt.guidanceVersion as number) ?? null,
            });
          } else if (evt.t === "status") {
            handlers.onStatus(String(evt.message ?? ""));
          } else if (evt.t === "done") {
            finished = true;
            handlers.onText(text);
            handlers.onDone((evt.warnings as string[]) || []);
          } else if (evt.t === "error") {
            finished = true;
            handlers.onText(text);
            handlers.onError(String(evt.message ?? "The draft could not be written"));
          }
        }
      }
      if (!finished) {
        handlers.onText(text);
        handlers.onError("The connection dropped before the draft finished. What arrived is below.");
      }
    } catch (e) {
      if (controller.signal.aborted) {
        handlers.onText(text);
        handlers.onError("Stopped. What was written so far is below.");
      } else {
        handlers.onError(e instanceof Error ? e.message : "The draft could not be written");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  const notesReady = notes.trim().length >= 200;

  return (
    <section className="ws-pd" aria-label="Draft the plan from the onboarding call">
      <div className="ws-pd-top">
        <span className="ws-pd-mark" aria-hidden="true">
          <Icon name="sparkle" size={16} />
        </span>
        <div className="ws-pd-copy">
          <h3 className="ws-pd-h">Draft from the onboarding call</h3>
          <p className="ws-pd-p">Claude writes the plan in your format and suggests training for each phase. You review it before anything is saved.</p>
        </div>
      </div>

      {error && (
        <div className="ws-note is-bad" role="alert">
          <Icon name="alert" size={15} />
          <span>{error}</span>
        </div>
      )}

      {(step === "calls" || step === "notes") && (
        <div className="ws-pd-instr">
          {showInstructions ? (
            <>
              <label className="ws-field-l" htmlFor="ai-instructions">Notes for Claude</label>
              <textarea
                id="ai-instructions"
                className="ws-input ws-bpb-ta"
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Optional. For example: assign the pricing and job costing trainings early, 6 month plan, his wife Sarah does the admin."
              />
            </>
          ) : (
            <button type="button" className="ws-pd-link ws-focus" onClick={() => setShowInstructions(true)}>
              <Icon name="plus" size={12} />
              Add notes for Claude (trainings to include, plan length)
            </button>
          )}
        </div>
      )}
      {step === "idle" && (
        <div className="ws-pd-acts">
          <button type="button" className="ws-btn ws-btn-primary ws-focus" onClick={() => searchFathom()}>
            <Icon name="play" size={13} />
            Search Fathom
          </button>
          <button type="button" className="ws-btn ws-focus" onClick={() => { setStep("notes"); setError(null); }}>
            Paste notes instead
          </button>
          <span className="flex-1" />
          <button type="button" className="ws-btn ws-btn-quiet ws-focus" onClick={onSkip}>
            Start blank
          </button>
        </div>
      )}

      {step === "searching" && (
        <div className="ws-pd-calls" role="status" aria-live="polite">
          <div className="ws-pd-searching">
            <span className="ws-pd-spin" aria-hidden="true" />
            <span>Finding your latest calls in Fathom</span>
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="ws-pd-call is-skel">
              <span className="ws-skel" style={{ width: `${46 + i * 12}%`, height: 10 }} />
              <span className="ws-skel" style={{ width: 90, height: 10 }} />
            </div>
          ))}
        </div>
      )}

      {step === "calls" && (
        <div className="ws-pd-calls">
          {calls.length === 0 ? (
            <p className="ws-pd-p">No recordings from the last four months. Paste the notes instead.</p>
          ) : (
            calls.map((call, i) => (
              <div key={call.recording_id} className="ws-pd-call" style={{ animationDelay: `${i * 60}ms` }}>
                <div className="ws-pd-call-main">
                  <span className="ws-pd-call-t">{call.title}</span>
                  <span className="ws-pd-call-m">
                    {call.started_at ? when(call.started_at) : "Date unknown"}
                    {call.duration_minutes ? ` · ${call.duration_minutes} min` : ""}
                    {call.matches_client && <Chip tone="ok">With this client</Chip>}
                  </span>
                </div>
                <button
                  type="button"
                  className="ws-btn ws-btn-primary ws-btn-sm ws-focus"
                  onClick={() =>
                    generate(
                      { recordingId: call.recording_id, recordingTitle: call.title, recordingDate: call.started_at },
                      call.title,
                    )
                  }
                >
                  <Icon name="sparkle" size={13} />
                  Create plan
                </button>
              </div>
            ))
          )}
          <div className="ws-pd-acts">
            {calls.length >= 3 && calls.length < 8 && (
              <button type="button" className="ws-btn ws-btn-quiet ws-btn-sm ws-focus" onClick={() => searchFathom(8)}>
                <Icon name="history" size={13} />
                Show older calls
              </button>
            )}
            <button type="button" className="ws-btn ws-btn-quiet ws-btn-sm ws-focus" onClick={() => setStep("notes")}>
              Paste notes instead
            </button>
            <span className="flex-1" />
            <button type="button" className="ws-btn ws-btn-quiet ws-btn-sm ws-focus" onClick={onSkip}>
              Start blank
            </button>
          </div>
        </div>
      )}

      {step === "notes" && (
        <div className="ws-pd-calls">
          <textarea
            className="ws-input ws-pd-notes"
            rows={8}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Paste the Fathom notes or transcript from the onboarding call"
            aria-label="Onboarding call notes"
          />
          <div className="ws-pd-acts">
            <button
              type="button"
              className="ws-btn ws-btn-primary ws-focus"
              disabled={!notesReady}
              onClick={() => generate({ notes }, "your notes")}
            >
              <Icon name="sparkle" size={13} />
              Create plan
            </button>
            <button type="button" className="ws-btn ws-focus" onClick={() => searchFathom()}>
              Search Fathom instead
            </button>
            <span className="flex-1" />
            {!notesReady && notes.trim() && <span className="ws-caption">Paste the full notes</span>}
          </div>
        </div>
      )}

    </section>
  );
}
