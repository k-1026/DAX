// 관리자 "구독·결제 현황": 구독 상태와 결제 기록을 보여 준다(읽기만, 결제·환불 버튼 없음).
// 결제 기록에는 가린 이름과 주문 번호 끝 4자리만 보여 주고, 이메일은 보여 주지 않는다.
// 지금 있는 영역: 상단 안내, ① 지금 상태, ② 몇 개월째. ③~④는 다음 조각에서 채운다.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { fetchBillingInputs, monthsParts, statusParts } from "@/lib/admin/billing";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "구독·결제 현황 | DːON 관리자", robots: { index: false, follow: false } };

type Tone = "ok" | "warn" | "";
const toneText: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", "": "text-muted" };
const n = (value: number) => value.toLocaleString("ko-KR");
const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

function Tile({ label, value, hint, tone = "" }: { label: string; value: string; hint?: string; tone?: Tone }) {
  return (
    <div className="rounded-xl bg-soft px-3 py-2.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5">
        <span className="text-xl font-medium">{value}</span>
        {hint && <span className={`ml-1.5 text-xs ${toneText[tone]}`}>{hint}</span>}
      </p>
    </div>
  );
}

function Heading({ tag, title, know }: { tag: string; title: string; know: string }) {
  return (
    <div className="mb-2.5">
      <h2 className="text-[0.9375rem] font-medium">
        <span className="mr-1.5 rounded-md bg-ink px-1.5 py-px align-[1px] text-[0.6875rem] text-white">{tag}</span>
        {title}
      </h2>
      <p className="text-xs text-muted">알 수 있는 것: {know}</p>
    </div>
  );
}

const GREEN = "#2e9e5b";
const PURPLE = "#7F77DD";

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

async function AdminBillingContent() {
  await connection();
  const asOf = asOfLabel(new Date());
  const supabase = await createClient();
  const inputs = await fetchBillingInputs(supabase);
  const s = statusParts(inputs.subs, inputs.members, inputs.now);
  const m = monthsParts(inputs.subs, inputs.now);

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
      {inputs.failed ? (
        <p className="text-sm text-bad">구독 정보를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2.5">
            <Tile label="구독 중" value={`${n(s.subscribers)}명`} hint={s.members > 0 ? `회원의 ${pct(s.subscribers, s.members)}%` : ""} />
            <Tile label="장기 고객 (3개월 이상)" value={`${n(s.longTerm)}명`} hint={s.subscribers > 0 ? `구독자의 ${pct(s.longTerm, s.subscribers)}%` : ""} tone="ok" />
            <Tile label="해지 예약 (기간 남음)" value={`${n(s.cancelReserved)}명`} hint="끝나면 일반 회원" />
            <Tile label="7일 안에 끝나는 구독" value={`${n(s.endingSoon)}명`} />
          </div>
          {s.subscribers === 0 ? (
            <p className="mt-3 text-sm text-muted">아직 구독 중인 사람이 없어요.</p>
          ) : (
            <>
              <div className="mt-3.5 flex h-3 w-full overflow-hidden rounded-full bg-soft" role="img" aria-label={`이용 중 ${s.active}명, 해지 예약 ${s.cancelReserved}명`}>
                {s.active > 0 && <div style={{ flexGrow: s.active, background: GREEN }} />}
                {s.cancelReserved > 0 && <div style={{ flexGrow: s.cancelReserved, background: PURPLE }} />}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <li><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: GREEN }} />이용 중 {n(s.active)}명</li>
                <li><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: PURPLE }} />해지 예약 {n(s.cancelReserved)}명</li>
              </ul>
            </>
          )}
          <p className="mt-2.5 text-xs text-faint">구독 중 = 이용 중 + 해지 예약(기간이 남은 사람). 전체 회원은 관리자 계정을 뺀 {n(s.members)}명 기준이에요.</p>
        </>
      )}
    </section>

    <section className="card p-4">
      <Heading tag="②" title="몇 개월째 이어서 구독 중인지" know="장기 고객(3개월 이상 이어서 구독)이 몇 명인지, 구독자가 몇 개월째 이어서 구독 중인지 (사람 수 기준, 한 사람은 한 번만 셈)" />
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
    </>
  );
}

export default function AdminBilling() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
      <AdminBillingContent />
    </Suspense>
  );
}
