// Claude(Anthropic) 연결 공용 부품 (서버 전용).
// ANTHROPIC_API_KEY가 비어 있으면 null을 돌려준다. 부르는 쪽은 null이면 기존 규칙 방식으로 대신 처리한다.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/** 사용자 화면(문장으로 찾기·질문 칩·공실이)과 리뷰 분류 2차 확인에 쓰는 모델 */
export const CLAUDE_MODEL = "claude-haiku-5-5";

let cached: Anthropic | null | undefined;

export function getClaude(): Anthropic | null {
  if (cached !== undefined) return cached;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  // 키가 없으면 다른 인증 수단을 찾지 않고 바로 "없음"으로 본다.
  // 사용자 화면이라 10초 안에 답이 없으면 다시 시도하지 않고 규칙 방식으로 넘어간다(최대 약 10초 대기).
  cached = apiKey ? new Anthropic({ apiKey, timeout: 10_000, maxRetries: 0 }) : null;
  return cached;
}

export type ClaudeJsonResult = { ok: true; data: unknown } | { ok: false; reason: "no_key" | "refusal" | "cut_off" | "bad_json" | "error" };

/**
 * 정해진 JSON 모양(schema)으로만 답을 받는다(구조화 출력).
 * 실패해도 던지지 않고 ok=false로 돌려준다. 화면이 멈추지 않게 하기 위해서다.
 */
export async function askClaudeJson(params: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<ClaudeJsonResult> {
  const client = getClaude();
  if (!client) return { ok: false, reason: "no_key" };
  try {
    const response = await client.messages.create({
      model: CLAUDE_MODEL,
      // 생각(thinking)도 이 한도에 포함되므로 짧은 답이어도 여유를 둔다.
      max_tokens: params.maxTokens ?? 2048,
      // 쉬운 변환 작업이라 생각을 적게 하도록 한다(속도·비용).
      output_config: { effort: "low", format: { type: "json_schema", schema: params.schema } },
      system: params.system,
      messages: [{ role: "user", content: params.user }],
    });
    if (response.stop_reason === "refusal") return { ok: false, reason: "refusal" };
    if (response.stop_reason === "max_tokens") return { ok: false, reason: "cut_off" };
    const text = response.content.find((block) => block.type === "text");
    if (!text || text.type !== "text") return { ok: false, reason: "bad_json" };
    try {
      return { ok: true, data: JSON.parse(text.text) };
    } catch {
      return { ok: false, reason: "bad_json" };
    }
  } catch (error) {
    // 키 값이 로그에 남지 않도록 오류 종류와 상태 번호만 남긴다.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.error(`[ai] Claude 호출 실패${status ? ` (상태 ${status})` : ""}`);
    return { ok: false, reason: "error" };
  }
}
