"use server";
// AI 상담견 공실이: 대화로 고른 조건(업종·월세·동네·넓이)으로 미리 검색해서 몇 곳인지, 1번 매물과 업종 점수를 알려 준다.
// 결과 상위 3곳은 Gemini에 보내 "추천 한마디"를 받는다. Gemini가 실패하거나 키가 없으면 한마디 없이 기존 안내만 보여 준다.
import { askGeminiJson } from "@/lib/ai/gemini";
import { buildGongsilCommentUser, GONGSIL_COMMENT_SCHEMA, GONGSIL_COMMENT_SYSTEM, toGongsilComment } from "@/lib/ai/gongsil-comment";
import { filtersToQuery, type InterpretedFilters } from "@/lib/ai/search-text";
import { consumeAi, getAiStatus } from "@/lib/ai/usage";
import { RANGES, SQM_PER_PYEONG } from "@/lib/search/ranges";
import { FLOOR_OPTIONS, SORTS, getCategories, searchListings, type SortKey } from "@/lib/search/listings";

/** category: 업종 번호(점수 기준). 고르지 않으면 null. */
export type GongsilChoice = { category?: number | null; rent: number | null; gu: string | null; area: [number | null, number | null] | null };
/** 공실이가 묻지 않지만 화면에 이미 걸려 있는 조건(층·보증금). 몇 곳인지 셀 때 함께 넣어 화면과 숫자를 맞춘다. */
export type GongsilKeep = { floors: string[]; deposit_max: number | null; sort?: string | null };
export type GongsilResult =
  | { ok: true; total: number; href: string; first: { place: string; deposit: number | null; rent: number | null; score: number | null } | null; remaining: number | null; /** Gemini가 쓴 추천 한마디. 못 받았으면 null */ comment: string | null }
  | { ok: false; href: string; reason?: "limit" };

export type GongsilStart = { ok: boolean; guest: boolean; remaining: number | null; limit: number | null; period: "total" | "day"; categories: { id: number; name: string }[] };

// 대화를 시작하기 전에 남은 횟수를 본다(차감 없음).
export async function gongsilStart(): Promise<GongsilStart> {
  const [status, categories] = await Promise.all([getAiStatus(), getCategories().catch(() => [])]);
  return { ok: status.ok, guest: status.tier === "guest", remaining: status.remaining, limit: status.limit, period: status.period, categories };
}

const GU = ["중구", "동구", "서구", "남구", "북구", "수성구", "달서구", "달성군"];
const toSqm = (pyeong: number) => Math.round(pyeong * SQM_PER_PYEONG);

export async function gongsilFind(choice: GongsilChoice, keep: GongsilKeep = { floors: [], deposit_max: null }): Promise<GongsilResult> {
  const filters: InterpretedFilters = { gu: [], dong: [], floors: [] };
  const floors = (Array.isArray(keep.floors) ? keep.floors : []).filter((key) => FLOOR_OPTIONS.some((option) => option.key === key));
  const deposit = typeof keep.deposit_max === "number" && keep.deposit_max > 0 && keep.deposit_max < RANGES.deposit.max ? Math.round(keep.deposit_max) : undefined;
  if (choice.gu && GU.includes(choice.gu)) filters.gu = [choice.gu];
  if (typeof choice.rent === "number" && choice.rent > 0 && choice.rent < RANGES.rent.max) filters.rent_max = Math.round(choice.rent);
  if (choice.area) {
    const [min, max] = choice.area;
    if (typeof min === "number" && min > RANGES.area.min) filters.area_min = toSqm(min);
    if (typeof max === "number" && max < RANGES.area.max) filters.area_max = toSqm(max);
  }
  const category = typeof choice.category === "number" && Number.isInteger(choice.category) && choice.category > 0 && choice.category < 1_000_000
    ? choice.category
    : undefined;
  const base = filtersToQuery(filters);
  // 업종을 골랐으면 그 업종 점수로 추천순을 보도록 주소에 싣는다.
  const href = category === undefined ? base : `${base}${base.includes("?") ? "&" : "?"}category_id=${category}`;

  try {
    const result = await searchListings(
      { gu: filters.gu, dong: [], floors, rent_max: filters.rent_max, deposit_max: deposit, area_min: filters.area_min, area_max: filters.area_max, category_id: category },
      SORTS.some((option) => option.key === keep.sort) ? (keep.sort as SortKey) : "recommended",
      0,
    );
    if (result.error || result.rate_limited || result.total === null) return { ok: false, href };
    const card = result.items[0];
    // 결과를 보여 줄 때 1회 차감한다. 맞는 매물이 0곳이면 차감하지 않는다.
    let remaining: number | null = null;
    if (result.total > 0) {
      const used = await consumeAi("ai4_assistant");
      if (!used.ok) return { ok: false, href, reason: "limit" };
      remaining = used.remaining;
    } else {
      remaining = (await getAiStatus()).remaining;
    }
    // 맞는 매물이 있을 때만 Gemini에게 추천 한마디를 받는다(횟수는 위에서 이미 1회 차감).
    let comment: string | null = null;
    if (result.total > 0) {
      const place = (item: (typeof result.items)[number]) => `${item.gu} ${item.dong}${item.floor ? ` ${item.floor}` : ""}`;
      const categoryName = category === undefined ? null : ((await getCategories().catch(() => [])).find((c) => c.id === category)?.name ?? null);
      const conditions = [
        filters.gu.length ? filters.gu.join("·") : null,
        filters.rent_max !== undefined ? `월세+관리비 ${filters.rent_max}만원 이하` : null,
        deposit !== undefined ? `보증금 ${deposit}만원 이하` : null,
        filters.area_min !== undefined ? `전용 ${Math.round(filters.area_min / SQM_PER_PYEONG)}평 이상` : null,
        filters.area_max !== undefined ? `전용 ${Math.round(filters.area_max / SQM_PER_PYEONG)}평 이하` : null,
      ].filter((value): value is string => Boolean(value));
      const answer = await askGeminiJson({
        system: GONGSIL_COMMENT_SYSTEM,
        user: buildGongsilCommentUser({
          category: categoryName,
          conditions,
          total: result.total,
          items: result.items.slice(0, 3).map((item, index) => ({
            rank: index + 1,
            place: place(item),
            deposit: item.deposit,
            rent: item.rent,
            maintenance_fee: item.maintenance_fee,
            area_pyeong: item.area_m2 === null ? null : Math.round(item.area_m2 / SQM_PER_PYEONG),
            recommended_use: item.recommended_use,
            score: categoryName ? item.score : null,
          })),
        }),
        schema: GONGSIL_COMMENT_SCHEMA as unknown as Record<string, unknown>,
        // 대화 화면이 오래 멈추지 않도록 짧게 기다린다.
        timeoutMs: 7_000,
        purpose: "other",
      });
      if (answer.ok) comment = toGongsilComment(answer.data);
    }
    return {
      ok: true,
      total: result.total,
      remaining,
      comment,
      href,
      first: card ? { place: `${card.gu} ${card.dong}${card.floor ? ` ${card.floor}` : ""}`, deposit: card.deposit, rent: card.rent, score: card.score } : null,
    };
  } catch {
    return { ok: false, href };
  }
}
