/**
 * Parser for the plain-text plan format Claude streams. Re-run on the whole buffer after every
 * delta so the builder can fill phases live; it never throws on partial input.
 *
 *   SUMMARY:
 *   <paragraphs>
 *
 *   ## <phase name>
 *   <notes paragraphs>
 *   ACTIONS:
 *   - <action>
 *   TRAINING:
 *   - [T07] <why this lesson fits>
 */

export type DraftTraining = { code: string; why: string };
export type DraftPhase = { name: string; notes: string; items: string[]; trainings: DraftTraining[] };
export type ParsedDraft = { summary: string; phases: DraftPhase[]; complete: boolean };

const TRAINING_LINE = /^\s*[-*]\s*\[(T\d{1,3})\]\s*[-:–]?\s*(.*)$/i;
// Marc's library items are generated from the final training list, so drop any the model writes itself.
const COMPLETE_TRAINING_ITEM = /^complete the .+ training module\.?$/i;

export function parseDraft(text: string, opts: { final?: boolean } = {}): ParsedDraft {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const summaryLines: string[] = [];
  const phases: DraftPhase[] = [];
  let section: "pre" | "summary" | "notes" | "actions" | "training" = "pre";
  let notes: string[] = [];

  const current = () => phases[phases.length - 1];
  const flushNotes = () => {
    const phase = current();
    if (phase) phase.notes = tidy(notes.join("\n"));
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();

    if (/^#{2,3}\s+/.test(trimmed)) {
      if (section === "notes") flushNotes();
      phases.push({ name: trimmed.replace(/^#{2,3}\s+/, "").trim(), notes: "", items: [], trainings: [] });
      notes = [];
      section = "notes";
      continue;
    }
    if (/^summary:?$/i.test(trimmed) && phases.length === 0) {
      section = "summary";
      continue;
    }
    if (/^actions?:?$/i.test(trimmed) && phases.length) {
      if (section === "notes") flushNotes();
      section = "actions";
      continue;
    }
    if (/^trainings?:?$/i.test(trimmed) && phases.length) {
      if (section === "notes") flushNotes();
      section = "training";
      continue;
    }

    switch (section) {
      case "pre":
      case "summary":
        summaryLines.push(line);
        break;
      case "notes":
        notes.push(line);
        break;
      case "actions": {
        const item = trimmed.replace(/^[-*•]\s*/, "").trim();
        if (item && !COMPLETE_TRAINING_ITEM.test(item)) current().items.push(item);
        break;
      }
      case "training": {
        const m = TRAINING_LINE.exec(line);
        if (m) {
          const code = m[1].toUpperCase();
          if (!current().trainings.some((t) => t.code === code)) current().trainings.push({ code, why: m[2].trim() });
        }
        break;
      }
    }
  }
  if (section === "notes") flushNotes();

  return { summary: tidy(summaryLines.join("\n")), phases: phases.filter((p) => p.name), complete: !!opts.final };
}

function tidy(s: string) {
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/** Training codes look like T01; map them to real lesson ids, dropping anything the catalogue doesn't hold. */
export function resolveTrainings(
  trainings: DraftTraining[],
  codes: Record<string, string>,
): Array<{ content_id: string; why: string }> {
  const seen = new Set<string>();
  const out: Array<{ content_id: string; why: string }> = [];
  for (const t of trainings) {
    const id = codes[t.code];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ content_id: id, why: t.why });
  }
  return out;
}

export function completeTrainingItem(title: string) {
  return `Complete the ${title} training module`;
}

export function isCompleteTrainingItem(title: string) {
  return COMPLETE_TRAINING_ITEM.test(title.trim());
}
