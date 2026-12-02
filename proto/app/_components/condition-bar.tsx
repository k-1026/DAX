"use client";
// 지도 위 작은 조건 막대. 필터는 지도 공간을 밀지 않고 아래로 펼쳐진다.
import { useEffect, useState } from "react";
import { APPLY_EVENT, useSearchApplying } from "./auto-apply-form";
import { OPEN_TOUR_CONDITIONS } from "./search-tutorial";

export function ConditionBar({
  summary,
  defaultOpen,
  actions,
  children,
}: {
  summary: string;
  defaultOpen: boolean;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const applying = useSearchApplying("search-form");
  useEffect(() => {
    const onApplying = (event: Event) => {
      const detail = (event as CustomEvent<{ formId: string; pending: boolean }>).detail;
      if (detail?.formId === "search-form" && detail.pending) setOpen(false);
    };
    window.addEventListener(APPLY_EVENT, onApplying);
    const openForTour = () => setOpen(true);
    window.addEventListener(OPEN_TOUR_CONDITIONS, openForTour);
    return () => {
      window.removeEventListener(APPLY_EVENT, onApplying);
      window.removeEventListener(OPEN_TOUR_CONDITIONS, openForTour);
    };
  }, []);
  return (
    <section aria-label="검색 조건" className="absolute left-3 top-3 z-30 hidden max-h-[calc(100%-24px)] w-[380px] min-w-0 max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-lg lg:flex">
      <div className="flex shrink-0 items-center p-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-accent/40 px-3 text-left text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
          <h2 className="sr-only">조건</h2>
          <span className="truncate text-sm font-medium">{summary || "업종 · 지역 · 예산으로 공실 찾기"}</span>
          {applying && <span role="status" className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent">추천에 반영 중…</span>}
          <span className="ml-auto shrink-0 text-xs">{open ? "▲" : "▼"}</span>
        </button>
      </div>
      <div className={open ? "min-h-0 overflow-y-auto overscroll-contain border-t border-line px-4 py-3.5" : "hidden"}>{children}</div>
      {open && <div className="shrink-0 border-t border-line bg-panel px-3 py-2">{actions}</div>}
    </section>
  );
}
