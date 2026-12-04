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
  /** 여유 있음: 해지하지 않았고 끝나는 날까지 7일 넘게 남음 */
  relaxed: number;
  /** 7일 안 만료(재결제 안내 대상): 해지하지 않았고 7일 안에 끝남 */
  endingSoon: number;
  /** 해지 예약(해지 의사): 해지 버튼을 누름. 남은 기간과 상관없음 */
  cancelReserved: number;
  longTerm: number;
};

/** 지금 구독 중인 기록을 회원마다 하나씩(끝나는 날이 가장 늦은 것) 고른다. */
function liveByUser(rows: SubscriptionRow[], now: number) {
  const live = new Map<string, SubscriptionRow>();
  for (const row of rows) {
    if (!isLive(row, now)) continue;
    const kept = live.get(row.user_id);
    if (!kept || new Date(row.current_period_end) > new Date(kept.current_period_end)) live.set(row.user_id, row);
  }
  return live;
}

/**
 * ① 지금 상태. 구독자 한 사람을 겹치지 않게 한 무리에만 넣는다:
 * 해지 버튼을 눌렀으면 해지 예약 → 아니면 7일 안에 끝나면 7일 안 만료 → 둘 다 아니면 여유 있음.
 * 그래서 여유 있음 + 7일 안 만료 + 해지 예약 = 구독 중. 장기 고객(3개월 이상)은 따로 센다.
 */
export function statusParts(rows: SubscriptionRow[], members: number, now: number): StatusParts {
  const live = liveByUser(rows, now);
  let relaxed = 0;
  let endingSoon = 0;
  let cancelReserved = 0;
  let longTerm = 0;
  for (const row of live.values()) {
    if (row.status === "canceled") cancelReserved += 1;
    else if (new Date(row.current_period_end).getTime() - now <= 7 * DAY) endingSoon += 1;
    else relaxed += 1;
    if (monthsBetween(row.current_period_start, row.current_period_end) >= 3) longTerm += 1;
  }
  return { members, subscribers: live.size, relaxed, endingSoon, cancelReserved, longTerm };
}

export type MonthsParts = {
  total: number;
  first: number;
  second: number;
  threeToFive: number;
  sixPlus: number;
  /** 1개월째 중 생애 처음 구독한 사람 */
  newcomers: number;
  /** 1개월째 중 예전에 구독했다가 끊긴 뒤 다시 구독한 사람 */
  returners: number;
};

/** ② 몇 개월째 이어서 구독 중인지: 지금 구독 중인 사람을 1개월째 / 2개월째 / 3~5개월 / 6개월 이상으로 나눈다. */
export function monthsParts(rows: SubscriptionRow[], now: number): MonthsParts {
  const live = liveByUser(rows, now);
  const parts: MonthsParts = { total: live.size, first: 0, second: 0, threeToFive: 0, sixPlus: 0, newcomers: 0, returners: 0 };
  for (const row of live.values()) {
    const months = monthsBetween(row.current_period_start, row.current_period_end);
    if (months >= 6) parts.sixPlus += 1;
    else if (months >= 3) parts.threeToFive += 1;
    else if (months === 2) parts.second += 1;
    else {
      parts.first += 1;
      const start = new Date(row.current_period_start).getTime();
      const hadBefore = rows.some((other) => other !== row && other.user_id === row.user_id && new Date(other.current_period_start).getTime() < start);
      if (hadBefore) parts.returners += 1;
      else parts.newcomers += 1;
    }
  }
  return parts;
}

// ======================= ③ 월별 결제·수익 =======================

export type OrderRow = {
  /** 탈퇴한 회원의 결제 기록은 회원 연결이 비어 있다(null). */
  user_id: string | null;
  amount: number;
  status: string; // ready | paid | failed | canceled
  fail_code: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

/** 결제창에서 사용자가 직접 취소한 경우의 토스 코드. 카드사 거절이 아니라 "미완료"로 본다. */
export const USER_CANCEL_CODES = new Set(["PAY_PROCESS_CANCELED", "USER_CANCEL"]);

/** 한국 시간 기준 "2026-11" 같은 달 이름 */
export function monthKey(iso: string) {
  return new Date(new Date(iso).getTime() + 9 * HOUR).toISOString().slice(0, 7);
}

/** "2026-11" 기준으로 offset달 앞/뒤 달 이름 */
export function shiftMonth(key: string, offset: number) {
  const [year, month] = key.split("-").map(Number);
  const total = year * 12 + (month - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export type MonthRow = {
  key: string;
  current: boolean;
  payments: number;
  payers: number;
  newcomers: number;
  returners: number;
  renewals: number;
  /** 지난달 결제한 사람 수(연장률의 분모). 첫 달이면 null */
  prevPayers: number | null;
  /** 이탈 = 지난달 결제한 사람 중 이번 달 결제하지 않은 사람(지난달 결제한 사람 − 이번 달 연장). 진행 중인 달·첫 달이면 null */
  churned: number | null;
  failures: number;
  amount: number;
  refund: number;
  net: number;
};

export type MonthlyParts = {
  rows: MonthRow[]; // 최신 달이 위
  firstKey: string | null; // 결제 기록이 처음 있는 달
  total: { payments: number; payers: number; newcomers: number; returners: number; renewals: number; churned: number; failures: number; amount: number; refund: number; net: number; deletedPayments: number };
};

/** 결제가 성공(승인)한 적이 있는 주문인지. 환불(canceled)된 주문도 처음엔 결제된 것이다. */
const wasPaid = (order: OrderRow) => order.status === "paid" || (order.status === "canceled" && order.approved_at !== null);

/**
 * ③ 월별 결제·수익. 한 달 안에서 한 사람은 한 번만 신규·복귀·연장 중 하나로 센다.
 * 신규 = 그 전에 결제한 적 없음, 연장 = 지난달에도 결제함, 복귀 = 예전엔 결제했지만 지난달엔 안 함.
 */
export function monthlyParts(orders: OrderRow[], now: number, months: number): MonthlyParts {
  const nowKey = monthKey(new Date(now).toISOString());
  type Bucket = { payments: number; payers: Set<string>; failures: number; amount: number; refund: number };
  const buckets = new Map<string, Bucket>();
  const bucket = (key: string) => {
    let found = buckets.get(key);
    if (!found) {
      found = { payments: 0, payers: new Set(), failures: 0, amount: 0, refund: 0 };
      buckets.set(key, found);
    }
    return found;
  };
  const paidMonthsByUser = new Map<string, Set<string>>();
  let deletedPayments = 0;

  for (const order of orders) {
    if (wasPaid(order)) {
      const key = monthKey(order.approved_at ?? order.created_at);
      const b = bucket(key);
      b.payments += 1;
      b.amount += order.amount;
      // 탈퇴한 회원(회원 연결이 빈 기록)은 누구인지 알 수 없어 사람 수에서 빼고, 결제 건수로만 따로 센다.
      if (order.user_id === null) deletedPayments += 1;
      else {
        b.payers.add(order.user_id);
        if (!paidMonthsByUser.has(order.user_id)) paidMonthsByUser.set(order.user_id, new Set());
        paidMonthsByUser.get(order.user_id)!.add(key);
      }
      if (order.status === "canceled") bucket(monthKey(order.updated_at)).refund += order.amount;
    } else if (order.status === "failed" && !USER_CANCEL_CODES.has(order.fail_code ?? "")) {
      bucket(monthKey(order.created_at)).failures += 1;
    }
  }

  const keys = [...buckets.keys()].sort();
  const firstKey = keys[0] ?? null;
  const classify = (key: string) => {
    const b = buckets.get(key);
    let newcomers = 0;
    let returners = 0;
    let renewals = 0;
    for (const user of b?.payers ?? []) {
      const paid = paidMonthsByUser.get(user) ?? new Set<string>();
      if (paid.has(shiftMonth(key, -1))) renewals += 1;
      else if ([...paid].some((other) => other < key)) returners += 1;
      else newcomers += 1;
    }
    return { newcomers, returners, renewals };
  };
  const churnedIn = (key: string) => {
    const prev = buckets.get(shiftMonth(key, -1))?.payers ?? new Set<string>();
    const cur = buckets.get(key)?.payers ?? new Set<string>();
    let count = 0;
    for (const user of prev) if (!cur.has(user)) count += 1;
    return count;
  };

  const rows: MonthRow[] = [];
  if (firstKey) {
    for (let i = 0; i < months; i += 1) {
      const key = shiftMonth(nowKey, -i);
      if (key < firstKey) break;
      const b = buckets.get(key);
      const prevKey = shiftMonth(key, -1);
      rows.push({
        key,
        current: key === nowKey,
        payments: b?.payments ?? 0,
        payers: b?.payers.size ?? 0,
        ...classify(key),
        prevPayers: prevKey < firstKey ? null : (buckets.get(prevKey)?.payers.size ?? 0),
        churned: key === nowKey || prevKey < firstKey ? null : churnedIn(key),
        failures: b?.failures ?? 0,
        amount: b?.amount ?? 0,
        refund: b?.refund ?? 0,
        net: (b?.amount ?? 0) - (b?.refund ?? 0),
      });
    }
  }

  // 누적 줄: 건수·금액은 더하고, 사람 수는 한 사람을 한 번만 센다.
  // 결제한 사람 = 한 번이라도 결제한 사람, 신규 = 처음 결제한 사람(= 결제한 사람과 같음),
  // 복귀·연장 = 한 번이라도 복귀·연장한 적이 있는 사람.
  // 이탈은 달마다 더한 값(끝난 달만, 첫 달 제외).
  const total = { payments: 0, payers: 0, newcomers: 0, returners: 0, renewals: 0, churned: 0, failures: 0, amount: 0, refund: 0, net: 0, deletedPayments };
  if (firstKey) for (let key = shiftMonth(firstKey, 1); key < nowKey; key = shiftMonth(key, 1)) total.churned += churnedIn(key);
  const everReturned = new Set<string>();
  const everRenewed = new Set<string>();
  for (const key of keys) {
    const b = buckets.get(key)!;
    total.payments += b.payments;
    total.failures += b.failures;
    total.amount += b.amount;
    total.refund += b.refund;
    for (const user of b.payers) {
      const paid = paidMonthsByUser.get(user) ?? new Set<string>();
      if (paid.has(shiftMonth(key, -1))) everRenewed.add(user);
      else if ([...paid].some((other) => other < key)) everReturned.add(user);
    }
  }
  total.payers = paidMonthsByUser.size;
  total.newcomers = paidMonthsByUser.size;
  total.returners = everReturned.size;
  total.renewals = everRenewed.size;
  total.net = total.amount - total.refund;
  return { rows, firstKey, total };
}

/** 화면에 필요한 구독 기록과 회원 수를 읽는다(서버 전용). */
export async function fetchBillingInputs(supabase: Supabase) {
  const now = Date.now();
  const [subs, members, orders] = await Promise.all([
    // 끝난 구독도 읽는다: 1개월째인 사람이 처음 구독인지(신규), 끊겼다가 돌아온 것인지(복귀) 가르는 데 쓴다.
    supabase
      .from("subscriptions")
      .select("user_id, status, current_period_start, current_period_end, grace_until")
      .order("current_period_start", { ascending: false })
      .limit(5000),
    // 관리자 계정을 뺀 회원 수(사용자 현황 화면의 "전체 회원"과 같은 기준)
    supabase.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null).neq("role", "admin"),
    // ③ 월별 결제: 금액·상태·시각만 읽는다(주문 번호·결제 키는 읽지 않는다).
    supabase
      .from("payment_orders")
      .select("user_id, amount, status, fail_code, approved_at, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(20000),
  ]);
  const failed = Boolean(subs.error || members.error);
  return {
    now,
    subs: (subs.data ?? []) as SubscriptionRow[],
    members: members.count ?? 0,
    failed,
    orders: (orders.data ?? []) as OrderRow[],
    ordersFailed: Boolean(orders.error),
  };
}

// ======================= ④ 결제 기록 =======================

export const RECORDS_PER_PAGE = 20;
/** 결제창을 열고 이 시간이 지나도록 끝내지 않은 주문은 "결제 중단"으로 본다. */
export const READY_STALE_MS = 30 * 60_000;

export type RecordRow = {
  order_id: string;
  amount: number;
  status: string;
  fail_code: string | null;
  fail_message: string | null;
  method: string | null;
  created_at: string;
  user_id: string | null;
  profiles: { display_name: string | null; contact_email: string | null } | null;
};

/** 이름을 가린다: 김서연 → 김*연, 홍길 → 홍*, 없으면 빈 문자열. */
export function maskName(name: string | null | undefined) {
  const chars = [...(name ?? "").trim()];
  if (chars.length === 0) return "";
  if (chars.length === 1) return "*";
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

/** 이메일은 앞 2자리만: jce0305@… → jc***@. 앞자리가 1~2자면 첫 글자만. 없으면 빈 문자열. */
export function maskEmail(email: string | null | undefined) {
  const local = (email ?? "").trim().split("@")[0] ?? "";
  if (!local) return "";
  return `${local.slice(0, local.length > 2 ? 2 : 1)}***@`;
}

/** 결제자 표시: 탈퇴한 회원 → 가린 이름 → 없으면 가린 이메일 앞자리 → 없으면 회원 ID 끝 4자리. */
export function payerLabel(row: Pick<RecordRow, "user_id" | "profiles">) {
  if (!row.user_id) return "탈퇴한 회원";
  return maskName(row.profiles?.display_name) || maskEmail(row.profiles?.contact_email) || `회원 ···${row.user_id.slice(-4)}`;
}

/** 주문 번호는 끝 4자리만 보여 준다. */
export function orderTail(orderId: string) {
  return `···${orderId.slice(-4)}`;
}

export type RecordView = {
  label: "성공" | "실패" | "미완료" | "결제 중" | "환불";
  tone: "ok" | "bad" | "wait" | "refund";
  /** 금액을 마이너스로(환불) / 흐리게(돈이 오가지 않음) 보여 줄지 */
  amountStyle: "normal" | "negative" | "muted";
  /** 상태 칸과 같은 말을 되풀이하지 않는 "왜"만 적는다. 없으면 빈 문자열 */
  reason: string;
};

/** 결제창이 설정 문제로 열리지 못했을 때의 토스 코드 */
export const SETUP_ERROR_CODES = new Set(["PAY_PROCESS_ABORTED"]);

/**
 * 결제 한 건을 화면 표시용으로 바꾼다.
 * 실패 = 카드사 거절·승인 단계 실패·결제 설정 오류 / 미완료 = 사용자 취소·결제창 이탈(돈이 오가지 않음) / 환불 = 결제 후 돌려줌.
 */
export function recordView(row: Pick<RecordRow, "status" | "fail_code" | "fail_message" | "created_at">, now: number): RecordView {
  if (row.status === "paid") return { label: "성공", tone: "ok", amountStyle: "normal", reason: "" };
  if (row.status === "canceled") return { label: "환불", tone: "refund", amountStyle: "negative", reason: "" };
  if (row.status === "failed") {
    const code = row.fail_code ?? "";
    if (USER_CANCEL_CODES.has(code)) return { label: "미완료", tone: "wait", amountStyle: "muted", reason: "사용자 취소" };
    if (SETUP_ERROR_CODES.has(code)) return { label: "실패", tone: "bad", amountStyle: "muted", reason: "결제 설정 오류" };
    // 카드사 거절(REJECT_CARD_COMPANY 등)·승인 단계 실패: 토스 메시지 그대로
    return { label: "실패", tone: "bad", amountStyle: "muted", reason: (row.fail_message || code).slice(0, 80) };
  }
  // ready: 사유가 기록되지 않은 채 30분이 지나면 결제창을 그냥 떠난 것으로 본다
  if (now - new Date(row.created_at).getTime() >= READY_STALE_MS) return { label: "미완료", tone: "wait", amountStyle: "muted", reason: "결제창 이탈 (사유 기록 없음)" };
  return { label: "결제 중", tone: "wait", amountStyle: "muted", reason: "" };
}

/** "2026-11-01" 같은 한국 날짜를 그날 0시(한국 시간)의 시각으로. 형식이 틀리면 null */
export function kstDayStart(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00+09:00`);
  return Number.isNaN(ms) ? null : ms;
}

/** 오늘(한국 날짜) "2026-12-01" */
export function kstToday(now: number) {
  return new Date(now + 9 * HOUR).toISOString().slice(0, 10);
}

/** 기간(시작일~끝일, 끝일 포함)을 정리한다. 비었거나 틀리면 최근 30일, 순서가 뒤집혔으면 바꾼다. */
export function recordRange(fromRaw: string | undefined, toRaw: string | undefined, now: number) {
  const today = kstToday(now);
  const defaultFrom = kstToday(now - 29 * DAY);
  let from = fromRaw && kstDayStart(fromRaw) !== null ? fromRaw : defaultFrom;
  let to = toRaw && kstDayStart(toRaw) !== null ? toRaw : today;
  if (from > to) [from, to] = [to, from];
  return { from, to, fromMs: kstDayStart(from)!, toMsExclusive: kstDayStart(to)! + DAY };
}

/** ④ 결제 기록 한 페이지를 읽는다(서버 전용). 주문 번호는 끝 4자리 표시용, 이름·이메일·회원 ID는 가려서 표시용으로만 쓴다. 결제 키는 읽지 않는다. */
export async function fetchRecords(supabase: Supabase, range: { fromMs: number; toMsExclusive: number }, page: number) {
  const start = (page - 1) * RECORDS_PER_PAGE;
  const { data, count, error } = await supabase
    .from("payment_orders")
    .select("order_id, amount, status, fail_code, fail_message, method, created_at, user_id, profiles(display_name, contact_email)", { count: "exact" })
    .gte("created_at", new Date(range.fromMs).toISOString())
    .lt("created_at", new Date(range.toMsExclusive).toISOString())
    .order("created_at", { ascending: false })
    .range(start, start + RECORDS_PER_PAGE - 1);
  return { rows: (data ?? []) as unknown as RecordRow[], total: count ?? 0, failed: Boolean(error) };
}
