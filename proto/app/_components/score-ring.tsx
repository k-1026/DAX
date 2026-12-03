// 기존 사용처 이름은 유지하고 저장된 점수를 타원형 배지로 표현한다. 점수 계산은 하지 않는다.
export function tiedRoundedScores(scores: (number | null)[]) {
  const counts = new Map<number, number>();
  for (const score of scores) {
    if (score === null || !Number.isFinite(score)) continue;
    const rounded = Math.round(score);
    counts.set(rounded, (counts.get(rounded) ?? 0) + 1);
  }
  return new Set(Array.from(counts).filter(([, count]) => count > 1).map(([value]) => value));
}

export function ScoreRing({ score, showDecimal = false }: { score: number | null; showDecimal?: boolean }) {
  const value = score !== null && Number.isFinite(score) ? (showDecimal ? score.toFixed(1) : String(Math.round(score))) : null;
  return (
    <span role="img" aria-label={value === null ? "점수 미확정" : `${value}점 (100점 만점)`} className="inline-flex h-[52px] w-[78px] shrink-0 self-center items-center justify-center rounded-full bg-soft">
      <span aria-hidden="true" className="inline-flex items-baseline justify-center gap-0.5 whitespace-nowrap leading-none">
        <span className={value === null ? "text-xs text-muted" : `${showDecimal ? "text-xl" : "text-2xl"} font-semibold leading-none tabular-nums text-ink`}>{value === null ? "미확정" : value}</span>
        {value !== null && <span className="text-xs text-muted">점</span>}
      </span>
    </span>
  );
}
