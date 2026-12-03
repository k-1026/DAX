import Image from "next/image";

// 첫 접속은 일반 로딩, 조건 적용은 추천 진행 화면으로 구분한다.
// 점수가 없으므로 "스코어링"이라고는 말하지 않는다.

export function RecommendLoading() {
  return (
    // 첫 진입에는 이전 레이아웃을 흉내 낸 조건 줄·빈 패널을 표시하지 않는다.
    <div className="flex min-h-[18rem] min-w-0 flex-1 items-center justify-center lg:min-h-0" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-panel px-6 py-5">
        <span aria-hidden="true" className="size-8 animate-spin rounded-full border-2 border-accent/20 border-t-accent motion-reduce:animate-none" />
        <p className="text-sm text-muted">매물을 불러오고 있어요…</p>
      </div>
    </div>
  );
}

export function RecommendProgress() {
  return (
    <section role="status" aria-live="polite" aria-label="조건 적용 중" className="flex h-full min-h-0 items-center justify-center overflow-y-auto px-6 py-4">
      <div className="my-auto flex w-full max-w-lg flex-col items-center gap-5">
        <div className="flex items-center justify-center gap-6">
          <div aria-hidden="true" className="h-32 w-28 shrink-0">
            <span className="agent-mascot-motion block h-full w-full">
              <Image src="/characters/jjiks-searching-transparent.webp" alt="" width={112} height={128} loading="eager" unoptimized className="h-full w-full object-contain motion-reduce:hidden" />
              <Image src="/characters/jjiks-searching-still.png" alt="" width={112} height={128} unoptimized className="hidden h-full w-full object-contain motion-reduce:block" />
            </span>
          </div>
          <div role="progressbar" aria-label="AI 추천 준비 진행 중" className="size-28 shrink-0 animate-spin rounded-full border-4 border-accent/20 border-t-accent motion-reduce:animate-none" />
        </div>
        <div className="flex flex-col items-center gap-2 text-center text-2xl font-bold leading-snug text-muted"><span>추천 준비 중</span><span className="text-accent">잠시만 기다려 주세요</span></div>
      </div>
    </section>
  );
}
