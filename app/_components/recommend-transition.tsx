"use client";
import { useSearchApplying } from "./auto-apply-form";
import { RecommendProgress } from "./recommend-loading";

// 최초 서버 로딩과 분리: 추천 버튼으로 실행한 전환 동안에만 표시한다.
export function RecommendTransition({children}: {children: React.ReactNode}) {
  const desktopPending = useSearchApplying("search-form");
  const mobilePending = useSearchApplying("search-form-mobile");
  const pending = desktopPending || mobilePending;
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" aria-busy={pending}>
    <link rel="preload" as="image" href="/characters/jjiks-searching-transparent.webp" />
    <div inert={pending} className="flex min-h-0 flex-1 flex-col">{children}</div>
    {pending && <div className="absolute inset-0 z-20 rounded-2xl bg-panel/75"><RecommendProgress /></div>}
  </div>;
}
