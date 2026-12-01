// 관리자 "구독·결제 현황": 구독 상태와 결제 기록을 보여 준다(읽기만, 결제·환불 버튼 없음).
// 결제 기록에는 가린 이름과 주문 번호 끝 4자리만 보여 주고, 이메일은 보여 주지 않는다.
// 1번 조각: 화면 뼈대와 상단 안내. ①~④ 영역은 다음 조각에서 채운다.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

export const metadata: Metadata = { title: "구독·결제 현황 | DːON 관리자", robots: { index: false, follow: false } };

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

  return (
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
  );
}

export default function AdminBilling() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
      <AdminBillingContent />
    </Suspense>
  );
}
