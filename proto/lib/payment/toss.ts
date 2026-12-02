// 토스페이먼츠(시험 모드) 서버 전용 도구. 비밀 키는 이 파일에서만 읽는다.
import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

export const ORDER_NAME = "DːON 구독 1개월";
const DEFAULT_PRICE = 9900;

/** 브라우저에 보여도 되는 키(결제창 열기용). 없으면 결제 버튼을 막는다. */
export function tossClientKey() {
  return process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY || null;
}

function tossSecretKey() {
  return process.env.TOSS_SECRET_KEY || null;
}

/** 시험 키(test_)만 허용한다. 실제 결제 키가 들어가면 결제를 막는다. */
export function paymentReady() {
  const client = tossClientKey();
  const secret = tossSecretKey();
  return Boolean(client?.startsWith("test_") && secret?.startsWith("test_"));
}

/** 월 구독 요금. DB 함수 payment_monthly_price(설정값 subscription.monthly_price)를 쓰고, 없으면 기본값. */
export async function monthlyPrice() {
  const db = createServiceClient();
  if (!db) return DEFAULT_PRICE;
  const { data } = await db.rpc("payment_monthly_price");
  const value = Number(data);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_PRICE;
}

export type ConfirmResult =
  | {
      ok: true;
      method: string | null;
      approvedAt: string | null;
      /** 카드사 코드(예: "41"), 결제대행사가 가린 카드번호, 간편결제 이름. 없으면 null */
      cardIssuerCode: string | null;
      cardNumberMasked: string | null;
      easyPayProvider: string | null;
    }
  | { ok: false; code: string; message: string };

/** 결제 승인 요청. 승인해야 실제로 돈이 빠져나간다(시험 모드는 가짜). */
export async function confirmPayment(paymentKey: string, orderId: string, amount: number): Promise<ConfirmResult> {
  const secret = tossSecretKey();
  if (!secret) return { ok: false, code: "NO_KEY", message: "결제 키가 설정되지 않았어요." };

  try {
    const res = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${secret}:`).toString("base64")}`,
        "Content-Type": "application/json",
        "Idempotency-Key": orderId,
      },
      body: JSON.stringify({ paymentKey, orderId, amount }),
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.status !== "DONE") {
      return { ok: false, code: String(body.code ?? res.status), message: String(body.message ?? "결제 승인에 실패했어요.") };
    }
    return {
      ok: true,
      method: body.method ?? null,
      approvedAt: body.approvedAt ?? null,
      cardIssuerCode: body.card?.issuerCode ?? null,
      cardNumberMasked: body.card?.number ?? null,
      easyPayProvider: body.easyPay?.provider ?? null,
    };
  } catch {
    return { ok: false, code: "NETWORK", message: "결제사와 연결하지 못했어요. 잠시 후 다시 시도해 주세요." };
  }
}
