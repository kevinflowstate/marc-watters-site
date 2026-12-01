import { getEnv } from "@/lib/env";
import { costPence, type TokenUsage } from "@/lib/reply-drafts/config";

/** Opus for plan writing: it carries Marc's voice and judgement on training choice. */
export const PLAN_MODEL = "claude-opus-5-5";

/** Plans bill to Marc's own Anthropic key when set (same key as reply drafts), else the portal's key. */
export function planApiKey() {
  return getEnv("REPLY_DRAFTS_ANTHROPIC_API_KEY") || getEnv("ANTHROPIC_API_KEY") || "";
}

export type StreamResult = {
  text: string;
  model: string;
  stopReason: string | null;
  usage: TokenUsage;
  costPence: number;
  inputTokens: number;
  outputTokens: number;
};

/**
 * Streams one Messages API call (raw SSE, matching the project's other Claude calls, which do not use the SDK).
 * `onText` receives each text delta as it arrives.
 */
export async function streamPlan(opts: {
  system: string;
  user: string;
  onText: (delta: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}): Promise<StreamResult> {
  const apiKey = planApiKey();
  if (!apiKey) throw new Error("anthropic_not_configured");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      // Server-side refusal fallback, as on the reply-draft calls.
      "anthropic-beta": "server-side-fallback-2026-07-01",
    },
    body: JSON.stringify({
      model: PLAN_MODEL,
      max_tokens: opts.maxTokens ?? 32_000,
      stream: true,
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: opts.user }],
      output_config: { effort: opts.effort ?? "medium" },
      fallbacks: "default",
    }),
    signal: opts.signal,
  });

  if (!response.ok || !response.body) {
    const body = await response.text().catch(() => "");
    throw new Error(`anthropic_${response.status}:${body.slice(0, 200)}`);
  }

  let text = "";
  let model = PLAN_MODEL;
  let stopReason: string | null = null;
  const usage: TokenUsage = {};
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handle = (data: string) => {
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(data);
    } catch {
      return;
    }
    switch (evt.type) {
      case "message_start": {
        const msg = (evt.message || {}) as { model?: string; usage?: TokenUsage };
        if (msg.model) model = msg.model;
        Object.assign(usage, msg.usage || {});
        break;
      }
      case "content_block_delta": {
        const delta = (evt.delta || {}) as { type?: string; text?: string };
        if (delta.type === "text_delta" && delta.text) {
          text += delta.text;
          opts.onText(delta.text);
        }
        break;
      }
      case "message_delta": {
        const d = (evt.delta || {}) as { stop_reason?: string };
        if (d.stop_reason) stopReason = d.stop_reason;
        const u = (evt.usage || {}) as TokenUsage;
        if (u.output_tokens != null) usage.output_tokens = u.output_tokens;
        break;
      }
      case "error": {
        const e = (evt.error || {}) as { type?: string; message?: string };
        throw new Error(`anthropic_stream_${e.type || "error"}:${(e.message || "").slice(0, 200)}`);
      }
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = chunk
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) handle(data);
    }
  }

  const cost = costPence(model, usage);
  return { text, model, stopReason, usage, costPence: cost.pence, inputTokens: cost.inputTokens, outputTokens: cost.outputTokens };
}
