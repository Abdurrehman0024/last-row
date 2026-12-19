import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import type { AskJson } from "./engine/types";

// The only file that knows which language model is used. Nothing else imports `openai`.

// "gpt 5.5 mini" is not a published API model; gpt-5.4-mini is OpenAI's current mini model.
// https://developers.openai.com/api/docs/models/gpt-5.4-mini
export const DEFAULT_MODEL = "gpt-5.4-mini";

// The small slice of the OpenAI SDK we use, so tests can pass a fake client.
type OutputItem = { type: string; content?: { type: string; text?: string; refusal?: string }[] };
export type LlmClient = {
  responses: {
    create(params: Record<string, unknown>): Promise<{
      status?: string | null;
      incomplete_details?: { reason?: string } | null;
      output_text: string;
      output: OutputItem[];
    }>;
  };
};

// Strict structured output: the API only returns JSON matching this schema.
export function jsonFormat<T>(schema: z.ZodType<T>) {
  return zodTextFormat(schema, "answer");
}

export function makeAskJson(getClient: () => LlmClient): AskJson {
  return async ({ system, user, schema }) => {
    const client = getClient();
    let res;
    try {
      res = await client.responses.create({
        model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
        instructions: system,
        input: user,
        text: { format: jsonFormat(schema) },
        // No `temperature`: OpenAI documents it only for gpt-5.4 with reasoning effort "none"
        // and says it errors on other GPT-5 models; gpt-5.4-mini is not listed as accepting it.
        // Lowest-variance setting we can rely on: the lowest reasoning effort.
        reasoning: { effort: "none" },
      });
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        // Our own message on purpose: the SDK's message can echo part of the key.
        throw new Error("OpenAI rejected the API key (401). Check OPENAI_API_KEY in .env.local.");
      }
      throw err;
    }

    const refusal = res.output
      .flatMap((item) => item.content ?? [])
      .find((part) => part.type === "refusal");
    if (refusal) throw new Error(`OpenAI refused to answer: ${refusal.refusal ?? "no reason given"}`);
    if (res.status && res.status !== "completed") {
      throw new Error(
        `OpenAI returned an incomplete answer (status: ${res.status}, reason: ${res.incomplete_details?.reason ?? "unknown"})`,
      );
    }
    if (!res.output_text) throw new Error("OpenAI returned no output");

    return schema.parse(JSON.parse(res.output_text));
  };
}

// Created on first use, so importing this file without a key never crashes.
let client: LlmClient | undefined;
function getDefaultClient(): LlmClient {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set in .env.local");
  // 30 s per attempt, one retry: at most about a minute before giving up.
  client ??= new OpenAI({ apiKey, timeout: 30_000, maxRetries: 1 }) as unknown as LlmClient;
  return client;
}

export const askJson: AskJson = makeAskJson(getDefaultClient);
