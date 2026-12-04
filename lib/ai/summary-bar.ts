import type { SearchSummary } from "@/lib/search/summary";

export function summaryBarContent(summary: SearchSummary) {
  const total = summary.total.toLocaleString("ko-KR");
  if (summary.total === 0) return {
    sentence: "조건에 맞는 매물이 없어 지역이나 금액 조건을 조금 넓혀보세요.",
    total, area: "해당 없음", monthly: "해당 없음",
  };
  const top = summary.by_gu[0];
  const sentence = top
    ? summary.by_gu.length === 1
      ? `${top.name}에서 조건에 맞는 매물을 찾았어요.`
      : `${top.name}에 조건에 맞는 매물이 가장 많이 모여 있어요.`
    : "조건에 맞는 매물의 지역과 임대료를 한눈에 비교해 보세요.";
  const money = (value: number) => Math.round(value).toLocaleString("ko-KR");
  return {
    sentence, total, area: top?.name ?? "정보 없음",
    monthly: summary.monthly_p25 !== null && summary.monthly_p75 !== null
      ? `${money(summary.monthly_p25)}~${money(summary.monthly_p75)}만원` : "정보 없음",
  };
}
