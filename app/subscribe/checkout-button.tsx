"use client";
// 결제 확인 체크 → 주문 저장 → 토스페이먼츠 결제창(시험 모드) 열기
import Script from "next/script";
import { useState } from "react";
import { recordPaymentFailure, startCheckout } from "./actions";

type TossPayment = {
  requestPayment: (options: {
    method: "CARD";
    amount: { currency: "KRW"; value: number };
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
  }) => Promise<void>;
};
declare global {
  interface Window {
    TossPayments?: (clientKey: string) => { payment: (options: { customerKey: string }) => TossPayment };
  }
}

export function CheckoutButton({ clientKey, price }: { clientKey: string | null; price: number }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sdkReady, setSdkReady] = useState(false);

  async function pay() {
    setError("");
    if (!clientKey || !window.TossPayments) {
      setError("결제창을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.");
      return;
    }
    setBusy(true);
    const order = await startCheckout(agreed);
    if (!order.ok) {
      setError(order.error);
      setBusy(false);
      return;
    }
    try {
      const origin = window.location.origin;
      await window.TossPayments(clientKey)
        .payment({ customerKey: order.customerKey })
        .requestPayment({
          method: "CARD",
          amount: { currency: "KRW", value: order.amount },
          orderId: order.orderId,
          orderName: order.orderName,
          successUrl: `${origin}/subscribe/success`,
          // 사용자가 취소하면 토스가 주문 번호를 붙여 주지 않으므로, 실패 사유를 남길 주문 번호를 미리 붙여 둔다.
          failUrl: `${origin}/subscribe/fail?oid=${encodeURIComponent(order.orderId)}`,
        });
    } catch (e) {
      // 사용자가 결제창을 닫은 경우 등: 토스가 준 코드·메시지를 주문에 남긴다(관리자 결제 기록의 사유).
      const message = e instanceof Error ? e.message : "";
      const code = typeof e === "object" && e !== null && "code" in e && typeof e.code === "string" ? e.code : "";
      if (code) void recordPaymentFailure(order.orderId, code, message);
      setError(message ? `결제가 진행되지 않았어요: ${message}` : "결제가 진행되지 않았어요.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {clientKey && (
        <Script src="https://js.tosspayments.com/v2/standard" onReady={() => setSdkReady(true)} />
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
        <span>
          월 {price.toLocaleString("ko-KR")}원, 1개월 이용 결제 내용과{" "}
          <a href="/terms" target="_blank" className="underline">이용약관</a>의 해지·환불 기준(제11조·제12조)을 확인했어요.
        </span>
      </label>
      <button
        type="button"
        onClick={pay}
        disabled={!clientKey || !sdkReady || !agreed || busy}
        className="rounded-full bg-brand px-4 py-3 text-sm font-medium text-brand-ink disabled:opacity-40"
      >
        {busy ? "결제창 여는 중…" : `${price.toLocaleString("ko-KR")}원 결제하기 (시험 결제)`}
      </button>
      {!clientKey && <p className="text-xs text-red-700">시험 결제 키가 아직 설정되지 않아 결제할 수 없어요.</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
