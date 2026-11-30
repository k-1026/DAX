"use server";
// 구독 결제 시작, 결제 승인 처리, 구독 해지
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { addOneMonth, confirmPayment, monthlyPrice, ORDER_NAME, paymentReady } from "@/lib/payment/toss";

async function currentUserId() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ?? null;
}

export type CheckoutResult =
  | { ok: true; orderId: string; amount: number; orderName: string; customerKey: string }
  | { ok: false; error: string };

/** 결제 버튼을 누르면 주문 1건을 먼저 저장한다. 금액은 서버가 정한다(화면 값은 믿지 않음). */
export async function startCheckout(agreed: boolean): Promise<CheckoutResult> {
  if (!agreed) return { ok: false, error: "결제 내용 확인에 체크해 주세요." };
  if (!paymentReady()) return { ok: false, error: "시험 결제 키가 아직 설정되지 않았어요." };

  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "로그인이 필요해요." };

  const db = createServiceClient();
  if (!db) return { ok: false, error: "서버 설정이 끝나지 않았어요." };

  const amount = await monthlyPrice();
  const orderId = `don-${randomUUID()}`;
  const { error } = await db
    .from("payment_orders")
    .insert({ order_id: orderId, user_id: userId, amount, order_name: ORDER_NAME, is_test: true });
  if (error) return { ok: false, error: "주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요." };

  return { ok: true, orderId, amount, orderName: ORDER_NAME, customerKey: userId };
}

export type FinishResult = { ok: true; periodEnd: string } | { ok: false; error: string };

/** 결제창에서 돌아오면 주문을 확인하고 승인한 뒤 구독 1개월을 부여한다. 같은 주문은 한 번만 처리된다. */
export async function finishPayment(paymentKey: string, orderId: string, amount: number): Promise<FinishResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "로그인이 풀렸어요. 다시 로그인한 뒤 마이페이지에서 구독 상태를 확인해 주세요." };

  const db = createServiceClient();
  if (!db) return { ok: false, error: "서버 설정이 끝나지 않았어요." };

  const { data: order } = await db
    .from("payment_orders")
    .select("order_id, user_id, amount, status")
    .eq("order_id", orderId)
    .maybeSingle();
  if (!order || order.user_id !== userId) return { ok: false, error: "주문 정보를 찾지 못했어요." };
  if (order.status === "paid") return { ok: true, periodEnd: await periodEndOf(userId) };
  if (order.status !== "ready") return { ok: false, error: "이미 처리가 끝난 주문이에요." };
  // 주소창의 금액을 바꿔 적게 결제하는 것을 막는다.
  if (order.amount !== amount) {
    await db.from("payment_orders").update({ status: "failed", fail_code: "AMOUNT_MISMATCH", fail_message: "금액 불일치" }).eq("order_id", orderId);
    return { ok: false, error: "결제 금액이 주문과 달라 결제를 진행하지 않았어요." };
  }

  const result = await confirmPayment(paymentKey, orderId, amount);
  if (!result.ok) {
    await db
      .from("payment_orders")
      .update({ status: "failed", payment_key: paymentKey, fail_code: result.code, fail_message: result.message })
      .eq("order_id", orderId)
      .eq("status", "ready");
    return { ok: false, error: result.message };
  }

  // ready → paid 로 바꾼 요청만 구독을 부여한다(새로고침 중복 방지).
  const { data: updated } = await db
    .from("payment_orders")
    .update({ status: "paid", payment_key: paymentKey, method: result.method, approved_at: result.approvedAt ?? new Date().toISOString() })
    .eq("order_id", orderId)
    .eq("status", "ready")
    .select("order_id");
  if (updated?.length) await grantOneMonth(userId);

  revalidatePath("/mypage");
  revalidatePath("/subscribe");
  return { ok: true, periodEnd: await periodEndOf(userId) };
}

async function liveSubscription(userId: string) {
  const db = createServiceClient()!;
  const { data } = await db
    .from("subscriptions")
    .select("id, status, current_period_start, current_period_end")
    .eq("user_id", userId)
    .in("status", ["active", "past_due", "canceled"])
    .gt("current_period_end", new Date().toISOString())
    .order("current_period_end", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

async function periodEndOf(userId: string) {
  return (await liveSubscription(userId))?.current_period_end ?? "";
}

/** 이용 중이면 끝나는 날부터 1개월 연장, 아니면 오늘부터 1개월. */
async function grantOneMonth(userId: string) {
  const db = createServiceClient()!;
  const live = await liveSubscription(userId);
  if (live) {
    await db
      .from("subscriptions")
      .update({
        status: "active",
        canceled_at: null,
        grace_until: null,
        current_period_end: addOneMonth(new Date(live.current_period_end)).toISOString(),
      })
      .eq("id", live.id);
    return;
  }
  const now = new Date();
  await db.from("subscriptions").insert({
    user_id: userId,
    status: "active",
    current_period_start: now.toISOString(),
    current_period_end: addOneMonth(now).toISOString(),
  });
}

/** 해지: 다음 결제를 하지 않고, 이미 낸 기간이 끝날 때까지는 계속 쓸 수 있다(약관 제12조 2항). */
export async function cancelSubscription(): Promise<void> {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = createServiceClient();
  if (!db) return;
  await db
    .from("subscriptions")
    .update({ status: "canceled", canceled_at: new Date().toISOString() })
    .eq("user_id", userId)
    .in("status", ["active", "past_due"]);
  revalidatePath("/mypage");
  revalidatePath("/subscribe");
}
