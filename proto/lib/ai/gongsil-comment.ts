// 공실이(찍스) 추천 한마디의 순수 부품: 질문 문장(프롬프트), 답의 모양(schema), 답 검사.
// 버튼으로 고른 조건의 검색 결과(상위 3곳)를 Gemini에 주고, 왜 볼 만한지 짧게 말해 달라고 한다.
// Gemini 답은 그대로 믿지 않고 여기서 다시 검사한다. 시험에서 바로 불러 쓰도록 값 import 없이 만든다.

export type GongsilCommentItem = {
  rank: number;
  place: string;
  deposit: number | null;
  rent: number | null;
  maintenance_fee: number | null;
  area_pyeong: number | null;
  recommended_use: string | null;
  score: number | null;
};

export type GongsilCommentInput = {
  /** 고른 업종 이름. 고르지 않았으면 null */
  category: string | null;
  /** 고른 조건을 사람 말로 적은 것 (예: "월세 100만원 이하") */
  conditions: string[];
  total: number;
  items: GongsilCommentItem[];
};

/** Gemini가 돌려줄 JSON 모양 */
export const GONGSIL_COMMENT_SCHEMA = {
  type: "object",
  properties: { comment: { type: "string" } },
  required: ["comment"],
} as const;

export const GONGSIL_COMMENT_MAX = 220;

export const GONGSIL_COMMENT_SYSTEM = [
  "너는 대구 빈 상가 추천 서비스의 상담 캐릭터다. 대구 사투리(~예, ~심더, ~이소)로 친근하게 말한다.",
  "아래 JSON은 사용자가 고른 조건과, 그 조건으로 찾은 매물 상위 몇 곳이다.",
  "할 일: 상위 매물을 서로 견주어, 어떤 점에서 볼 만한지 2문장 이내(공백 포함 200자 이내)로 말한다.",
  "규칙:",
  "- JSON에 있는 숫자와 사실만 쓴다. 없는 정보(유동 인구, 주변 상권, 수익, 권리금 등)는 지어내지 않는다.",
  "- 금액 단위는 만원, 넓이 단위는 평이다. 숫자를 바꾸거나 새로 계산해서 만들지 않는다.",
  "- 점수(score)는 고른 업종 기준 추천 점수(100점 만점)다. 점수가 없으면 점수 이야기를 하지 않는다.",
  "- 계약을 권하거나 성공을 장담하지 않는다. 현장 확인이 필요하다는 뜻은 유지한다.",
  "- 매물은 '1번', '2번'처럼 순위 번호로 부른다. 인사말, 목록 기호, 줄바꿈 없이 문장만 쓴다.",
].join("\n");

export function buildGongsilCommentUser(input: GongsilCommentInput): string {
  return JSON.stringify({
    category: input.category,
    conditions: input.conditions.slice(0, 8),
    total: input.total,
    items: input.items.slice(0, 3),
  });
}

/** Gemini 답에서 한마디만 꺼내 검사한다. 쓸 수 없으면 null(화면은 한마디 없이 기존 안내만 보여 준다). */
export function toGongsilComment(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = (data as { comment?: unknown }).comment;
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < 10) return null;
  // 주소(링크)나 연락처처럼 보이는 글은 쓰지 않는다.
  if (/https?:\/\/|www\.|@/i.test(text)) return null;
  if (text.length <= GONGSIL_COMMENT_MAX) return text;
  // 너무 길면 마지막으로 끝난 문장까지만 쓴다.
  const cut = text.slice(0, GONGSIL_COMMENT_MAX);
  const end = Math.max(cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"), cut.lastIndexOf("예 "), cut.lastIndexOf("더 "));
  return end >= 20 ? cut.slice(0, end + 1).trim() : null;
}
