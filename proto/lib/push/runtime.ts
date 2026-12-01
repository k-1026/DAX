// 브라우저 알림 실제 발송(web-push). 서버 전용.
// 알림 키(NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)가 없으면 null → 알림을 보내지 않는다.
import "server-only";
import webpush from "web-push";
import { nextAllowedSendTime } from "@/lib/mail/batch";
import type { PushDeps, PushMessage, PushOutcome, PushTarget } from "./batch";

export function pushPublicKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
}

export function createPushDeps(): PushDeps | null {
  const publicKey = pushPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const contact = process.env.MAIL_CONTACT || process.env.GMAIL_USER;
  // 브라우저 회사가 문제 있을 때 연락할 곳(메일 주소 또는 사이트 주소)
  const subject = contact && contact.includes("@") ? `mailto:${contact}` : siteUrl;
  const vapidDetails = { subject, publicKey, privateKey };

  async function send(target: PushTarget, message: PushMessage): Promise<PushOutcome> {
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message),
        { vapidDetails, TTL: 60 * 60 * 6 },
      );
      return "sent";
    } catch (cause) {
      const status = (cause as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone";
      throw cause;
    }
  }

  return {
    send,
    siteUrl,
    isQuiet: (now) => nextAllowedSendTime(now).getTime() > now.getTime(),
  };
}
