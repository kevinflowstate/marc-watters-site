"use client";

import { useState, useEffect, useRef } from "react";
import type { BusinessPlan, BusinessPlanPhase, TrainingModule, BusinessPlanFormConfig } from "@/lib/types";
import {
  appendPlanItem,
  commitPlanItemDrafts,
} from "@/lib/business-plan-drafts";
import { createClient } from "@/lib/supabase/client";
import TrainingPicker from "./TrainingPicker";
import PlanAiStart, { type AiLessons, type AiStreamHandlers } from "./PlanAiStart";
import { completeTrainingItem, parseDraft } from "@/lib/business-plan-ai/parse";
import { Icon, StatusIcon } from "@/components/ops/workspace/WorkspaceUI";

interface BusinessPlanBuilderProps {
  clientId: string;
  existingPlan?: BusinessPlan;
  onSave: (plan: BusinessPlan) => void;
  onPdfUploaded?: () => void | Promise<void>;
  onCancel: () => void;
  saving?: boolean;
  error?: string | null;
}

function generateId() {
  return crypto.randomUUID();
}

type AiMode = "off" | "start" | "streaming" | "review";
type Suggestion = { id: string; title: string; why: string };
/** Marc's six month plans run about fourteen phases; only used to pace the progress bar. */
const EXPECTED_PHASES = 14;

/** The model sometimes opens the reason with the lesson title; the title is already shown. */
function stripTitle(why: string, title: string) {
  const w = why.trim();
  if (w.toLowerCase() === title.trim().toLowerCase()) return "";
  if (!w.toLowerCase().startsWith(title.trim().toLowerCase())) return w;
  const rest = w.slice(title.trim().length).replace(/^\s*[-:\u2013\u2014,.]\s*/, "");
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : "";
}

function noteRows(text: string) {
  return Math.min(12, Math.max(2, Math.ceil(text.length / 80) + (text.match(/\n/g)?.length ?? 0)));
}

function createEmptyPhase(orderIndex: number): BusinessPlanPhase {
  return {
    id: generateId(),
    name: `Phase ${orderIndex + 1}`,
    notes: "",
    order_index: orderIndex,
    items: [],
    linked_trainings: [],
  };
}

export default function BusinessPlanBuilder({
  clientId,
  existingPlan,
  onSave,
  onPdfUploaded,
  onCancel,
  saving = false,
  error = null,
}: BusinessPlanBuilderProps) {
  const [planId] = useState(() => existingPlan?.id || generateId());
  const [summary, setSummary] = useState(existingPlan?.summary || "");
  const [phases, setPhases] = useState<BusinessPlanPhase[]>(
    existingPlan?.phases.length ? existingPlan.phases : [createEmptyPhase(0)]
  );
  const [newItemTexts, setNewItemTexts] = useState<Record<string, string>>({});
  const [modules, setModules] = useState<TrainingModule[]>([]);
  const [contentLookup, setContentLookup] = useState<Map<string, { title: string }>>(new Map());
  const [bpConfig, setBpConfig] = useState<BusinessPlanFormConfig | null>(null);
  const [discoveryAnswers, setDiscoveryAnswers] = useState<Record<string, string>>(
    existingPlan?.discovery_answers || {}
  );
  const [pdfUrl, setPdfUrl] = useState(existingPlan?.pdf_url || "");
  const [uploading, setUploading] = useState(false);
  const [pdfUploadError, setPdfUploadError] = useState<string | null>(null);

  // AI draft from the onboarding call (new plans only).
  const [ai, setAi] = useState<AiMode>(existingPlan ? "off" : "start");
  const [aiLabel, setAiLabel] = useState("");
  const [aiStatus, setAiStatus] = useState("");
  const [aiDraftId, setAiDraftId] = useState<string | null>(null);
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion[]>>({});
  const [writingIdx, setWritingIdx] = useState(-1);
  const lessonsRef = useRef<AiLessons>({});
  const phaseIdsRef = useRef<string[]>([]);
  const itemIdsRef = useRef<Record<string, string>>({});
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const streaming = ai === "streaming";
  const aiPhases = ai === "streaming" || ai === "review";

  useEffect(() => () => abortRef.current?.abort(), []);

  // Follow the phase being written, unless Marc has scrolled up to read.
  useEffect(() => {
    if (!streaming || writingIdx < 1) return;
    const panel = panelRef.current;
    if (!panel || panel.scrollHeight - panel.scrollTop - panel.clientHeight > 480) return;
    panel.querySelector(`[data-phase-idx="${writingIdx}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [streaming, writingIdx]);

  function applyDraftText(text: string) {
    const parsed = parseDraft(text);
    const ids = phaseIdsRef.current;
    const itemIds = itemIdsRef.current;
    const lessons = lessonsRef.current;
    const nextSuggestions: Record<string, Suggestion[]> = {};
    const nextPhases = parsed.phases.map((p, i) => {
      if (!ids[i]) ids[i] = generateId();
      const id = ids[i];
      nextSuggestions[id] = p.trainings
        .map((t) => (lessons[t.code] ? { id: lessons[t.code].id, title: lessons[t.code].title, why: stripTitle(t.why, lessons[t.code].title) } : null))
        .filter((t): t is Suggestion => !!t)
        .filter((t, idx, all) => all.findIndex((o) => o.id === t.id) === idx);
      return {
        id,
        name: p.name,
        notes: p.notes,
        order_index: i,
        items: p.items.map((title, j) => {
          const key = `${i}:${j}`;
          if (!itemIds[key]) itemIds[key] = generateId();
          return { id: itemIds[key], category: p.name, title, completed: false };
        }),
        linked_trainings: [],
      };
    });
    setSummary(parsed.summary);
    setPhases(nextPhases);
    setSuggestions(nextSuggestions);
    setWritingIdx(parsed.phases.length - 1);
  }

  const aiHandlers: AiStreamHandlers = {
    onStart: (label) => {
      phaseIdsRef.current = [];
      itemIdsRef.current = {};
      setAiLabel(label);
      setAiStatus("Starting");
      setAiWarnings([]);
      setAiError(null);
      setAiDraftId(null);
      setSummary("");
      setPhases([]);
      setSuggestions({});
      setAi("streaming");
    },
    onMeta: ({ draftId, lessons }) => {
      lessonsRef.current = lessons;
      setAiDraftId(draftId);
    },
    onStatus: (message) => setAiStatus(message),
    onText: (text) => { if (text) applyDraftText(text); },
    onDone: (warnings) => {
      setAiWarnings(warnings);
      setWritingIdx(-1);
      setPhases((prev) => (prev.length ? prev : [createEmptyPhase(0)]));
      setAi("review");
    },
    onError: (message) => {
      setWritingIdx(-1);
      setAiError(message);
      setPhases((prev) => {
        if (prev.length) {
          setAi("review");
          return prev;
        }
        setAi("start");
        return [createEmptyPhase(0)];
      });
    },
  };

  function stopDraft() {
    abortRef.current?.abort();
  }

  const suggestionTotals = Object.entries(suggestions).reduce(
    (acc, [phaseId, list]) => {
      const phase = phases.find((p) => p.id === phaseId);
      acc.total += list.length;
      acc.kept += list.filter((s) => phase?.linked_trainings.includes(s.id)).length;
      return acc;
    },
    { kept: 0, total: 0 },
  );

  function keepAllSuggestions() {
    setPhases((prev) =>
      prev.map((p) => {
        const ids = (suggestions[p.id] || []).map((s) => s.id).filter((id) => !p.linked_trainings.includes(id));
        return ids.length ? { ...p, linked_trainings: [...p.linked_trainings, ...ids] } : p;
      }),
    );
  }

  useEffect(() => {
    async function loadData() {
      try {
        const [trainingRes, configRes] = await Promise.all([
          fetch("/api/admin/training"),
          fetch("/api/admin/form-config?type=business_plan"),
        ]);

        if (trainingRes.ok) {
          const data = await trainingRes.json();
          setModules(data.modules || []);
          const lookup = new Map<string, { title: string }>();
          for (const mod of data.modules || []) {
            for (const c of mod.content || []) {
              lookup.set(c.id, { title: c.title });
            }
          }
          setContentLookup(lookup);
        }

        if (configRes.ok) {
          const data = await configRes.json();
          setBpConfig(data.config);
        }
      } catch { /* ignore */ }
    }
    loadData();
  }, []);

  const isEditing = !!existingPlan;

  function updatePhase(phaseId: string, updates: Partial<BusinessPlanPhase>) {
    setPhases((prev) => prev.map((p) => (p.id === phaseId ? { ...p, ...updates } : p)));
  }

  function addPhase() {
    setPhases((prev) => [...prev, createEmptyPhase(prev.length)]);
  }

  function removePhase(phaseId: string) {
    setPhases((prev) => {
      const filtered = prev.filter((p) => p.id !== phaseId);
      return filtered.map((p, i) => ({ ...p, order_index: i }));
    });
  }

  function addItem(phaseId: string) {
    const text = newItemTexts[phaseId]?.trim();
    if (!text) return;
    setPhases((currentPhases) => appendPlanItem(currentPhases, phaseId, text, generateId));
    setNewItemTexts((prev) => ({ ...prev, [phaseId]: "" }));
  }

  function removeItem(phaseId: string, itemId: string) {
    const phase = phases.find((p) => p.id === phaseId);
    if (!phase) return;
    updatePhase(phaseId, { items: phase.items.filter((i) => i.id !== itemId) });
  }

  function toggleTraining(phaseId: string, contentId: string) {
    const phase = phases.find((p) => p.id === phaseId);
    if (!phase) return;
    const linked = phase.linked_trainings.includes(contentId)
      ? phase.linked_trainings.filter((id) => id !== contentId)
      : [...phase.linked_trainings, contentId];
    updatePhase(phaseId, { linked_trainings: linked });
  }

  function trainingTitle(id: string) {
    return contentLookup.get(id)?.title || Object.values(lessonsRef.current).find((l) => l.id === id)?.title || "";
  }

  function handleSave() {
    let phasesWithDrafts = commitPlanItemDrafts(phases, newItemTexts, generateId);
    if (aiDraftId && ai === "review") {
      // Marc's plans open each phase with one "Complete the ... training module" action per assigned lesson.
      phasesWithDrafts = phasesWithDrafts.map((p) => {
        const trainingItems = p.linked_trainings
          .map(trainingTitle)
          .filter(Boolean)
          .map((title) => completeTrainingItem(title))
          .filter((title) => !p.items.some((i) => i.title.trim().toLowerCase() === title.toLowerCase()))
          .map((title) => ({ id: generateId(), category: p.name, title, completed: false }));
        return { ...p, items: [...trainingItems, ...p.items] };
      });
    }
    setPhases(phasesWithDrafts);
    setNewItemTexts({});

    const plan: BusinessPlan = {
      id: planId,
      client_id: clientId,
      summary,
      status: existingPlan?.status || "active",
      created_at: existingPlan?.created_at || new Date().toISOString(),
      phases: phasesWithDrafts,
      discovery_answers: Object.keys(discoveryAnswers).length > 0 ? discoveryAnswers : undefined,
      // An empty string is an explicit removal. Omitting this field is reserved
      // for callers that do not manage plan documents and must preserve it.
      pdf_url: pdfUrl,
      ...(aiDraftId && ai === "review" ? { ai_draft_id: aiDraftId } : {}),
    };
    onSave(plan);
  }

  return (
    <div className="ws ws-bpb">
      {/* Backdrop */}
      <div className="ws-bpb-bg" onClick={() => { if (!streaming) onCancel(); }} />

      {/* Slide-over panel */}
      <div ref={panelRef} className="ws-bpb-panel" role="dialog" aria-modal="true" aria-label={isEditing ? "Edit business plan" : "Create business plan"}>
        {/* Header */}
        <div className="ws-bpb-head">
          <h2 className="ws-bpb-title">
            {isEditing ? "Edit business plan" : "Create business plan"}
          </h2>
          <div className="ws-bpb-head-acts">
            <button
              type="button"
              onClick={() => { stopDraft(); onCancel(); }}
              disabled={saving}
              className="ws-btn ws-btn-quiet ws-focus"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || streaming || !summary.trim() || phases.length === 0}
              className="ws-btn ws-btn-primary ws-focus"
            >
              {saving ? "Saving..." : "Save plan"}
            </button>
          </div>
        </div>

        <div className="ws-bpb-body">
          {error && (
            <div className="ws-note is-bad" role="alert">
              <Icon name="alert" size={15} />
              <span>{error}</span>
            </div>
          )}

          {ai === "start" && (
            <>
              {aiError && (
                <div className="ws-note is-bad" role="alert">
                  <Icon name="alert" size={15} />
                  <span>{aiError}</span>
                </div>
              )}
              <PlanAiStart clientId={clientId} handlers={aiHandlers} onSkip={() => setAi("off")} abortRef={abortRef} />
            </>
          )}

          {streaming && (
            <section className="ws-pd ws-pd-live" aria-live="polite">
              <div className="ws-pd-top">
                <span className="ws-pd-mark is-live" aria-hidden="true">
                  <Icon name="sparkle" size={16} />
                </span>
                <div className="ws-pd-copy">
                  <h3 className="ws-pd-h">
                    {phases.length
                      ? `Writing phase ${phases.length}${phases[phases.length - 1]?.name && !/^phase \d+$/i.test(phases[phases.length - 1].name) ? `: ${phases[phases.length - 1].name}` : ""}`
                      : summary
                        ? "Writing the plan summary"
                        : aiStatus || "Starting"}
                  </h3>
                  <p className="ws-pd-p">From {aiLabel}. Suggested training appears on each phase as it is written.</p>
                </div>
                <button type="button" className="ws-btn ws-btn-sm ws-focus" onClick={stopDraft}>
                  Stop
                </button>
              </div>
              <div className="ws-pd-progress" aria-hidden="true">
                <i style={{ width: `${Math.min(96, Math.max(4, (phases.length / EXPECTED_PHASES) * 100))}%` }} />
              </div>
            </section>
          )}

          {ai === "review" && (
            <section className="ws-pd ws-pd-review">
              <div className="ws-pd-top">
                <span className="ws-pd-mark" aria-hidden="true">
                  <Icon name="check" size={16} />
                </span>
                <div className="ws-pd-copy">
                  <h3 className="ws-pd-h">Draft ready for review</h3>
                  <p className="ws-pd-p">
                    Tick the suggested training you want to keep. Unticked suggestions are dropped when you save. Edit anything else as normal.
                  </p>
                </div>
              </div>
              {suggestionTotals.total > 0 && (
                <div className="ws-pd-acts">
                  <span className="ws-pd-count">
                    <b>{suggestionTotals.kept}</b> of {suggestionTotals.total} suggested trainings kept
                  </span>
                  <span className="flex-1" />
                  {suggestionTotals.kept < suggestionTotals.total && (
                    <button type="button" className="ws-btn ws-btn-sm ws-focus" onClick={keepAllSuggestions}>
                      <Icon name="check" size={13} />
                      Keep all
                    </button>
                  )}
                </div>
              )}
              {(aiError || aiWarnings.length > 0) && (
                <ul className="ws-pd-warn">
                  {aiError && <li>{aiError}</li>}
                  {aiWarnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              )}
            </section>
          )}

          {/* Discovery Questions */}
          {bpConfig && bpConfig.questions.length > 0 && (
            <div className="ws-bpb-sec">
              <label className="ws-bpb-h">
                Discovery questions
              </label>
              <div className="ws-bpb-fields">
                {bpConfig.questions.map((q) => (
                  <div key={q.id}>
                    <label className="ws-label">{q.label}</label>
                    <textarea
                      value={discoveryAnswers[q.id] || ""}
                      onChange={(e) => setDiscoveryAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      rows={2}
                      placeholder={q.placeholder}
                      className="ws-input ws-bpb-ta"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Summary */}
          {/* PDF Upload */}
          <div className="ws-bpb-sec">
            <label className="ws-bpb-h">
              Plan document (PDF)
            </label>
            {pdfUrl ? (
              <div className="ws-bpb-file">
                <svg width="16" height="16" className="ws-bpb-file-ic" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                </svg>
                <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="ws-link ws-bpb-file-a">
                  View uploaded PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPdfUrl("")}
                  className="ws-btn ws-btn-quiet ws-btn-sm ws-focus ws-bpb-remove"
                >
                  Remove
                </button>
              </div>
            ) : (
              <div>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploading(true);
                    setPdfUploadError(null);
                    try {
                      const signRes = await fetch("/api/admin/upload", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "create-signed-upload",
                          bucket: "plan-documents",
                          fileName: file.name,
                          fileSize: file.size,
                        }),
                      });
                      const signedUpload = await signRes.json().catch(() => ({}));
                      if (!signRes.ok) {
                        throw new Error(signedUpload.error || "Could not prepare PDF upload");
                      }

                      const supabase = createClient();
                      const { error: uploadError } = await supabase.storage
                        .from("plan-documents")
                        .uploadToSignedUrl(signedUpload.path, signedUpload.token, file, {
                          contentType: file.type || "application/pdf",
                        });
                      if (uploadError) throw uploadError;

                      const finalizeRes = await fetch("/api/admin/upload", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          bucket: "plan-documents",
                          path: signedUpload.path,
                          planId,
                          fileName: file.name,
                        }),
                      });
                      const finalizedUpload = await finalizeRes.json().catch(() => ({}));
                      if (!finalizeRes.ok) {
                        throw new Error(finalizedUpload.error || "Could not attach PDF to plan");
                      }

                      setPdfUrl(finalizedUpload.url);
                      await onPdfUploaded?.();
                    } catch (uploadError) {
                      setPdfUploadError(
                        uploadError instanceof Error ? uploadError.message : "PDF upload failed",
                      );
                    } finally {
                      setUploading(false);
                    }
                  }}
                  className="ws-input ws-file"
                />
                {uploading && <p className="ws-caption mt-1">Uploading...</p>}
                {pdfUploadError && <p className="ws-caption mt-1" style={{ color: "var(--ws-bad)" }}>{pdfUploadError}</p>}
                <p className="ws-caption mt-1">Upload the PDF version of this plan. Clients can view and download it.</p>
              </div>
            )}
          </div>

          <div className="ws-bpb-sec">
            <label className="ws-bpb-h">
              Plan summary
            </label>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              readOnly={streaming}
              rows={aiPhases ? noteRows(summary) : 3}
              placeholder="Overview of the project - what's the big picture goal for this client?"
              className="ws-input ws-bpb-ta"
            />
          </div>

          {/* Phases */}
          <div className="ws-bpb-phases">
            {phases.map((phase, idx) => (
              <div
                key={phase.id}
                data-phase-idx={idx}
                className={`ws-panel ws-bpb-phase${aiPhases ? " is-ai" : ""}${streaming && idx === writingIdx ? " is-writing" : ""}`}
              >
                {/* Phase header */}
                <div className="ws-bpb-phase-head">
                  <span className="ws-bpb-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    value={phase.name}
                    onChange={(e) => updatePhase(phase.id, { name: e.target.value })}
                    readOnly={streaming}
                    className="ws-input ws-bpb-name"
                    placeholder="Phase name..."
                    aria-label="Phase name"
                  />
                  {phases.length > 1 && !streaming && (
                    <button
                      type="button"
                      onClick={() => removePhase(phase.id)}
                      className="ws-btn ws-btn-quiet ws-btn-icon ws-focus ws-bpb-del"
                      aria-label="Remove phase"
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className="ws-bpb-phase-body">
                  {/* Notes */}
                  <div>
                    <label className="ws-field-l">Notes</label>
                    <textarea
                      value={phase.notes}
                      onChange={(e) => updatePhase(phase.id, { notes: e.target.value })}
                      readOnly={streaming}
                      rows={noteRows(phase.notes)}
                      placeholder="Notes for this phase..."
                      className="ws-input ws-bpb-ta"
                    />
                  </div>

                  {/* Action items */}
                  <div>
                    <div className="ws-bpb-row-h">
                      <label className="ws-field-l">Action items</label>
                      <span className="ws-caption">
                        {phase.items.length + (newItemTexts[phase.id]?.trim() ? 1 : 0)} item{phase.items.length + (newItemTexts[phase.id]?.trim() ? 1 : 0) === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="ws-bpb-items">
                      {phase.items.map((item) => (
                        <div key={item.id} className={`ws-bpb-item ${item.completed ? "is-done" : ""}`}>
                          <StatusIcon tone={item.completed ? "ok" : "open"} />
                          <span className="ws-bpb-item-t">
                            {item.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeItem(phase.id, item.id)}
                            className="ws-bpb-x ws-focus"
                            aria-label="Remove item"
                          >
                            <Icon name="close" size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="ws-bpb-add">
                      <input
                        type="text"
                        value={newItemTexts[phase.id] || ""}
                        onChange={(e) => setNewItemTexts((prev) => ({ ...prev, [phase.id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem(phase.id); } }}
                        placeholder="Add action item..."
                        className="ws-input"
                      />
                      <button
                        type="button"
                        onClick={() => addItem(phase.id)}
                        disabled={!newItemTexts[phase.id]?.trim()}
                        className="ws-btn ws-focus"
                      >
                        Add
                      </button>
                    </div>
                    {newItemTexts[phase.id]?.trim() && (
                      <p className="ws-caption mt-1.5" style={{ color: "var(--ws-attn)" }}>
                        This draft will be added automatically when you save the plan.
                      </p>
                    )}
                  </div>

                  {/* Linked trainings */}
                  {aiPhases ? (
                    <div>
                      <div className="ws-bpb-row-h">
                        <label className="ws-field-l">Training</label>
                        {!streaming && (
                          <TrainingPicker
                            selectedIds={phase.linked_trainings}
                            onToggle={(id) => toggleTraining(phase.id, id)}
                            modules={modules}
                            label="Add"
                          />
                        )}
                      </div>
                      <div className="ws-pd-sugs">
                        {(suggestions[phase.id] || []).map((sug) => {
                          const kept = phase.linked_trainings.includes(sug.id);
                          return (
                            <button
                              key={sug.id}
                              type="button"
                              disabled={streaming}
                              aria-pressed={kept}
                              onClick={() => toggleTraining(phase.id, sug.id)}
                              className={`ws-pd-sug ws-focus${kept ? " is-kept" : ""}`}
                              title={kept ? "Kept. Click to drop" : "Click to keep"}
                            >
                              <span className="ws-pd-tick" aria-hidden="true">
                                <Icon name="check" size={11} stroke={2.6} />
                              </span>
                              <span className="ws-pd-sug-body">
                                <span className="ws-pd-sug-t">{sug.title}</span>
                                {sug.why && <span className="ws-pd-sug-why">{sug.why}</span>}
                              </span>
                              <span className="ws-pd-sug-tag">{kept ? "Kept" : "Suggested"}</span>
                            </button>
                          );
                        })}
                        {phase.linked_trainings
                          .filter((id) => !(suggestions[phase.id] || []).some((sug) => sug.id === id))
                          .map((id) => (
                            <div key={id} className="ws-pd-sug is-kept is-manual">
                              <span className="ws-pd-tick" aria-hidden="true">
                                <Icon name="check" size={11} stroke={2.6} />
                              </span>
                              <span className="ws-pd-sug-body">
                                <span className="ws-pd-sug-t">{trainingTitle(id) || "Training"}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleTraining(phase.id, id)}
                                className="ws-bpb-chip-x ws-focus"
                                aria-label="Remove training"
                              >
                                <Icon name="close" size={11} />
                              </button>
                            </div>
                          ))}
                        {!streaming && (suggestions[phase.id] || []).length === 0 && phase.linked_trainings.length === 0 && (
                          <p className="ws-caption">No training suggested for this phase. Use Add to assign one.</p>
                        )}
                      </div>
                    </div>
                  ) : (

                  <div>
                    <div className="ws-bpb-row-h">
                      <label className="ws-field-l">Linked training</label>
                      <TrainingPicker
                        selectedIds={phase.linked_trainings}
                        onToggle={(id) => toggleTraining(phase.id, id)}
                        modules={modules}
                      />
                    </div>
                    {phase.linked_trainings.length > 0 && (
                      <div className="ws-bpb-chips">
                        {phase.linked_trainings.map((id) => {
                          const info = contentLookup.get(id);
                          if (!info) return null;
                          return (
                            <span
                              key={id}
                              className="ws-chip ws-bpb-chip"
                            >
                              <span className="ws-bpb-chip-t">{info.title}</span>
                              <button
                                type="button"
                                onClick={() => toggleTraining(phase.id, id)}
                                className="ws-bpb-chip-x ws-focus"
                                aria-label="Unlink training"
                              >
                                <Icon name="close" size={11} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Add Phase button */}
          {!streaming && <button
            type="button"
            onClick={addPhase}
            className="ws-btn ws-focus ws-bpb-addphase"
          >
            <Icon name="plus" size={14} />
            Add phase
          </button>}
        </div>
      </div>
    </div>
  );
}
