// 저장된 추천 점수를 100점 만점의 원형 그래프로 표현한다. 점수 계산은 하지 않는다.
export function ScoreRing({ score }: { score: number | null }) {
  const value = score !== null && Number.isFinite(score) ? Math.round(score) : null;
  const progress = value === null ? 0 : Math.min(100, Math.max(0, value));
  return (
    <span role="img" aria-label={value === null ? "점수 미확정" : `${value}점 (100점 만점)`} className="relative inline-flex size-[52px] shrink-0 self-center items-center justify-center">
      <svg viewBox="0 0 52 52" className="absolute inset-0 size-full -rotate-90" fill="none" aria-hidden="true">
        <circle cx="26" cy="26" r="22" stroke="var(--score-ring-track)" strokeWidth="6" />
        {progress > 0 && <circle cx="26" cy="26" r="22" pathLength="100" stroke="var(--score-ring)" strokeWidth="6" strokeLinecap="round" strokeDasharray="100" strokeDashoffset={100 - progress} />}
      </svg>
      <span aria-hidden="true" className="relative flex flex-col items-center gap-0.5 leading-none">
        <span className={value === null ? "text-[10px] text-muted" : "text-base font-semibold leading-none tabular-nums text-ink"}>{value === null ? "미확정" : value}</span>
        <span className="text-[10px] text-faint">점</span>
      </span>
    </span>
  );
}
