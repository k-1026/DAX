"use client";
// 실패 화면이 열리면 토스가 넘겨준 실패 코드·메시지를 주문에 한 번 남긴다(화면에는 아무것도 그리지 않음).
import { useEffect, useRef } from "react";
import { recordPaymentFailure } from "../actions";

export function RecordFailure({ orderId, code, message }: { orderId: string; code: string; message: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || !orderId || !code) return;
    sent.current = true;
    void recordPaymentFailure(orderId, code, message);
  }, [orderId, code, message]);
  return null;
}
