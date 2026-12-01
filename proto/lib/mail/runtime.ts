// 서버 전용 메일 설정: Gmail 발송과 수신 거부 링크
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import type { DeliveryResult, MailDeps, MailMessage } from "./batch";

// MAIL_MODE=live 를 직접 설정하기 전까지는 실제 회원에게 보내지 않고 시험 주소로만 보낸다.
// 시험 주소를 따로 정하지 않으면 보내는 Gmail 계정 자신에게 보낸다.
function testRecipient(gmailUser: string) {
  return process.env.MAIL_TEST_TO || gmailUser;
}

let transporter: Transporter | null = null;

function gmail(user: string, pass: string) {
  transporter ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });
  return transporter;
}

function signature(userId: string) {
  const secret = process.env.UNSUBSCRIBE_SECRET;
  if (!secret) throw new Error("UNSUBSCRIBE_SECRET이 설정되지 않았습니다.");
  return createHmac("sha256", secret).update(userId).digest("base64url");
}

export function createUnsubscribeToken(userId: string) {
  return `${userId}.${signature(userId)}`;
}

export function readUnsubscribeToken(token: string | null) {
  const [userId, given] = (token ?? "").split(".");
  if (!userId || !given || !process.env.UNSUBSCRIBE_SECRET) return null;
  const expected = Buffer.from(signature(userId));
  const received = Buffer.from(given);
  if (expected.length !== received.length) return null;
  return timingSafeEqual(expected, received) ? userId : null;
}

async function deliver(message: MailMessage): Promise<DeliveryResult> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  // Gmail 정보가 없으면 실제로 보내지 않고 미리보기로만 처리한다.
  if (!user || !pass) return { status: "preview" };

  const live = process.env.MAIL_MODE === "live";
  try {
    const info = await gmail(user, pass).sendMail({
      // Gmail은 로그인한 계정 주소로만 보낼 수 있으므로 MAIL_FROM도 같은 주소여야 한다.
      from: process.env.MAIL_FROM || `DːON <${user}>`,
      to: live ? message.to : testRecipient(user),
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.headers,
    });
    return { status: "sent", id: info.messageId };
  } catch (cause) {
    throw new Error(`메일 발송 실패 (Gmail): ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export function createMailDeps(): MailDeps {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  return {
    deliver,
    siteUrl,
    contact: process.env.MAIL_CONTACT || "출시 전 등록 예정",
    unsubscribeUrl: (userId) =>
      `${siteUrl}/unsubscribe?token=${encodeURIComponent(createUnsubscribeToken(userId))}`,
  };
}
