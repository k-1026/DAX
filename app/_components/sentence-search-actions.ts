"use server";
// "문장으로 찾기" [조건으로 바꾸기]. 성공했을 때만 횟수를 1회 차감한다.
// Gemini(gemini-3.5-flash-lite)로 풀고, 키가 없거나 실패하면 규칙 방식으로 대신 푼다(lib/ai/search-text-gemini.ts).
import { filtersToQuery } from "@/lib/ai/search-text";
import { outsideAreaMessage } from "@/lib/ai/search-text-ai";
import { interpretSearchTextSmart } from "@/lib/ai/search-text-gemini";
import { getAiStatus, consumeAi } from "@/lib/ai/usage";
import { getAreas, getCategories } from "@/lib/search/listings";
import { detectCategory } from "@/lib/search/category-words";

export type SentenceResult =
  | { ok: true; chips: string[]; notes: string[]; href: string; remaining: number | null; source: "gemini" | "rule" }
  | { ok: false; message: string; remaining: number | null };

export async function convertSearchText(text: string): Promise<SentenceResult> {
  const sentence = String(text ?? "").trim();
  if (sentence.length < 2) return { ok: false, message: "찾고 싶은 조건을 문장으로 적어 주세요.", remaining: null };
  if (sentence.length > 200) return { ok: false, message: "200자 이내로 적어 주세요.", remaining: null };

  const status = await getAiStatus();
  if (!status.ok) return { ok: false, message: "지금은 AI 기능을 쓸 수 없어요. 잠시 후 다시 시도해 주세요.", remaining: null };
  if (status.remaining !== null && status.remaining <= 0) {
    return {
      ok: false,
      message:
        status.tier === "guest"
          ? "비회원 AI 이용 횟수를 모두 썼어요. 로그인하면 하루 5회까지 쓸 수 있어요."
          : "오늘 AI 이용 횟수를 모두 썼어요. 내일 다시 이용할 수 있어요.",
      remaining: 0,
    };
  }

  const [areas, categories] = await Promise.all([getAreas(), getCategories().catch(() => [])]);
  const result = await interpretSearchTextSmart(sentence, areas);
  // 업종 말(카페·학원 등)이 있으면 스코어링 업종으로 맞춰 그 업종 점수로 추천순을 보여 준다.
  const categoryName = detectCategory(sentence);
  const category = categoryName ? categories.find((item) => item.name === categoryName) : undefined;
  if (category) {
    result.chips.unshift(`업종 ${category.name}`);
    result.notes = result.notes.filter((note) => !note.startsWith("업종은 아직 미확정"));
    result.found = true;
  }
  // 대구 밖 지역을 말하면 조건은 하나도 적용하지 않고 안내만 한다. 횟수는 1회 차감한다(11/30 함께 정함).
  if (result.unknownAreas.length > 0) {
    const used = await consumeAi("ai1_search_text");
    if (!used.ok) return { ok: false, message: "AI 이용 횟수를 모두 썼어요.", remaining: used.remaining };
    return { ok: false, message: outsideAreaMessage(result.unknownAreas), remaining: used.remaining };
  }
  if (!result.found) {
    // 조건을 하나도 찾지 못하면 횟수를 깎지 않는다.
    return { ok: false, message: "조건을 찾지 못했어요. 지역·월세·면적을 넣어 보세요. (횟수는 차감되지 않았어요)", remaining: status.remaining };
  }

  const used = await consumeAi("ai1_search_text");
  if (!used.ok) {
    return { ok: false, message: "AI 이용 횟수를 모두 썼어요.", remaining: used.remaining };
  }
  const base = filtersToQuery(result.filters);
  const href = category ? `${base}${base.includes("?") ? "&" : "?"}category_id=${category.id}` : base;
  return { ok: true, chips: result.chips, notes: result.notes, href, remaining: used.remaining, source: result.source };
}
