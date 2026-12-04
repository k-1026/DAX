// AI-1 "문장으로 찾기": Gemini(gemini-3.5-flash-lite)로 문장을 검색 조건으로 바꾼다 (서버 전용).
// 키가 없거나, Gemini가 실패하거나, 조건을 못 찾으면 기존 규칙 방식(interpretSearchText)으로 대신 처리한다.
import "server-only";
import { RANGES, SQM_PER_PYEONG } from "@/lib/search/ranges";
import { askGeminiJson } from "./gemini";
import { maskPersonalInfo } from "./mask";
import { interpretSearchText, type Interpretation } from "./search-text";
import { buildSearchTextSystem, SEARCH_TEXT_SCHEMA, toInterpretation, type SearchLimits } from "./search-text-ai";

const LIMITS: SearchLimits = {
  rentMax: RANGES.rent.max,
  depositMax: RANGES.deposit.max,
  areaMin: RANGES.area.min,
  areaMax: RANGES.area.max,
  sqmPerPyeong: SQM_PER_PYEONG,
};

export type SmartInterpretation = Interpretation & { source: "gemini" | "rule"; unknownAreas: string[] };

export async function interpretSearchTextSmart(text: string, areas: Record<string, string[]>): Promise<SmartInterpretation> {
  const input = text.normalize("NFC").slice(0, 200);
  const rule = (): SmartInterpretation => ({ ...interpretSearchText(input, areas), source: "rule", unknownAreas: [] });

  const answer = await askGeminiJson({
    system: buildSearchTextSystem(areas),
    // 사용자가 적은 이메일·전화번호는 가리고 보낸다(검색 조건에는 필요 없는 정보).
    user: maskPersonalInfo(input),
    schema: SEARCH_TEXT_SCHEMA as unknown as Record<string, unknown>,
    purpose: "search_text",
  });
  if (!answer.ok) return rule();

  const result = toInterpretation(answer.data, areas, LIMITS);
  // 대구 밖 지역이 있으면 규칙 방식으로 넘기지 않고 바로 돌려준다(규칙 방식은 평수·월세만 적용해 버리므로).
  if (result && result.unknownAreas.length > 0) return { ...result, source: "gemini" };
  if (!result || !result.found) {
    // Gemini가 조건을 하나도 못 찾았으면 규칙 방식으로 한 번 더 본다.
    const fallback = rule();
    return fallback.found ? fallback : result ? { ...result, source: "gemini" } : fallback;
  }
  return { ...result, source: "gemini" };
}
