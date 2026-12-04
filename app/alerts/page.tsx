// 알림함: 매주 월요일에 쌓이는 매물 소식(내 조건 새 매물, 담은 매물 변경·거래 완료)을 보여 준다.
// 한 주 묶음 모양은 alert-list.tsx (🔔 작은 알림 창과 같이 씀).
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { markAllRead } from "./actions";
import { NotificationCard, type NotificationsResult } from "./alert-list";

export const metadata: Metadata = { title: "알림함 | DːON" };

async function AlertsContent() {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) redirect("/login");

  const { data } = await supabase.rpc("my_notifications", { p_limit: 20 });
  const result = (data ?? { ok: false, unread: 0, items: [] }) as NotificationsResult;
  const items = result.items ?? [];

  if (items.length === 0) {
    return (
      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-6 text-sm">
        <p>아직 받은 알림이 없어요.</p>
        <p className="text-muted">
          매주 월요일에 지난 한 주의 소식을 모아 드려요. 마이페이지에서 선호 조건을 저장하거나 매물을 담아 두면 알림을 받을 수 있어요.
        </p>
        <Link href="/mypage" className="self-start underline">마이페이지에서 조건 저장하기</Link>
      </section>
    );
  }

  // 🔔 작은 알림 창과 같은 틀: 위 머리줄(소식 수 + 모두 읽음) → 주간 소식들을 줄로 나눠 세로로
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-7 py-4">
        <p className="text-sm text-muted">
          최근 {items.length}주 소식
          {result.unread > 0 && (
            <>
              {" · "}
              <span className="font-medium text-accent">안 읽은 소식 {result.unread}개</span>
            </>
          )}
        </p>
        {result.unread > 0 && (
          <form action={markAllRead}>
            <button
              type="submit"
              className="rounded-full border border-accent bg-panel px-3.5 py-1.5 text-sm font-medium text-accent hover:bg-accent hover:text-white"
            >
              ✓ 모두 읽음
            </button>
          </form>
        )}
      </div>
      <div className="flex flex-col divide-y divide-line px-7">
        {items.map((n) => (
          <NotificationCard key={n.id} n={n} />
        ))}
      </div>
    </section>
  );
}

export default function AlertsPage() {
  return (
    <main className="flex w-full flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-8 px-6 py-14">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="text-[28px] font-semibold tracking-tight">알림함</h1>
          <p className="text-sm text-muted">매주 월요일, 내 선호 조건에 맞는 새 매물과 담아 둔 매물의 변화를 모아 드려요.</p>
        </div>
        <Suspense fallback={<p className="text-center text-sm text-muted">불러오는 중…</p>}>
          <AlertsContent />
        </Suspense>
      </div>
    </main>
  );
}
