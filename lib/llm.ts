import type { AskJson } from "./engine/types";

// TODO (Step 5): connect the chosen language model here. Nothing else in the project
// should import its SDK.
// 1. Send `system` and `user` to the model, at its lowest randomness setting.
// 2. Ask for JSON that matches `schema` (use the provider's structured output feature).
// 3. Return schema.parse(json), so a malformed answer fails loudly.
export const askJson: AskJson = async () => {
  throw new Error("Connect a language model in lib/llm.ts");
};
