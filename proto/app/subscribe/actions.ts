"use server";
// 구독 결제 시작, 결제 승인 처리, 구독 해지
// DB는 표를 직접 쓰지 않고 함수(payment_*, subscription_cancel)로만 쓴다.
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { confirmPayment, ORDER_NAME, paymentReady } from "@/lib/payment/toss";

async function currentUserId() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ?? null;
}

export type CheckoutResult =
  | { ok: true; orderId: string; amount: number; orderName: string; customerKey: string }
  | { ok: false; error: string };

/** 결제 버튼을 누르면 주문 1건을 먼저 저장한다. 금액은 DB 함수가 정한다(화면 값은 믿지 않음). */
export async function startCheckout(agreed: boolean): Promise<CheckoutResult> {
  if (!agreed) return { ok: false, error: "결제 내용 확인에 체크해 주세요." };
  if (!paymentReady()) return { ok: false, error: "시험 결제 키가 아직 설정되지 않았어요." };

  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "로그인이 필요해요." };

  const db = createServiceClient();
  if (!db) return { ok: false, error: "서버 설정이 끝나지 않았어요." };

  const orderId = `don-${randomUUID()}`;
  const { data, error } = await db.rpc("payment_create_order", {
    p_user_id: userId,
    p_order_id: orderId,
    p_order_name: ORDER_NAME,
  });
  const amount = Number(data?.amount);
  if (error || !data?.ok || !Number.isInteger(amount)) {
    return { ok: false, error: "주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요." };
  }

  return { ok: true, orderId, amount, orderName: ORDER_NAME, customerKey: userId };
}

export type FinishResult = { ok: true; periodEnd: string } | { ok: false; error: string };

type OrderRow = { user_id: string; amount: number; status: string } | null;

/** 결제창에서 돌아오면 주문을 확인하고 승인한 뒤 구독 1개월을 부여한다. 같은 주문은 한 번만 처리된다. */
export async function finishPayment(paymentKey: string, orderId: string, amount: number): Promise<FinishResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "로그인이 풀렸어요. 다시 로그인한 뒤 마이페이지에서 구독 상태를 확인해 주세요." };

  const db = createServiceClient();
  if (!db) return { ok: false, error: "서버 설정이 끝나지 않았어요." };

  const { data: orderData } = await db.rpc("payment_get_order", { p_order_id: orderId });
  const order = orderData as OrderRow;
  if (!order || order.user_id !== userId) return { ok: false, error: "주문 정보를 찾지 못했어요." };

  if (order.status === "ready") {
    // 주소창의 금액을 바꿔 적게 결제하는 것을 막는다.
    if (order.amount !== amount) {
      await db.rpc("payment_mark_failed", { p_order_id: orderId, p_payment_key: paymentKey, p_code: "AMOUNT_MISMATCH", p_message: "금액 불일치" });
      return { ok: false, error: "결제 금액이 주문과 달라 결제를 진행하지 않았어요." };
    }
    const result = await confirmPayment(paymentKey, orderId, amount);
    if (!result.ok) {
      await db.rpc("payment_mark_failed", { p_order_id: orderId, p_payment_key: paymentKey, p_code: result.code, p_message: result.message });
      return { ok: false, error: result.message };
    }
    const { data: done, error } = await db.rpc("payment_complete", {
      p_order_id: orderId,
      p_payment_key: paymentKey,
      p_method: result.method,
      p_approved_at: result.approvedAt,
    });
    if (!error && done?.ok) {
      // 관리자 결제 기록 화면용 카드 정보. 실패해도 결제·구독에는 영향 없음.
      await db.rpc("payment_save_details", {
        p_order_id: orderId,
        p_card_issuer_code: result.cardIssuerCode,
        p_card_number_masked: result.cardNumberMasked,
        p_easy_pay_provider: result.easyPayProvider,
      });
    }
    revalidatePath("/mypage");
    revalidatePath("/subscribe");
    if (error || !done?.ok) {
      return { ok: false, error: "결제는 승인됐지만 구독 반영에 실패했어요. 문제 신고로 알려 주시면 확인해 드릴게요." };
    }
    return { ok: true, periodEnd: done.period_end ?? "" };
  }

  if (order.status === "paid") {
    // 새로고침 등으로 다시 열린 경우: 다시 승인하지 않고 현재 기간만 알려 준다.
    const { data: done } = await db.rpc("payment_complete", {
      p_order_id: orderId,
      p_payment_key: paymentKey,
      p_method: null,
      p_approved_at: null,
    });
    return { ok: true, periodEnd: done?.period_end ?? "" };
  }

  return { ok: false, error: "이미 처리가 끝난 주문이에요." };
}

/** 해지: 다음 결제를 하지 않고, 이미 낸 기간이 끝날 때까지는 계속 쓸 수 있다(약관 제12조 2항). */
export async function cancelSubscription(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  await supabase.rpc("subscription_cancel");
  revalidatePath("/mypage");
  revalidatePath("/subscribe");
}

/**
 * 결제창에서 실패·취소했을 때 토스가 알려 준 코드와 메시지를 그 주문에 남긴다(관리자 결제 기록의 사유).
 * 로그인한 본인의 "결제 대기" 주문만 바꾼다(DB 함수 payment_mark_failed가 ready 주문만 바꿈). 돈과는 관계없다.
 */
export async function recordPaymentFailure(orderId: string, code: string, message: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(orderId) || !/^[A-Z0-9_]{1,100}$/.test(code)) return;
  const userId = await currentUserId();
  if (!userId) return;
  const db = createServiceClient();
  if (!db) return;
  const { data } = await db.rpc("payment_get_order", { p_order_id: orderId });
  const order = data as OrderRow;
  if (!order || order.user_id !== userId || order.status !== "ready") return;
  await db.rpc("payment_mark_failed", { p_order_id: orderId, p_payment_key: null, p_code: code, p_message: message.slice(0, 500) });
}
