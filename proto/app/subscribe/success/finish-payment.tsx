"use client";
// 승인 요청은 한 번만 보낸다. 새로고침해도 서버가 같은 주문을 두 번 처리하지 않는다.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { finishPayment, type FinishResult } from "../actions";

export function FinishPayment({ paymentKey, orderId, amount }: { paymentKey: string; orderId: string; amount: number }) {
  const valid = Boolean(paymentKey && orderId && Number.isInteger(amount));
  const [result, setResult] = useState<FinishResult | null>(
    valid ? null : { ok: false, error: "결제 정보가 올바르지 않아요." },
  );
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current || !valid) return;
    sent.current = true;
    finishPayment(paymentKey, orderId, amount)
      .then(setResult)
      .catch(() => setResult({ ok: false, error: "결제 확인 중 문제가 생겼어요. 마이페이지에서 구독 상태를 확인해 주세요." }));
  }, [paymentKey, orderId, amount, valid]);

  if (!result) {
    return <p className="text-sm text-muted">결제를 확인하고 있어요… 이 화면을 닫지 마세요.</p>;
  }
  if (!result.ok) {
    return (
      <>
        <h1 className="text-xl font-medium">결제가 완료되지 않았어요</h1>
        <p className="text-sm text-muted">{result.error}</p>
        <Link href="/subscribe" className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink">
          구독 화면으로
        </Link>
      </>
    );
  }
  const end = result.periodEnd
    ? new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" }).format(new Date(result.periodEnd))
    : null;
  return (
    <>
      <h1 className="text-xl font-medium">구독이 시작됐어요</h1>
      <p className="text-sm text-muted">{end ? `${end}까지 구독 혜택을 쓸 수 있어요.` : "구독 혜택을 쓸 수 있어요."} (시험 결제)</p>
      <Link href="/mypage" className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink">
        마이페이지로
      </Link>
    </>
  );
}
