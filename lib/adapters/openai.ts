import { z } from "zod";
import { fetchJson, type SlotLimiter } from "@/lib/adapters/core";

/**
 * Official Responses API adapter: POST https://api.openai.com/v1/responses.
 * Docs read 2026-11-27 from https://platform.openai.com/docs/api-reference/responses/create.
 * The key is server-only, `store: false` avoids response retention, and every
 * request goes through the shared rate-limit/retry/cache transport.
 */

export const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

const responseSchema = z.object({
  id: z.string().nullish(),
  output_text: z.string().nullish(),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string() }).passthrough()).optional(),
  }).passthrough()).nullish(),
  status: z.string().nullish(),
}).passthrough();

export interface GenerateTextRequest {
  instructions: string;
  input: string;
  maxOutputTokens?: number;
}

export interface GenerateTextOptions {
  apiKey?: string;
  model?: string;
  rps?: number;
  retries?: number;
  timeoutMs?: number;
  ttlMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  limiter?: SlotLimiter;
}

export interface GeneratedText {
  text: string;
  responseId: string | null;
  model: string;
  fetchedAt: number;
  fromCache: boolean;
  attempts: number;
  sourceUrl: string;
}

function extractOutputText(data: z.infer<typeof responseSchema>): string {
  const direct = data.output_text?.trim();
  if (direct) return direct;
  const nested = (data.output ?? []).flatMap((item) =>
    (item.content ?? []).flatMap((part) => part.type === "output_text" ? [part.text] : []),
  ).join("\n").trim();
  return nested;
}

export async function generateText(
  request: GenerateTextRequest,
  options: GenerateTextOptions = {},
): Promise<GeneratedText> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const model = options.model ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  const body = JSON.stringify({
    model,
    instructions: request.instructions,
    input: request.input,
    max_output_tokens: request.maxOutputTokens ?? 220,
    store: false,
  });

  const result = await fetchJson(OPENAI_RESPONSES_URL, {
    adapter: "openai:responses",
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    schema: responseSchema,
    rps: options.rps ?? Number(process.env.OPENAI_RPS ?? 1),
    retries: options.retries ?? 2,
    timeoutMs: options.timeoutMs ?? 30_000,
    ttlMs: options.ttlMs ?? 15 * 60_000,
    fetchImpl: options.fetchImpl,
    now: options.now,
    sleep: options.sleep,
    limiter: options.limiter,
  });

  const text = extractOutputText(result.data);
  if (!text) throw new Error("OpenAI response contained no output text");
  return {
    text,
    responseId: result.data.id ?? null,
    model,
    fetchedAt: result.fetchedAt,
    fromCache: result.fromCache,
    attempts: result.attempts,
    sourceUrl: OPENAI_RESPONSES_URL,
  };
}
