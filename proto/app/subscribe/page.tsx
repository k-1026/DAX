// 구독 안내와 결제(시험 모드). 약관 제11조 3항: 결제 전에 금액·이용 기간·자동 결제 여부·해지·환불 방법을 보여 준다.
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SiteLogo } from "@/app/_components/site-logo";
import { getAccess } from "@/lib/auth/access";
import { monthlyPrice, paymentReady, tossClientKey } from "@/lib/payment/toss";
import { createClient } from "@/lib/supabase/server";
import { cancelSubscription } from "./actions";
import { CheckoutButton } from "./checkout-button";

export const metadata: Metadata = { title: "구독 | DːON" };

function formatDay(value: string) {
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" }).format(new Date(value));
}

// AI 하루 횟수는 DB 설정값(subscriber.ai_daily_limit)을 읽는다. 읽지 못하면 20회(약관 제4조 표와 같음).
const DEFAULT_AI_DAILY_LIMIT = 20;
const benefitsFor = (aiDailyLimit: number) => [
  "원하는 조건의 새 매물 알림",
  "상위 신규 매물 24시간 먼저 보기",
  "담기 제한 없음, 나란히 비교 5곳",
  `AI 기능 하루 ${aiDailyLimit}회`,
];

async function SubscribeContent() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  const [access, price, { data: sub }, { data: benefits }] = await Promise.all([
    getAccess(),
    monthlyPrice(),
    supabase
      .from("subscriptions")
      .select("status, current_period_end, canceled_at")
      .eq("user_id", claims.sub)
      .in("status", ["active", "past_due", "canceled"])
      .gt("current_period_end", new Date().toISOString())
      .order("current_period_end", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("subscription_benefits"),
  ]);
  const aiDailyLimit = Number((benefits as { ai_daily_limit?: unknown } | null)?.ai_daily_limit);
  const benefitList = benefitsFor(Number.isInteger(aiDailyLimit) && aiDailyLimit >= 0 ? aiDailyLimit : DEFAULT_AI_DAILY_LIMIT);

  return (
    <>
      <section className="card flex flex-col gap-3 p-5">
        <h2 className="text-lg font-medium">DːON 구독</h2>
        <p className="text-2xl font-semibold">
          월 {price.toLocaleString("ko-KR")}원 <span className="text-sm font-normal text-muted">(부가세 포함)</span>
        </p>
        <ul className="flex flex-col gap-1 text-sm">
          {benefitList.map((b) => (
            <li key={b}>· {b}</li>
          ))}
        </ul>
        <p className="text-xs text-muted">구독 여부는 추천 점수와 순위에 영향을 주지 않아요.</p>
      </section>

      {sub ? (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="text-lg font-medium">내 구독</h2>
          <p className="text-sm">
            {sub.status === "canceled"
              ? `해지 신청됨 · ${formatDay(sub.current_period_end)}까지 이용할 수 있어요.`
              : `이용 중 · ${formatDay(sub.current_period_end)}까지`}
          </p>
          {sub.status !== "canceled" && (
            <form action={cancelSubscription}>
              <button type="submit" className="text-sm text-red-700 underline dark:text-red-400">
                구독 해지하기
              </button>
              <p className="mt-1 text-xs text-muted">해지해도 이미 결제한 기간이 끝날 때까지 계속 쓸 수 있어요.</p>
            </form>
          )}
          <p className="text-xs text-muted">아래에서 결제하면 끝나는 날부터 1개월이 늘어나요.</p>
        </section>
      ) : null}

      {access.tier === "admin" ? (
        <p className="text-sm text-muted">관리자 계정은 구독 없이 모든 기능을 쓸 수 있어요.</p>
      ) : (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="text-lg font-medium">결제</h2>
          <dl className="grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
            <dt className="text-muted">금액</dt>
            <dd>{price.toLocaleString("ko-KR")}원</dd>
            <dt className="text-muted">이용 기간</dt>
            <dd>결제일부터 1개월</dd>
            <dt className="text-muted">다음 결제</dt>
            <dd>자동 결제 없음 · 기간이 끝나면 일반 회원으로 돌아가요</dd>
            <dt className="text-muted">해지·환불</dt>
            <dd>이 화면에서 언제든 해지 · 결제 후 7일 안 청약 철회 가능</dd>
          </dl>
          <p className="rounded-lg bg-soft px-3 py-2 text-xs">
            지금은 <b>시험 결제</b>예요. 실제 돈이 나가지 않아요.
          </p>
          <CheckoutButton clientKey={paymentReady() ? tossClientKey() : null} price={price} />
        </section>
      )}
    </>
  );
}

export default function SubscribePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-10">
      <div className="flex items-center justify-between">
        <SiteLogo />
        <Link href="/mypage" className="rounded-full border border-line bg-panel px-3.5 py-2 text-sm hover:bg-soft">
          마이페이지
        </Link>
      </div>
      <h1 className="text-xl font-medium">구독</h1>
      <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
        <SubscribeContent />
      </Suspense>
    </main>
  );
}
