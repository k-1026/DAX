type Item = { label: string; value: number | null; tone?: "normal" | "ok" | "bad" | "muted" };
const colors = { normal: "var(--accent)", ok: "var(--ok)", bad: "var(--bad)", muted: "var(--faint)" };

// 원본 건수를 같은 축에 표시한다. null은 0으로 바꾸지 않는다.
export function AdminBreakdownChart({ items, unit = "건" }: { items: Item[]; unit?: string }) {
  const maximum = Math.max(1, ...items.flatMap(item => item.value === null ? [] : [item.value]));
  return <div className="flex flex-col gap-4">
    {items.map(item => <div key={item.label} className="admin-horizontal-row">
      <span>{item.label}</span>
      <span className="tabular-nums text-muted">{item.value === null ? "기록 없음" : `${item.value.toLocaleString("ko-KR")}${unit}`}</span>
      <div className="overflow-hidden rounded-full bg-soft" role="img" aria-label={`${item.label}: ${item.value === null ? "기록 없음" : `${item.value}${unit}`}`}>
        {item.value !== null && <div className="h-full rounded-full" style={{ width: `${Math.max(0, item.value) / maximum * 100}%`, backgroundColor: colors[item.tone ?? "normal"] }} />}
      </div>
    </div>)}
  </div>;
}
