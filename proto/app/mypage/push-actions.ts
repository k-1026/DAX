"use server";
// 마이페이지 브라우저 알림: 켜기·끄기, 시험 알림 보내기
import { redirect } from "next/navigation";
import { buildTestPush, type PushTarget } from "@/lib/push/batch";
import { createPushDeps } from "@/lib/push/runtime";
import { createClient } from "@/lib/supabase/server";

export type PushActionResult = { ok: boolean; message: string };

const ERRORS: Record<string, string> = {
  invalid: "브라우저 정보가 올바르지 않아요. 다시 시도해 주세요.",
  too_many: "알림을 켠 브라우저가 너무 많아요(10개까지). 안 쓰는 브라우저에서 먼저 꺼 주세요.",
};

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  return supabase;
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

export async function savePushSubscription(input: unknown): Promise<PushActionResult> {
  const sub = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!isText(endpoint, 1000) || !endpoint.startsWith("https://") || !isText(p256dh, 200) || !isText(auth, 100)) {
    return { ok: false, message: ERRORS.invalid };
  }
  const supabase = await requireUser();
  const { data, error } = await supabase.rpc("push_subscribe", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
  const result = data as { ok: boolean; error?: string } | null;
  if (error || !result?.ok) {
    return { ok: false, message: ERRORS[result?.error ?? ""] ?? "알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요." };
  }
  return { ok: true, message: "이 브라우저에서 알림을 켰어요." };
}

export async function removePushSubscription(endpoint: string | null): Promise<PushActionResult> {
  const supabase = await requireUser();
  const { error } = await supabase.rpc("push_unsubscribe", { p_endpoint: endpoint });
  if (error) return { ok: false, message: "알림을 끄지 못했어요. 잠시 후 다시 시도해 주세요." };
  return { ok: true, message: "이 브라우저에서 알림을 껐어요." };
}

// 내 브라우저(알림을 켠 곳 모두)로 시험 알림 1개를 보낸다.
export async function sendTestPush(): Promise<PushActionResult> {
  const deps = createPushDeps();
  if (!deps) return { ok: false, message: "알림 설정이 아직 안 되어 있어요(관리자 확인 필요)." };

  const supabase = await requireUser();
  const { data, error } = await supabase.rpc("my_push_targets");
  const targets = (data ?? []) as PushTarget[];
  if (error) return { ok: false, message: "시험 알림을 보내지 못했어요. 잠시 후 다시 시도해 주세요." };
  if (targets.length === 0) return { ok: false, message: "알림을 켠 브라우저가 없어요. 먼저 알림을 켜 주세요." };

  const message = buildTestPush(deps.siteUrl);
  let sent = 0;
  for (const target of targets) {
    try {
      const outcome = await deps.send(target, message);
      if (outcome === "sent") sent += 1;
      else await supabase.rpc("push_unsubscribe", { p_endpoint: target.endpoint });
    } catch {
      // 다른 브라우저에는 계속 보낸다
    }
  }
  return sent > 0
    ? { ok: true, message: `시험 알림을 보냈어요(${sent}곳). 화면 구석에 알림이 떴는지 확인해 주세요.` }
    : { ok: false, message: "시험 알림을 보내지 못했어요. 알림을 껐다가 다시 켜 주세요." };
}
