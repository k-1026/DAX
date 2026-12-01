// 관리자 "구독·결제 현황": 구독 상태와 결제 기록을 보여 준다(읽기만, 결제·환불 버튼 없음).
// 결제 기록에는 가린 이름과 주문 번호 끝 4자리만 보여 주고, 이메일은 보여 주지 않는다.
// 영역: 상단 안내, ① 지금 상태, ② 몇 개월째, ③ 월별 결제·수익, ④ 결제 기록(기간·페이지). CSV 다운로드는 보류.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  RECORDS_PER_PAGE,
  fetchBillingInputs,
  fetchRecords,
  maskName,
  monthlyParts,
  monthsParts,
  orderTail,
  recordRange,
  recordView,
  statusParts,
  type MonthRow,
  type RecordView,
} from "@/lib/admin/billing";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "구독·결제 현황 | DːON 관리자", robots: { index: false, follow: false } };

type Tone = "ok" | "warn" | "";
const toneText: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", "": "text-muted" };
const n = (value: number) => value.toLocaleString("ko-KR");
const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

function Tile({ label, value, hint, tone = "", dot }: { label: string; value: string; hint?: string; tone?: Tone; dot?: string }) {
  return (
    <div className="rounded-xl bg-soft px-3 py-2.5">
      <p className="text-xs text-muted">
        {dot && <i className="mr-1 inline-block size-2 rounded-sm align-[1px]" style={{ background: dot }} aria-hidden="true" />}
        {label}
      </p>
      <p className="mt-0.5">
        <span className="text-xl font-medium">{value}</span>
        {hint && <span className={`ml-1.5 text-xs ${toneText[tone]}`}>{hint}</span>}
      </p>
    </div>
  );
}

function Heading({ tag, title, know }: { tag: string; title: string; know: string }) {
  return (
    <div className="mb-2">
      <h2 className="text-[0.9375rem] font-medium">
        <span className="mr-1.5 rounded-md bg-ink px-1.5 py-px align-[1px] text-[0.6875rem] text-white">{tag}</span>
        {title}
      </h2>
      <p className="mt-1.5 text-xs text-muted">알 수 있는 것: {know}</p>
    </div>
  );
}

/** 설명 줄("알 수 있는 것")과 아래 내용을 나누는 선. ①②③ 공통 */
function Divider() {
  return <div className="mb-3 border-t border-line" />;
}

// ① 막대 세 색: 여유 있음 → 재결제 안내 대상 → 해지 의사
const GREEN = "#1D9E75";
const ORANGE = "#EF9F27";
const PURPLE = "#7F77DD";

/** ① 막대 한 칸. 칸 안에 이름과 숫자를 쓰고, 좁아서 안 들어가면 숨긴다(아래 색 설명 줄에 항상 있음). */
function Segment({ value, color, ink, label }: { value: number; color: string; ink: string; label: string }) {
  if (value <= 0) return null;
  return (
    <div className="flex min-w-0 items-center overflow-hidden px-2" style={{ flexGrow: value, flexBasis: 0, background: color, color: ink }} title={`${label} ${value}명`}>
      <span className="truncate text-xs">{label} {n(value)}</span>
    </div>
  );
}

const MONTH_RANGES = [3, 6, 12] as const;
const won = (value: number) => `${n(value)}원`;
const monthLabel = (key: string) => `${Number(key.slice(5, 7))}월`;
const monthYearLabel = (key: string, nowKey: string) => (key.slice(0, 4) === nowKey.slice(0, 4) ? monthLabel(key) : `${key.slice(2, 4)}년 ${monthLabel(key)}`);

/** 연장률 칸: 진행 중인 달은 "집계 중", 첫 달은 "- (첫 달)", 그 외에는 "67% (9명 중 6명)" */
function RenewalCell({ row }: { row: MonthRow }) {
  if (row.current) return <span className="text-faint">집계 중</span>;
  if (row.prevPayers === null) return <span className="text-faint">- (첫 달)</span>;
  if (row.prevPayers === 0) return <span className="text-faint">-</span>;
  return (
    <>
      {pct(row.renewals, row.prevPayers)}% <span className="text-xs text-faint">({n(row.prevPayers)}명 중 {n(row.renewals)}명)</span>
    </>
  );
}

const th = "whitespace-nowrap border-b border-line px-2.5 py-2 text-left text-xs font-normal text-muted";
const td = "whitespace-nowrap border-b border-line px-2.5 py-2 tabular-nums";

/** ② 막대 한 줄. muted이면 회색(1개월째: ③ 표와 겹치는 정보라 맥락용). */
function MonthBar({ label, sub, value, whole, muted = false }: { label: string; sub?: string; value: number; whole: number; muted?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-[0.8125rem]">
      <span className={`w-28 shrink-0 leading-tight ${muted ? "text-muted" : ""}`}>
        {label}
        {sub && <span className="block text-xs text-faint">{sub}</span>}
      </span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-soft">
        <div className={`h-full rounded-full ${muted ? "bg-faint" : "bg-accent"}`} style={{ width: `${pct(value, whole)}%` }} />
      </div>
      <span className="w-24 shrink-0 text-right tabular-nums text-muted">
        {n(value)}명 ({pct(value, whole)}%)
      </span>
    </div>
  );
}

/** 데이터를 읽은 시각을 "12월 1일 09:30"처럼 한국 시간으로 쓴다. */
function asOfLabel(date: Date) {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("month")}월 ${get("day")}일 ${get("hour")}:${get("minute")}`;
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const badgeTone: Record<RecordView["tone"], string> = {
  ok: "bg-ok-soft text-ok",
  bad: "bg-bad-soft text-bad",
  wait: "bg-soft text-muted",
  refund: "bg-[#EEEDFE] text-[#534AB7]",
};

/** "12/1 09:14" (한국 시간) */
function shortTime(iso: string) {
  const kst = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const mm = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${kst.getUTCMonth() + 1}/${kst.getUTCDate()} ${hh}:${mm}`;
}

/** "2026-11-01" → "11월 1일" */
const dayLabel = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

/** 지금 주소의 다른 조건(월별 기간 등)은 그대로 두고 일부만 바꾼 주소 */
function billingHref(params: Record<string, string | string[] | undefined>, changes: Record<string, string>) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const one = Array.isArray(value) ? value[0] : value;
    if (one !== undefined) next.set(key, one);
  }
  for (const [key, value] of Object.entries(changes)) next.set(key, value);
  return `/admin/billing?${next.toString()}`;
}

async function AdminBillingContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const rawMonths = Number(Array.isArray(params.months) ? params.months[0] : params.months);
  const range = (MONTH_RANGES as readonly number[]).includes(rawMonths) ? rawMonths : 3;

  const asOf = asOfLabel(new Date());
  const supabase = await createClient();
  const inputs = await fetchBillingInputs(supabase);
  const s = statusParts(inputs.subs, inputs.members, inputs.now);
  const m = monthsParts(inputs.subs, inputs.now);
  const monthly = monthlyParts(inputs.orders, inputs.now, range);
  const nowKey = monthly.rows[0]?.key ?? "";
  const r = "text-right";

  // ④ 결제 기록: 기간(기본 최근 30일)과 페이지
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const recRange = recordRange(one("from"), one("to"), inputs.now);
  const rawPage = Math.floor(Number(one("page")));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const records = await fetchRecords(supabase, recRange, page);
  const pages = Math.max(1, Math.ceil(records.total / RECORDS_PER_PAGE));
  const firstNo = records.total === 0 ? 0 : (page - 1) * RECORDS_PER_PAGE + 1;
  const lastNo = Math.min(records.total, page * RECORDS_PER_PAGE);

  return (
    <>
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-[0.9375rem] font-medium">구독·결제 현황</h2>
        <span className="text-xs text-muted">데이터 기준: {asOf}</span>
      </div>
      <p className="mt-0.5 mb-2.5 text-xs text-muted">
        이 화면으로 알 수 있는 것: 지금 구독 중인 사람이 몇 명인지, 꾸준히 이어서 구독하는 사람이 몇 명인지, 달마다 결제와 수익이 얼마나 들어왔는지.
        결제 기록에는 가린 이름(김*연)과 주문 번호 끝 4자리만 보여 주고, 이메일은 보여 주지 않아요. 보기 전용 화면이에요(결제·환불을 처리하는 버튼은 없어요).
      </p>
      <p className="rounded-[10px] bg-soft px-3 py-2 text-sm text-muted">
        지금은 모두 <b className="font-medium text-ink">시험 결제</b>예요. 실제 돈이 오가지 않았어요.
      </p>
    </section>

    <section className="card p-4">
      <Heading tag="①" title="지금 상태" know="오늘 기준으로 구독 중인 사람, 곧 끝나거나 해지한 사람" />
      <Divider />
      {inputs.failed ? (
        <p className="text-sm text-bad">구독 정보를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2.5">
            <Tile label="구독 중" value={`${n(s.subscribers)}명`} hint={s.members > 0 ? `회원의 ${pct(s.subscribers, s.members)}%` : ""} />
            <Tile label="장기 고객 (3개월 이상)" value={`${n(s.longTerm)}명`} hint={s.subscribers > 0 ? `구독자의 ${pct(s.longTerm, s.subscribers)}%` : ""} tone="ok" />
            <Tile label="7일 안 만료" value={`${n(s.endingSoon)}명`} hint="재결제 안내 대상" dot={ORANGE} />
            <Tile label="해지 예약" value={`${n(s.cancelReserved)}명`} hint="해지 의사" dot={PURPLE} />
          </div>
          {s.subscribers === 0 ? (
            <p className="mt-3 text-sm text-muted">아직 구독 중인 사람이 없어요.</p>
          ) : (
            <>
              <div
                className="mt-3.5 flex h-8 w-full overflow-hidden rounded-md bg-soft"
                role="img"
                aria-label={`여유 있음 ${s.relaxed}명, 재결제 안내 대상 ${s.endingSoon}명, 해지 의사 ${s.cancelReserved}명`}
              >
                <Segment value={s.relaxed} color={GREEN} ink="#E1F5EE" label="여유 있음" />
                <Segment value={s.endingSoon} color={ORANGE} ink="#412402" label="재결제 안내 대상" />
                <Segment value={s.cancelReserved} color={PURPLE} ink="#EEEDFE" label="해지 의사" />
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <li><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: GREEN }} />여유 있음 {n(s.relaxed)}명</li>
                <li><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: ORANGE }} />재결제 안내 대상 {n(s.endingSoon)}명</li>
                <li><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: PURPLE }} />해지 의사 {n(s.cancelReserved)}명</li>
              </ul>
            </>
          )}
          <p className="mt-2.5 text-xs text-faint">
            한 사람은 한 색에만 들어가요: 해지 버튼을 눌렀으면 해지 의사, 아니면서 7일 안에 끝나면 재결제 안내 대상, 둘 다 아니면 여유 있음. 세 색을 더하면 구독 중이에요. 전체 회원은 관리자 계정을 뺀 {n(s.members)}명 기준이에요.
          </p>
        </>
      )}
    </section>

    <section className="card p-4">
      <Heading tag="②" title="몇 개월째 이어서 구독 중인지" know="장기 고객(3개월 이상 이어서 구독)이 몇 명인지, 구독자가 몇 개월째 이어서 구독 중인지 (사람 수 기준, 한 사람은 한 번만 셈)" />
      <Divider />
      {inputs.failed ? (
        <p className="text-sm text-bad">구독 정보를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>
      ) : m.total === 0 ? (
        <p className="text-sm text-muted">아직 구독 중인 사람이 없어요.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <MonthBar label="1개월째" sub={`신규 ${n(m.newcomers)} · 복귀 ${n(m.returners)}`} value={m.first} whole={m.total} muted />
          <MonthBar label="2개월째" value={m.second} whole={m.total} />
          <MonthBar label="3~5개월" sub="장기" value={m.threeToFive} whole={m.total} />
          <MonthBar label="6개월 이상" sub="장기" value={m.sixPlus} whole={m.total} />
        </div>
      )}
      <p className="mt-2.5 text-xs text-faint">끊기지 않고 이어서 구독한 기간이에요. 중간에 끊겼다가 다시 구독하면 1개월째부터 다시 세요.</p>
    </section>

    <section className="card p-4">
      <Heading tag="③" title="월별 결제·수익" know="달마다 새로 온 사람(신규), 돌아온 사람(복귀), 이어서 결제한 사람(연장)이 몇 명인지, 지난달 구독자 중 몇 %가 이어서 결제했는지, 환불을 뺀 실제 수익이 얼마인지" />
      <Divider />
      <nav className="mb-2.5 flex w-fit gap-0.5 rounded-[10px] bg-soft p-0.5" aria-label="월별 표 기간">
          {MONTH_RANGES.map((value) => (
            <Link
              key={value}
              href={billingHref(params, { months: String(value) })}
              scroll={false}
              aria-current={range === value ? "true" : undefined}
              className={`rounded-lg px-2.5 py-1 text-xs ${range === value ? "bg-panel font-medium text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}
            >
              {value === 3 ? "최근 3개월" : `${value}개월`}
            </Link>
          ))}
      </nav>
      {inputs.ordersFailed ? (
        <p className="text-sm text-bad">결제 기록을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>
      ) : monthly.rows.length === 0 ? (
        <p className="text-sm text-muted">아직 결제 기록이 없어요.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[0.8125rem]">
            <thead>
              <tr>
                <th className={th}>달</th>
                <th className={`${th} ${r}`}>결제 건수</th>
                <th className={`${th} ${r}`}>결제한 사람</th>
                <th className={`${th} ${r}`}>신규</th>
                <th className={`${th} ${r}`}>복귀</th>
                <th className={`${th} ${r}`}>연장</th>
                <th className={`${th} ${r}`}>연장률</th>
                <th className={`${th} ${r}`}>결제 실패</th>
                <th className={`${th} ${r}`}>결제 금액</th>
                <th className={`${th} ${r}`}>환불</th>
                <th className={`${th} ${r}`}>순수익</th>
              </tr>
            </thead>
            <tbody>
              {monthly.rows.map((row) => (
                <tr key={row.key} className={row.current ? "bg-soft/50" : ""}>
                  <td className={td}>
                    {monthYearLabel(row.key, nowKey)}
                    {row.current && <span className="ml-1 text-xs text-faint">(진행 중)</span>}
                  </td>
                  <td className={`${td} ${r}`}>{n(row.payments)}건</td>
                  <td className={`${td} ${r}`}>{n(row.payers)}명</td>
                  <td className={`${td} ${r}`}>{n(row.newcomers)}명</td>
                  <td className={`${td} ${r}`}>{n(row.returners)}명</td>
                  <td className={`${td} ${r}`}>{n(row.renewals)}명</td>
                  <td className={`${td} ${r}`}><RenewalCell row={row} /></td>
                  <td className={`${td} ${r}`}>{n(row.failures)}건</td>
                  <td className={`${td} ${r}`}>{won(row.amount)}</td>
                  <td className={`${td} ${r} ${row.refund > 0 ? "text-bad" : ""}`}>{row.refund > 0 ? `−${won(row.refund)}` : "0원"}</td>
                  <td className={`${td} ${r}`}>{won(row.net)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="font-medium">
              <tr>
                <td className={`${td} border-b-0`}>
                  누적 <span className="text-xs font-normal text-faint">({monthly.firstKey ? monthYearLabel(monthly.firstKey, nowKey) : ""}부터)</span>
                </td>
                <td className={`${td} ${r} border-b-0`}>{n(monthly.total.payments)}건</td>
                <td className={`${td} ${r} border-b-0 text-faint`}>-</td>
                <td className={`${td} ${r} border-b-0`}>{n(monthly.total.newcomers)}명</td>
                <td className={`${td} ${r} border-b-0`}>{n(monthly.total.returners)}명</td>
                <td className={`${td} ${r} border-b-0`}>{n(monthly.total.renewals)}명</td>
                <td className={`${td} ${r} border-b-0 text-faint`}>-</td>
                <td className={`${td} ${r} border-b-0`}>{n(monthly.total.failures)}건</td>
                <td className={`${td} ${r} border-b-0`}>{won(monthly.total.amount)}</td>
                <td className={`${td} ${r} border-b-0 ${monthly.total.refund > 0 ? "text-bad" : ""}`}>{monthly.total.refund > 0 ? `−${won(monthly.total.refund)}` : "0원"}</td>
                <td className={`${td} ${r} border-b-0`}>{won(monthly.total.net)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {range > 3 && monthly.firstKey && monthly.rows.length < range && (
        <p className="mt-2.5 text-xs text-faint">{monthYearLabel(monthly.firstKey, nowKey)}부터 결제 기록이 있어서 그 전 달은 표에 없어요.</p>
      )}
      <p className="mt-2.5 text-xs text-faint">
        복귀 = 끊겼다가 다시 결제한 사람, 연장 = 지난달에 이어서 결제한 사람이에요. 순수익은 PG 수수료를 빼기 전 금액이에요. 누적 줄의 사람 수는 달마다 더한 값이라 같은 사람이 여러 번 세질 수 있어요.
      </p>
    </section>

    <section className="card p-4" id="records">
      <Heading tag="④" title="결제 기록" know="결제가 제대로 되고 있는지, 실패한다면 왜 실패하는지, 문의가 온 결제 건이 어떤 것인지" />
      <Divider />
      {/* 기간 고르기: 주소만 바꾸는 검색 양식(데이터를 바꾸지 않음) */}
      <form action="/admin/billing#records" method="get" className="mb-2.5 flex flex-wrap items-center gap-2 text-xs">
        {one("months") && <input type="hidden" name="months" value={one("months")} />}
        <span className="text-muted">기간</span>
        <input type="date" name="from" defaultValue={recRange.from} max={recRange.to} className="rounded-[10px] border border-line bg-panel px-2.5 py-1.5" aria-label="시작일" />
        <span className="text-muted">~</span>
        <input type="date" name="to" defaultValue={recRange.to} className="rounded-[10px] border border-line bg-panel px-2.5 py-1.5" aria-label="끝일" />
        <button type="submit" className="rounded-[10px] border border-line bg-panel px-3 py-1.5 hover:bg-soft">보기</button>
        <span className="text-faint">{dayLabel(recRange.from)} ~ {dayLabel(recRange.to)}</span>
      </form>
      {records.failed ? (
        <p className="text-sm text-bad">결제 기록을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>
      ) : records.total === 0 ? (
        <p className="text-sm text-muted">이 기간에 결제 기록이 없어요.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[0.8125rem]">
              <thead>
                <tr>
                  <th className={th}>시각</th>
                  <th className={th}>주문 번호</th>
                  <th className={th}>결제자</th>
                  <th className={`${th} ${r}`}>금액</th>
                  <th className={th}>상태</th>
                  <th className={th}>결제 수단</th>
                  <th className={th}>사유</th>
                </tr>
              </thead>
              <tbody>
                {records.rows.map((row) => {
                  const view = recordView(row, inputs.now);
                  const amountClass = view.amountStyle === "negative" ? "text-bad" : view.amountStyle === "muted" ? "text-faint" : "";
                  return (
                    <tr key={row.order_id}>
                      <td className={td}>{shortTime(row.created_at)}</td>
                      <td className={`${td} text-muted`}>{orderTail(row.order_id)}</td>
                      <td className={td}>{maskName(row.profiles?.display_name)}</td>
                      <td className={`${td} ${r} ${amountClass}`}>{view.amountStyle === "negative" ? `−${won(row.amount)}` : won(row.amount)}</td>
                      <td className={td}>
                        <span className={`rounded-full px-2 py-px text-xs ${badgeTone[view.tone]}`}>{view.label}</span>
                      </td>
                      <td className={`${td} ${row.method ? "" : "text-faint"}`}>{row.method ?? "-"}</td>
                      <td className={`${td} ${view.reason ? "" : "text-faint"}`}>{view.reason || "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>{n(records.total)}건 중 {n(firstNo)}–{n(lastNo)}건</span>
            {pages > 1 && (
              <nav className="flex items-center gap-1" aria-label="결제 기록 페이지">
                {page > 1 ? <Link href={`${billingHref(params, { page: String(page - 1) })}#records`} scroll={false} className="rounded-lg px-2 py-0.5 hover:bg-soft" aria-label="이전 페이지">‹</Link> : <span className="px-2 py-0.5 text-faint">‹</span>}
                {Array.from({ length: pages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === pages || Math.abs(p - page) <= 2)
                  .map((p) => (
                    <Link key={p} href={`${billingHref(params, { page: String(p) })}#records`} scroll={false} aria-current={p === page ? "page" : undefined} className={`min-w-[1.625rem] rounded-lg px-1.5 py-0.5 text-center ${p === page ? "bg-soft font-medium text-ink" : "hover:bg-soft"}`}>
                      {p}
                    </Link>
                  ))}
                {page < pages ? <Link href={`${billingHref(params, { page: String(page + 1) })}#records`} scroll={false} className="rounded-lg px-2 py-0.5 hover:bg-soft" aria-label="다음 페이지">›</Link> : <span className="px-2 py-0.5 text-faint">›</span>}
              </nav>
            )}
          </div>
        </>
      )}
      <p className="mt-2.5 text-xs text-faint">실패 = 카드사 거절·결제 설정 오류 등으로 결제가 안 됨, 미완료 = 사용자가 취소했거나 결제창을 떠남(돈이 오가지 않음). 결제자 이름은 가려서 보여 주고, 이름이 없으면 &quot;이름 미등록&quot;이에요.</p>
    </section>
    </>
  );
}

export default function AdminBilling({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
      <AdminBillingContent searchParams={searchParams} />
    </Suspense>
  );
}
