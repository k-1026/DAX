// 첫 화면 맨 위 🔔 알림 아이콘: 로그인한 회원에게만 보이고, 안 읽은 알림 개수를 빨간 숫자로 보여 준다.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

export async function AlertsBell() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_unread_notifications");
  // 알림 DB가 아직 적용되지 않았으면 data가 비어 있다. 그때는 숫자 없이 아이콘만 보여 준다.
  const unread = typeof data === "number" ? data : 0;
  const label = unread > 0 ? `알림함, 안 읽은 알림 ${unread}개` : "알림함";

  return (
    <Link href="/alerts" aria-label={label} title={label} className="relative inline-flex size-9 items-center justify-center rounded-full hover:bg-soft">
      <span aria-hidden className="text-lg leading-none">🔔</span>
      {unread > 0 && (
        <span aria-hidden className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[11px] font-semibold leading-[18px] text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
