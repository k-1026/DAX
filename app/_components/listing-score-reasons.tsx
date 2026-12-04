import { EXCLUDED_LABELS, NOTE_LABELS, type CategoryScore, type ScoreDetail } from "@/lib/listing/score";

const number = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const percent = (value: number) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
const groupPlacement: Record<string, string> = {
  cost: "md:col-start-1 md:row-start-1",
  space: "md:col-start-1 md:row-start-2",
  fit: "md:col-start-2 md:row-start-1",
  location: "md:col-start-2 md:row-start-2",
  other: "md:col-span-2",
};

// 서버 그룹 정의를 우선하며, 기존 v1/알 수 없는 인자도 빠뜨리지 않는다. 계산값은 변경하지 않는다.
export function groupScoreFactors(item: CategoryScore, score: Pick<ScoreDetail, "group_factors">) {
  const definitions = [
    { key: "cost", title: "비용", keys: ["rent_deposit", "rent", "value"] },
    { key: "space", title: "공간", keys: ["floor", "area_fit", "area", "age"] },
    { key: "location", title: "입지", keys: ["transit", "subway", "station", "bus", "commerce", "demand"] },
    { key: "fit", title: "업종적합", keys: ["use_fit", "building"] },
  ];
  const configured = new Set(Object.values(score.group_factors ?? {}).flat());
  const used = new Set<string>();
  const groups = definitions.map(group => ({
    ...group,
    keys: (score.group_factors?.[group.key] ?? group.keys.filter(key => !configured.has(key)))
      .filter(key => {
        if (!Object.hasOwn(item.factors, key) || used.has(key)) return false;
        used.add(key);
        return true;
      }),
  })).filter(group => group.keys.length > 0);
  const extra = Object.keys(item.factors).filter(key => !used.has(key));
  if (extra.length) groups.push({ key: "other", title: "기타 항목", keys: extra });
  return groups;
}

// 표시할 업종만 선택하며 총점·항목 점수·비중은 다시 계산하지 않는다.
export function selectScoreCategory(score: ScoreDetail | null, categoryId?: number | null): CategoryScore | null {
  if (!score?.items.length) return null;
  if (categoryId != null) return score.items.find(item => item.category_id === categoryId) ?? null;
  return score.items.filter(item => item.total !== null && Number.isFinite(item.total) && !item.excluded).sort((a, b) => b.total! - a.total!)[0] ?? null;
}

export function scoreHighlights(item: CategoryScore, labels: Record<string, string>) {
  const empty = { strongKeys: [] as string[], weakKeys: [] as string[] };
  if (item.excluded) return { ...empty, sentence: EXCLUDED_LABELS[item.excluded] ?? item.excluded };
  const known = Object.entries(item.factors)
    .filter((entry): entry is [string, { score: number; weight: number }] => entry[1].score !== null && Number.isFinite(entry[1].score) && entry[1].weight > 0)
    .sort((a, b) => b[1].weight - a[1].weight);
  if (!known.length) return { ...empty, sentence: "요약할 항목 정보가 아직 부족해요. 정보가 없는 항목을 확인해 주세요." };
  const max = Math.max(...known.map(([, factor]) => factor.score));
  const min = Math.min(...known.map(([, factor]) => factor.score));
  const label = (key: string) => labels[key] ?? key;
  if (max === min) return { ...empty, sentence: known.length === 1 ? `${label(known[0][0])} 항목은 ${number(max)}점이에요.` : `확인된 반영 항목은 모두 ${number(max)}점이에요.` };
  const strongKeys = known.filter(([, factor]) => factor.score === max).map(([key]) => key);
  const weakKeys = known.filter(([, factor]) => factor.score === min).map(([key]) => key);
  const strengths = strongKeys.slice(0, 3).map(label).join("·") + (strongKeys.length > 3 ? " 등" : "");
  const weaknesses = weakKeys.slice(0, 2).map(key => `${label(key)}(${number(min)}점)`).join("·");
  return {
    strongKeys, weakKeys,
    sentence: `${strengths} 항목${max === 100 ? "이 만점인 반면," : ` 점수가 ${number(max)}점으로 높은 반면,`} ${weaknesses}${weakKeys.length > 2 ? " 등은" : "은"} 상대적으로 낮아요.`,
  };
}

function ScoreSummary({ item, labels, selected }: { item: CategoryScore; labels: Record<string, string>; selected: boolean }) {
  const highlights = scoreHighlights(item, labels);
  return (
    <div className="rounded-xl border border-line bg-soft p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">점수 한눈에 보기</h3><span className="text-xs text-muted">{selected ? "선택 업종" : "업종 기준"} · {item.category}</span></div>
      <p className="text-sm leading-5 text-ink">{highlights.sentence}</p>
    </div>
  );
}

export function ListingScoreReasons({ score, categoryId }: { score: ScoreDetail | null; categoryId?: number | null }) {
  if (!score?.items.length) return <p className="text-sm text-muted">아직 이 매물의 점수가 없어요.</p>;
  const focus = selectScoreCategory(score, categoryId);
  const others = score.items.filter(item => item.category_id !== focus?.category_id);
  const renderCategory = (item: CategoryScore) => {
        const selected = item.category_id === categoryId;
        const highlights = scoreHighlights(item, score.labels);
        return <details key={item.category_id} data-score-category={item.category_id} open={selected || (categoryId == null && item.category_id === focus?.category_id)} className="group min-w-0 rounded-xl border border-line bg-panel">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className={`inline-flex flex-wrap items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold ${selected ? "border-category-selected bg-category-selected text-white" : "border-line text-ink"}`}>{item.category}{selected && <span className="text-[10px] font-normal">선택 업종</span>}</span>
            <span className="ml-auto inline-flex items-center gap-2"><span className="rounded-full border border-line bg-soft px-4 py-1.5 text-sm font-medium tabular-nums">{item.total === null ? "점수 없음" : `${number(item.total)}점`}</span><span aria-hidden="true" className="text-xs text-muted group-open:rotate-180">⌄</span></span>
          </summary>
          <div className="flex flex-col gap-2 border-t border-line p-2.5 sm:p-3">
            {item.category_id !== focus?.category_id && !item.excluded && <p className="rounded-lg bg-soft p-3 text-xs leading-5 text-muted">{highlights.sentence}</p>}
            {item.excluded ? <p className="text-sm text-muted">{EXCLUDED_LABELS[item.excluded] ?? item.excluded}</p> : <div className="grid min-w-0 items-stretch gap-2 md:grid-cols-2">
              {groupScoreFactors(item, score).map(group => <section key={group.key} data-factor-group={group.key} aria-label={`${item.category} ${group.title} 인자`} className={`flex min-w-0 flex-col rounded-xl border border-line bg-soft p-2.5 ${groupPlacement[group.key] ?? ""}`}>
                <h4 className="mb-1.5 text-sm font-semibold text-ink">{group.title}</h4>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {group.keys.map(key => {
                    const factor = item.factors[key];
                    const label = score.labels[key] ?? key;
                    return <div key={key} data-score-factor={key} className="grid min-w-0 flex-1 gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5">
                      <div className="min-w-0"><h5 className="text-sm font-medium">{label}</h5></div>
                      <div className="grid min-w-0 grid-cols-2 gap-3">
                        <div className="min-w-0"><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0.5 text-xs text-muted"><span>비중</span><span className="whitespace-nowrap tabular-nums">{number(factor.weight)}%</span></div><div aria-hidden="true" className="h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-category-selected" style={{ width: `${percent(factor.weight)}%` }} /></div></div>
                        <div className="min-w-0"><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0.5 text-xs"><span className="text-muted">항목 점수</span><span className="whitespace-nowrap tabular-nums">{factor.score === null ? "정보 없음" : `${number(factor.score)}점`}</span></div><div aria-hidden="true" className="h-1.5 rounded-full bg-line">{factor.score !== null && <div className="h-full rounded-full bg-[var(--score-ring)]" style={{ width: `${percent(factor.score)}%` }} />}</div></div>
                      </div>
                    </div>;
                  })}
                </div>
              </section>)}
            </div>}
            {item.notes.map(note => <p key={note} className="text-xs leading-5 text-muted">ⓘ {NOTE_LABELS[note] ?? note}</p>)}
          </div>
        </details>;
      };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {focus ? <ScoreSummary item={focus} labels={score.labels} selected={categoryId != null} /> : <p className="rounded-xl bg-soft p-3 text-sm text-muted">{categoryId != null ? "선택 업종의 점수는 아직 없어요. 다른 업종 비교에서 근거를 확인할 수 있어요." : "아직 총점이 산정된 업종이 없어요. 다른 업종 비교에서 부족한 정보를 확인해 주세요."}</p>}
      <p className="text-xs leading-5 text-muted">비중은 항목의 중요도, 항목 점수는 100점 만점의 평가값이에요.</p>
      {focus && renderCategory(focus)}
      {others.length > 0 && <details data-score-comparison className="min-w-0">
        <summary className="w-fit cursor-pointer list-none rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink outline-none hover:bg-soft focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">다른 업종 비교 <span className="text-muted">({others.length}) ▾</span></summary>
        <div className="mt-2 flex min-w-0 flex-col gap-2">
          <p className="text-xs leading-5 text-muted">업종마다 평가 비중이 달라요. 업종별 점수 차이가 실제 영업 성과를 뜻하지는 않아요.</p>
          {others.map(renderCategory)}
        </div>
      </details>}
    </div>
  );
}
