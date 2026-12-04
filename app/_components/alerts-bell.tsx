// 첫 화면 맨 위 🔔 알림 아이콘: 로그인한 회원에게만 보이고, 안 읽은 알림 개수를 빨간 숫자로 보여 준다.
// 누르면 알림함 페이지로 가지 않고 종 아래에 작은 알림 창(최근 3주 소식)이 열린다. 전체는 창 맨 아래 "알림함 전체 보기"로.
import Link from "next/link";
import { markAllRead } from "@/app/alerts/actions";
import { NotificationCard, type NotificationsResult } from "@/app/alerts/alert-list";
import { createClient } from "@/lib/supabase/server";
import { AlertsPopover } from "./alerts-popover";

export async function AlertsBell() {
  const supabase = await createClient();
  const [{ data: count }, { data: list }] = await Promise.all([
    supabase.rpc("my_unread_notifications"),
    supabase.rpc("my_notifications", { p_limit: 3 }),
  ]);
  // 알림 DB가 아직 적용되지 않았으면 data가 비어 있다. 그때는 숫자 없이 아이콘만 보여 준다.
  const unread = typeof count === "number" ? count : 0;
  const label = unread > 0 ? `알림, 안 읽은 알림 ${unread}개` : "알림";
  const items = (list as NotificationsResult | null)?.items ?? [];

  return (
    <AlertsPopover label={label} unread={unread}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <span className="text-sm font-medium">🔔 알림</span>
        {unread > 0 && (
          <form action={markAllRead}>
            <button type="submit" className="rounded-full border border-accent bg-panel px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent hover:text-white">
              ✓ 모두 읽음
            </button>
          </form>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-3">
        {items.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-muted">
            아직 받은 알림이 없어요.
            <br />
            매주 월요일에 지난 한 주의 소식을 모아 드려요.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-line">
            {items.map((n) => (
              <NotificationCard key={n.id} n={n} compact />
            ))}
          </div>
        )}
      </div>
      <Link href="/alerts" className="border-t border-line px-4 py-2.5 text-center text-sm hover:bg-soft">
        알림함 전체 보기
      </Link>
    </AlertsPopover>
  );
}
