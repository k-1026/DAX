// Gemini(Google) 연결 공용 부품 (서버 전용).
// GEMINI_API_KEY가 비어 있으면 null을 돌려준다. 부르는 쪽은 null이면 기존 규칙 방식으로 대신 처리한다.
import "server-only";
import { GoogleGenAI } from "@google/genai";
import { logAiCall } from "./cost-log";
import { isRetryableStatus, retryDelayMs } from "./retry";
import { tokenCounts, type AiPurpose } from "./token-usage";

/** 문장으로 찾기, 리뷰 분류 1차, 개선 후보 묶기에 쓰는 모델 (무료 구간). 환경변수 GEMINI_MODEL로 코드 수정 없이 바꿀 수 있다. */
export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
/** 리뷰 분류 2차 확인에 쓰는 모델. 1차와 다른 모델이어야 비교 의미가 있다. 환경변수 GEMINI_CHECK_MODEL로 바꿀 수 있다. */
export const GEMINI_CHECK_MODEL = process.env.GEMINI_CHECK_MODEL?.trim() || "gemini-3.6-flash";

let cached: GoogleGenAI | null | undefined;

export function getGemini(): GoogleGenAI | null {
  if (cached !== undefined) return cached;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  // 키가 없으면 다른 인증 수단을 찾지 않고 바로 "없음"으로 본다.
  cached = apiKey ? new GoogleGenAI({ apiKey }) : null;
  return cached;
}

export type GeminiJsonResult = { ok: true; data: unknown } | { ok: false; reason: "no_key" | "not_completed" | "bad_json" | "error"; retryable?: boolean };

type AskParams = {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  model?: string;
  /**
   * 한 번 물을 때 기다리는 시간(밀리초). 기본 10초.
   * 사용자 화면(문장으로 찾기)은 기본값을 쓴다. 주 1회 작업은 30초를 쓴다. 11/30 함께 정함.
   */
  timeoutMs?: number;
  /** 실패했을 때 바로 다시 묻는 횟수. 기본 0번. 주 1회 작업은 1번. 11/30 함께 정함. */
  retries?: number;
  /** 비용 기록(관리자 "AI 사용량" 화면)에 남길 목적. */
  purpose?: AiPurpose;
};

/**
 * 정해진 JSON 모양(schema)으로만 답을 받는다.
 * 실패해도 던지지 않고 ok=false로 돌려준다. 화면이 멈추지 않게 하기 위해서다.
 */
export async function askGeminiJson(params: AskParams): Promise<GeminiJsonResult> {
  const client = getGemini();
  if (!client) return { ok: false, reason: "no_key" };
  const attempts = 1 + Math.max(0, Math.floor(params.retries ?? 0));
  let last: GeminiJsonResult = { ok: false, reason: "error" };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) {
      // 잘못된 요청(400 등)은 다시 물어도 똑같이 실패하므로 바로 멈춘다.
      if (last.ok || !last.retryable) break;
      // 곧바로 다시 물으면 같은 이유(429 등)로 또 막히므로 간격을 두고 묻는다.
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(attempt - 1)));
    }
    last = await askOnce(client, params);
    if (last.ok) return last;
  }
  return last;
}

async function askOnce(client: GoogleGenAI, params: AskParams): Promise<GeminiJsonResult> {
  const model = params.model ?? GEMINI_MODEL;
  const purpose = params.purpose ?? "other";
  try {
    const interaction = await client.interactions.create(
      {
        model,
        system_instruction: params.system,
        input: params.user,
        response_format: { type: "text", mime_type: "application/json", schema: params.schema },
        // 쉬운 변환·분류 작업이라 생각을 적게 하도록 한다(속도). 11/30 함께 정함.
        generation_config: { thinking_level: "low", max_output_tokens: 2048 },
        // 한 번 묻고 끝나므로 Google 쪽에 다시 불러오기용으로 보관하지 않는다. 11/30 함께 정함.
        store: false,
      },
      // 다시 묻기는 위의 askGeminiJson이 정해진 횟수만큼 직접 한다(부품 자체의 자동 재시도는 끔).
      { timeout_ms: params.timeoutMs ?? 10_000, retries: { strategy: "none" } },
    );
    // 다시 묻기 포함 호출마다 토큰 수를 남긴다(비용 확인용).
    const completed = !interaction.status || interaction.status === "completed";
    logAiCall({ purpose, model, ok: completed && Boolean(interaction.output_text), tokens: tokenCounts(interaction.usage) });
    if (!completed) return { ok: false, reason: "not_completed", retryable: true };
    const text = interaction.output_text;
    if (!text) return { ok: false, reason: "bad_json" };
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return { ok: false, reason: "bad_json" };
    }
  } catch (error) {
    // 키 값이 로그에 남지 않도록 오류 종류만 남긴다.
    const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : undefined;
    logAiCall({ purpose, model, ok: false, tokens: tokenCounts(null) });
    console.error(`[ai] Gemini 호출 실패 (${error instanceof Error ? error.name : "unknown"}${status ? ` ${status}` : ""})`);
    return { ok: false, reason: "error", retryable: isRetryableStatus(status) };
  }
}
