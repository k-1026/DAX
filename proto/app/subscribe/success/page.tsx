// 결제창에서 돌아오는 곳. 화면이 열리면 서버에 승인을 요청한다.
import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteLogo } from "@/app/_components/site-logo";
import { FinishPayment } from "./finish-payment";

export const metadata: Metadata = { title: "결제 확인 | DːON" };

type Params = Promise<{ paymentKey?: string; orderId?: string; amount?: string }>;

async function Content({ searchParams }: { searchParams: Params }) {
  const { paymentKey = "", orderId = "", amount = "" } = await searchParams;
  return <FinishPayment paymentKey={paymentKey} orderId={orderId} amount={Number(amount)} />;
}

export default function SuccessPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
      <SiteLogo />
      <div className="card flex w-full max-w-md flex-col items-center gap-4 p-6 text-center">
        <Suspense fallback={<p className="text-sm text-muted">결제를 확인하고 있어요…</p>}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
