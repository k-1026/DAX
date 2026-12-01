// 브라우저 알림(구독 회원 새 매물 알림): 알림 문구 만들기와 매물 갱신 때 보내기.
// 실제 보내는 방법(web-push)과 야간 판단은 deps로 받는다(시험 tests/push-batch.test.mjs에서 바로 불러 쓰도록 값 import 없음).

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

export type PushMessage = { title: string; body: string; url: string; tag: string };

/** 보낸 결과: sent(보냄), gone(브라우저가 알림을 꺼서 주소가 사라짐) */
export type PushOutcome = "sent" | "gone";

export type PushCall = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export type PushDeps = {
  send: (target: PushTarget, message: PushMessage) => Promise<PushOutcome>;
  siteUrl: string;
  /** 지금이 알림을 보내지 않는 시간(밤)인지 */
  isQuiet: (now: Date) => boolean;
  now?: () => Date;
};

type ListingData = { gu?: string; dong?: string; floor?: string; rent?: number | string | null; deposit?: number | string | null };

export type PushRecipient = PushTarget & { user_id: string; new_total: number; top: ListingData | null };

const SERVICE_NAME = "DːON";

const num = (value: unknown) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString("ko-KR") : "-";
};

export function buildBatchPush(recipient: Pick<PushRecipient, "new_total" | "top">, siteUrl: string): PushMessage {
  const top = recipient.top ?? {};
  const place = [top.gu, top.dong, top.floor].filter(Boolean).join(" ");
  const more = recipient.new_total > 1 ? ` 외 ${recipient.new_total - 1}곳` : "";
  return {
    title: `${SERVICE_NAME} 조건에 맞는 새 매물 ${recipient.new_total.toLocaleString("ko-KR")}곳`,
    body: `${place || "새 매물"} · 보증금 ${num(top.deposit)}만원 / 월세 ${num(top.rent)}만원${more}`,
    url: `${siteUrl}/`,
    tag: "new-listings",
  };
}

export function buildTestPush(siteUrl: string): PushMessage {
  return {
    title: `${SERVICE_NAME} 시험 알림`,
    body: "브라우저 알림이 잘 켜졌어요. 구독 중이면 조건에 맞는 새 매물이 올라올 때 이렇게 알려 드려요.",
    url: `${siteUrl}/mypage`,
    tag: "test",
  };
}

// 매물 갱신 1회에서 구독 회원 브라우저로 새 매물 알림을 보낸다.
// 밤에는 보내지 않는다(메일과 달리 늦게 오면 의미가 없어 미루지 않고 건너뜀).
export async function sendBatchPush(call: PushCall, runId: string, deps: PushDeps) {
  const now = (deps.now ?? (() => new Date()))();
  if (deps.isQuiet(now)) return { skipped: true, reason: "야간", targets: 0, sent: 0, gone: 0, failed: 0 };

  const targets = (await call("push_collect_batch", { p_run: runId })) as PushRecipient[];
  const result = { skipped: false, targets: targets.length, sent: 0, gone: 0, failed: 0 };
  for (const target of targets) {
    try {
      const outcome = await deps.send(target, buildBatchPush(target, deps.siteUrl));
      await call("push_mark_result", { p_endpoint: target.endpoint, p_gone: outcome === "gone" });
      result[outcome] += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}
