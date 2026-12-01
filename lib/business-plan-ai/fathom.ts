import { getEnv } from "@/lib/env";

/** Reads Marc's onboarding calls through the portal's existing Fathom key (same key the lesson pipeline uses). */
const FATHOM = "https://api.fathom.ai/external/v1";

export type FathomCall = {
  recording_id: number;
  title: string;
  started_at: string | null;
  duration_minutes: number | null;
  share_url: string | null;
  invitees: string[];
  matches_client: boolean;
};

type FetchLike = typeof fetch;

export class FathomError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

function key() {
  return (getEnv("FATHOM_API_KEY") || "").trim();
}

export function fathomConfigured() {
  return !!key();
}

async function fathom(path: string, fetchImpl: FetchLike = fetch): Promise<Record<string, unknown>> {
  const apiKey = key();
  if (!apiKey) throw new FathomError("Fathom is not connected to the portal", 503);
  const r = await fetchImpl(`${FATHOM}${path}`, {
    headers: { "X-Api-Key": apiKey, Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 404) throw new FathomError("That recording is no longer in Fathom", 404);
  if (!r.ok) throw new FathomError(`Fathom refused the request (${r.status})`, r.status === 429 ? 429 : 502);
  const body = await r.json();
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019`]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Marc titles onboarding calls "<Client name> Onboarding"; invitee lists usually only hold Marc. */
export function titleMatchesName(title: string, fullName: string) {
  const name = words(fullName).filter((w) => w.length >= 2);
  if (!name.length) return false;
  const t = new Set(words(title));
  return name.every((w) => t.has(w));
}

const GROUP_CALL = /weekly live|live client call|catch ?up/i;

function toCall(m: Record<string, unknown>, emails: string[], name: string): FathomCall | null {
  const id = Number(m.recording_id);
  if (!Number.isSafeInteger(id)) return null;
  const start = Date.parse(String(m.recording_start_time ?? m.scheduled_start_time ?? m.created_at ?? ""));
  const end = Date.parse(String(m.recording_end_time ?? ""));
  const title = String(m.title ?? m.meeting_title ?? "Untitled call").slice(0, 200);
  const invitees = Array.isArray(m.calendar_invitees)
    ? (m.calendar_invitees as Array<Record<string, unknown>>)
        .map((i) => String(i?.email ?? "").trim().toLowerCase())
        .filter(Boolean)
    : [];
  return {
    recording_id: id,
    title,
    started_at: Number.isFinite(start) ? new Date(start).toISOString() : null,
    duration_minutes: Number.isFinite(start) && Number.isFinite(end) ? Math.max(1, Math.round((end - start) / 60_000)) : null,
    share_url: typeof m.share_url === "string" ? m.share_url : typeof m.url === "string" ? m.url : null,
    invitees,
    matches_client: (emails.length > 0 && invitees.some((e) => emails.includes(e))) || titleMatchesName(title, name),
  };
}

/** Client calls first, then other onboarding calls, then the latest of the rest (weekly group calls last). */
export function rankCalls(calls: FathomCall[]) {
  const score = (c: FathomCall) => (c.matches_client ? 0 : /onboard/i.test(c.title) ? 1 : GROUP_CALL.test(c.title) ? 3 : 2);
  return [...calls].sort((a, b) => score(a) - score(b) || Date.parse(b.started_at ?? "") - Date.parse(a.started_at ?? ""));
}

/** The most recent recordings for the "Search Fathom" step, client-matched calls first. */
export async function recentCalls(
  client: { emails: string[]; name: string },
  opts: { limit?: number; fetchImpl?: FetchLike } = {},
): Promise<FathomCall[]> {
  const limit = opts.limit ?? 3;
  const emails = client.emails.map((e) => e.trim().toLowerCase()).filter(Boolean);
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const all: FathomCall[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 3; page++) {
    const params = new URLSearchParams({ created_after: since });
    if (cursor) params.set("cursor", cursor);
    const body = await fathom(`/meetings?${params}`, opts.fetchImpl);
    const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
    for (const item of items) {
      const call = toCall(item, emails, client.name);
      // Skip clips and abandoned recordings; onboarding calls run well past ten minutes.
      if (call && (call.duration_minutes === null || call.duration_minutes >= 10)) all.push(call);
    }
    cursor = typeof body.next_cursor === "string" && body.next_cursor ? body.next_cursor : null;
    if (!cursor || all.some((c) => c.matches_client) || all.length >= limit * 4) break;
  }
  return rankCalls(all).slice(0, limit);
}

/** Transcript as "Speaker: text" lines plus Fathom's own summary, for the plan prompt. */
export async function callSource(recordingId: number, fetchImpl: FetchLike = fetch): Promise<{ transcript: string; summary: string }> {
  const [t, s] = await Promise.all([
    fathom(`/recordings/${recordingId}/transcript`, fetchImpl),
    fathom(`/recordings/${recordingId}/summary`, fetchImpl).catch(() => ({}) as Record<string, unknown>),
  ]);
  const lines = Array.isArray(t.transcript) ? (t.transcript as Array<Record<string, unknown>>) : [];
  let lastSpeaker = "";
  const out: string[] = [];
  for (const l of lines) {
    const speaker = String((l.speaker as Record<string, unknown> | undefined)?.display_name ?? "Speaker");
    const text = String(l.text ?? "").trim();
    if (!text) continue;
    if (speaker === lastSpeaker) out[out.length - 1] += ` ${text}`;
    else out.push(`${speaker}: ${text}`);
    lastSpeaker = speaker;
  }
  const summaryObj = (s.summary ?? {}) as Record<string, unknown>;
  const summary = typeof summaryObj.markdown_formatted === "string" ? summaryObj.markdown_formatted : "";
  if (!out.length) throw new FathomError("Fathom has no transcript for that call yet", 409);
  return { transcript: out.join("\n"), summary };
}
