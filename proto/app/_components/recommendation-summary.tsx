import type { SearchSummary } from "@/lib/search/summary";
import { summaryBarContent } from "@/lib/ai/summary-bar";
import { summaryText } from "@/lib/ai/summary-text";

export function RecommendationSummary({ summary, children }: { summary: SearchSummary; children?: React.ReactNode }) {
  const content = summaryBarContent(summary);
  const chip = "inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-panel/80 px-2 py-0.5 text-[11px] leading-4 text-muted";
  return (
    <div className="flex shrink-0 items-start gap-3 border-b border-line px-4 py-2">
    <h2 className="shrink-0 pt-1.5 text-sm font-medium">추천</h2>
    <details className="group min-w-0 flex-1 overflow-hidden rounded-lg bg-accent-soft/40" aria-label="AI 분석 요약">
      <summary className="flex min-h-12 cursor-pointer list-none flex-col justify-center gap-1 px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="shrink-0 text-xs font-medium text-accent">AI 분석 요약</h3>
          <p className="min-w-0 flex-1 truncate text-xs text-ink" title={content.sentence}>{content.sentence}</p>
          <span className="shrink-0 text-[11px] font-medium text-accent">
            <span className="group-open:hidden">자세히 보기 ▾</span>
            <span className="hidden group-open:inline">접기 ▴</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={chip}>매물 수 <strong className="font-medium text-accent">{content.total}곳</strong></span>
          <span className={chip}>주요 지역 <strong className="font-medium text-accent">{content.area}</strong></span>
          <span className={chip} title="매물 월세+관리비의 가운데 50% 범위예요.">월세+관리비(보통) <strong className="font-medium text-accent">{content.monthly}</strong></span>
        </div>
      </summary>
      <div className="flex flex-col gap-3 border-t border-accent/15 bg-panel/60 px-4 py-3">
        <p className="text-sm leading-6 text-muted">{summaryText(summary)}</p>
        {children}
      </div>
    </details>
    </div>
  );
}
