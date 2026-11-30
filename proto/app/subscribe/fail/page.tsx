// 결제창에서 실패하거나 취소했을 때 돌아오는 곳. 돈은 빠져나가지 않았다.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SiteLogo } from "@/app/_components/site-logo";

export const metadata: Metadata = { title: "결제 실패 | DːON" };

type Params = Promise<{ code?: string; message?: string }>;

async function Content({ searchParams }: { searchParams: Params }) {
  const { code, message } = await searchParams;
  const canceled = code === "PAY_PROCESS_CANCELED" || code === "USER_CANCEL";
  return (
    <>
        <h1 className="text-xl font-medium">{canceled ? "결제를 취소했어요" : "결제가 되지 않았어요"}</h1>
        <p className="text-sm text-muted">
          {canceled ? "결제 금액은 청구되지 않았어요." : (message?.slice(0, 200) ?? "잠시 후 다시 시도해 주세요.")}
        </p>
        <Link href="/subscribe" className="rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink">
          다시 시도하기
        </Link>
    </>
  );
}

export default function FailPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
      <SiteLogo />
      <div className="card flex w-full max-w-md flex-col items-center gap-4 p-6 text-center">
        <Suspense fallback={null}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}
