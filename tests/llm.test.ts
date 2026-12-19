import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { askJson, DEFAULT_MODEL, jsonFormat, makeAskJson, type LlmClient } from "../lib/llm";
import { Feedback, Judgement } from "../lib/engine/types";

type Reply = Awaited<ReturnType<LlmClient["responses"]["create"]>>;

function fakeClient(reply: Partial<Reply> | (() => Promise<Reply>)) {
  const calls: Record<string, unknown>[] = [];
  const client: LlmClient = {
    responses: {
      async create(params) {
        calls.push(params);
        if (typeof reply === "function") return reply();
        return { status: "completed", output: [], output_text: "", ...reply };
      },
    },
  };
  return { client, calls };
}

const Small = z.object({ answer: z.number() });
const ask = { system: "Be brief.", user: "What is 2+2?", schema: Small };

const saved = { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL };
beforeEach(() => {
  delete process.env.OPENAI_MODEL;
});
afterEach(() => {
  for (const [name, value] of [["OPENAI_API_KEY", saved.key], ["OPENAI_MODEL", saved.model]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("askJson (mocked OpenAI)", () => {
  test("returns parsed, schema-valid data", async () => {
    const { client } = fakeClient({ output_text: '{"answer":4}' });
    await expect(makeAskJson(() => client)(ask)).resolves.toEqual({ answer: 4 });
  });

  test("sends system, user, strict JSON schema format and the default model", async () => {
    const { client, calls } = fakeClient({ output_text: '{"answer":4}' });
    await makeAskJson(() => client)(ask);
    expect(calls).toHaveLength(1);
    const sent = calls[0] as any;
    expect(sent.model).toBe(DEFAULT_MODEL);
    expect(sent.instructions).toBe("Be brief.");
    expect(sent.input).toBe("What is 2+2?");
    expect(sent.text.format).toMatchObject({ type: "json_schema", strict: true, name: "answer" });
    expect(sent.text.format.schema.properties.answer).toEqual({ type: "number" });
    expect(sent).not.toHaveProperty("temperature");
    expect(sent.reasoning).toEqual({ effort: "none" });
  });

  test("uses OPENAI_MODEL when set", async () => {
    process.env.OPENAI_MODEL = "some-other-model";
    const { client, calls } = fakeClient({ output_text: '{"answer":4}' });
    await makeAskJson(() => client)(ask);
    expect((calls[0] as any).model).toBe("some-other-model");
  });

  test("malformed JSON throws", async () => {
    const { client } = fakeClient({ output_text: '{"answer":4' });
    await expect(makeAskJson(() => client)(ask)).rejects.toThrow(SyntaxError);
  });

  test("JSON that does not match the schema throws a zod error", async () => {
    const { client } = fakeClient({ output_text: '{"answer":"four"}' });
    await expect(makeAskJson(() => client)(ask)).rejects.toThrow(z.ZodError);
  });

  test("a refusal throws a clear error", async () => {
    const { client } = fakeClient({
      output_text: "",
      output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }],
    });
    await expect(makeAskJson(() => client)(ask)).rejects.toThrow(/refused.*I can't help/);
  });

  test("empty output throws a clear error", async () => {
    const { client } = fakeClient({ output_text: "" });
    await expect(makeAskJson(() => client)(ask)).rejects.toThrow("OpenAI returned no output");
  });

  test("incomplete output throws a clear error", async () => {
    const { client } = fakeClient({
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output_text: '{"answ',
    });
    await expect(makeAskJson(() => client)(ask)).rejects.toThrow(/incomplete.*max_output_tokens/);
  });

  test("401 becomes a clear error that never contains the key", async () => {
    process.env.OPENAI_API_KEY = "sk-test-SECRET123";
    const { client } = fakeClient(async () => {
      throw Object.assign(new Error("401 Incorrect API key provided: sk-test-SECRET123"), { status: 401 });
    });
    const err = await makeAskJson(() => client)(ask).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(
      "OpenAI rejected the API key (401). Check OPENAI_API_KEY in .env.local.",
    );
    expect((err as Error).message).not.toContain("SECRET123");
    expect(String((err as Error).stack)).not.toContain("SECRET123");
  });

  test("missing OPENAI_API_KEY throws a clear error", async () => {
    delete process.env.OPENAI_API_KEY;
    await expect(askJson(ask)).rejects.toThrow("OPENAI_API_KEY is not set in .env.local");
  });
});

describe("engine schemas convert to strict JSON schema", () => {
  test.each([
    ["Judgement", Judgement, ["opensLoop", "numbersPoints", "closesLoop", "pauses"]],
    ["Feedback", Feedback, ["win", "gap", "fix", "quotes"]],
  ] as const)("%s", (_name, schema: z.ZodType, keys) => {
    const format = jsonFormat(schema);
    expect(format).toMatchObject({ type: "json_schema", strict: true });
    const json = format.schema as any;
    expect(json.type).toBe("object");
    expect(json.additionalProperties).toBe(false);
    expect([...json.required].sort()).toEqual([...keys].sort());
    expect(Object.keys(json.properties).sort()).toEqual([...keys].sort());
  });

  test("Feedback keeps quotes minItems 1", () => {
    const json = jsonFormat(Feedback).schema as any;
    expect(json.properties.quotes).toMatchObject({ type: "array", minItems: 1 });
  });
});

// Real call. Runs only when OPENAI_API_KEY is loaded, e.g.:
// node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/llm.test.ts
describe.skipIf(!process.env.OPENAI_API_KEY)("askJson (live OpenAI)", () => {
  test("answers a trivial question with the schema", async () => {
    await expect(askJson(ask)).resolves.toEqual({ answer: 4 });
  }, 60_000);
});
