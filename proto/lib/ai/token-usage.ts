// Gemini 응답의 사용량(usage)에서 토큰 수만 꺼낸다. 값이 없거나 이상하면 0으로 본다.

export type AiPurpose = "search_text" | "review_classify" | "review_check" | "improvement_group" | "other";

export type TokenCounts = { input: number; output: number; thought: number };

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

export function tokenCounts(usage: unknown): TokenCounts {
  if (!usage || typeof usage !== "object") return { input: 0, output: 0, thought: 0 };
  const u = usage as Record<string, unknown>;
  return { input: count(u.total_input_tokens), output: count(u.total_output_tokens), thought: count(u.total_thought_tokens) };
}
