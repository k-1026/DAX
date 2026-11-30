// Gemini(Google) 연결 공용 부품 (서버 전용).
// GEMINI_API_KEY가 비어 있으면 null을 돌려준다. 부르는 쪽은 null이면 기존 규칙 방식으로 대신 처리한다.
import "server-only";
import { GoogleGenAI } from "@google/genai";

/** 문장으로 찾기, 리뷰 분류 1차, 개선 후보 묶기에 쓰는 모델 (무료 구간) */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
/** 리뷰 분류 2차 확인에 쓰는 모델. 1차와 다른 모델이어야 비교 의미가 있다. */
export const GEMINI_CHECK_MODEL = "gemini-3.6-flash";

let cached: GoogleGenAI | null | undefined;

export function getGemini(): GoogleGenAI | null {
  if (cached !== undefined) return cached;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  // 키가 없으면 다른 인증 수단을 찾지 않고 바로 "없음"으로 본다.
  cached = apiKey ? new GoogleGenAI({ apiKey }) : null;
  return cached;
}

export type GeminiJsonResult = { ok: true; data: unknown } | { ok: false; reason: "no_key" | "not_completed" | "bad_json" | "error" };

/**
 * 정해진 JSON 모양(schema)으로만 답을 받는다.
 * 실패해도 던지지 않고 ok=false로 돌려준다. 화면이 멈추지 않게 하기 위해서다.
 */
export async function askGeminiJson(params: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  model?: string;
}): Promise<GeminiJsonResult> {
  const client = getGemini();
  if (!client) return { ok: false, reason: "no_key" };
  try {
    const interaction = await client.interactions.create(
      {
        model: params.model ?? GEMINI_MODEL,
        system_instruction: params.system,
        input: params.user,
        response_format: { type: "text", mime_type: "application/json", schema: params.schema },
        // 쉬운 변환 작업이라 생각을 적게 하도록 한다(속도). 11/30 함께 정함.
        generation_config: { thinking_level: "low", max_output_tokens: 2048 },
        // 한 번 묻고 끝나므로 Google 쪽에 다시 불러오기용으로 보관하지 않는다. 11/30 함께 정함.
        store: false,
      },
      // 사용자 화면이라 10초 안에 답이 없으면 다시 시도하지 않고 규칙 방식으로 넘어간다. 11/30 함께 정함.
      { timeout_ms: 10_000, retries: { strategy: "none" } },
    );
    if (interaction.status && interaction.status !== "completed") return { ok: false, reason: "not_completed" };
    const text = interaction.output_text;
    if (!text) return { ok: false, reason: "bad_json" };
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return { ok: false, reason: "bad_json" };
    }
  } catch (error) {
    // 키 값이 로그에 남지 않도록 오류 종류만 남긴다.
    console.error(`[ai] Gemini 호출 실패 (${error instanceof Error ? error.name : "unknown"})`);
    return { ok: false, reason: "error" };
  }
}
