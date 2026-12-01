// 관리자 "구독·결제 현황" 화면의 숫자 계산. 화면(app/admin/billing)과 테스트가 같이 쓴다.
// 회원 번호(user_id)는 중복 없이 세는 데만 서버 안에서 쓰고, 화면으로 보내지 않는다.
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type SubscriptionRow = {
  user_id: string;
  status: string;
  current_period_start: string;
  current_period_end: string;
  grace_until: string | null;
};

/** 지금 구독 혜택을 받는 중인지. 등급 판단(current_tier)과 같은 규칙이다. */
export function isLive(row: SubscriptionRow, now: number) {
  if (row.status === "active" || row.status === "canceled") return new Date(row.current_period_end).getTime() > now;
  if (row.status === "past_due") return row.grace_until !== null && new Date(row.grace_until).getTime() > now;
  return false;
}

/**
 * 끊기지 않고 이어진 구독이 몇 개월째인지. 이어서 결제하면 같은 구독 기록의 끝나는 날만 1개월씩 늘어나므로
 * 시작한 달과 끝나는 달의 차이(한국 시간 기준)가 개월 수다. 최소 1.
 */
export function monthsBetween(startIso: string, endIso: string) {
  const kst = (iso: string) => new Date(new Date(iso).getTime() + 9 * HOUR);
  const start = kst(startIso);
  const end = kst(endIso);
  const diff = end.getUTCFullYear() * 12 + end.getUTCMonth() - (start.getUTCFullYear() * 12 + start.getUTCMonth());
  return Math.max(1, diff);
}

export type StatusParts = {
  members: number;
  subscribers: number;
  active: number;
  cancelReserved: number;
  endingSoon: number;
  longTerm: number;
};

/** ① 지금 상태: 오늘 기준 구독 중·해지 예약·7일 안에 끝남·장기 고객(3개월 이상) 수. 한 사람은 한 번만 센다. */
export function statusParts(rows: SubscriptionRow[], members: number, now: number): StatusParts {
  const live = new Map<string, SubscriptionRow>();
  for (const row of rows) {
    if (!isLive(row, now)) continue;
    const kept = live.get(row.user_id);
    if (!kept || new Date(row.current_period_end) > new Date(kept.current_period_end)) live.set(row.user_id, row);
  }
  let active = 0;
  let cancelReserved = 0;
  let endingSoon = 0;
  let longTerm = 0;
  for (const row of live.values()) {
    if (row.status === "canceled") cancelReserved += 1;
    else active += 1;
    if (new Date(row.current_period_end).getTime() - now <= 7 * DAY) endingSoon += 1;
    if (monthsBetween(row.current_period_start, row.current_period_end) >= 3) longTerm += 1;
  }
  return { members, subscribers: live.size, active, cancelReserved, endingSoon, longTerm };
}

/** 화면에 필요한 구독 기록과 회원 수를 읽는다(서버 전용). */
export async function fetchBillingInputs(supabase: Supabase) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const [subs, members] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("user_id, status, current_period_start, current_period_end, grace_until")
      .or(`and(status.in.(active,canceled),current_period_end.gt.${nowIso}),and(status.eq.past_due,grace_until.gt.${nowIso})`)
      .limit(5000),
    // 관리자 계정을 뺀 회원 수(사용자 현황 화면의 "전체 회원"과 같은 기준)
    supabase.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null).neq("role", "admin"),
  ]);
  const failed = Boolean(subs.error || members.error);
  return { now, subs: (subs.data ?? []) as SubscriptionRow[], members: members.count ?? 0, failed };
}
