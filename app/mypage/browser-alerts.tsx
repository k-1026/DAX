"use client";
// 마이페이지 "브라우저 알림" 칸: 이 브라우저에서 알림 켜기·끄기, 시험 알림 보내기
import { useEffect, useState, useTransition } from "react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "./push-actions";

type Status = "checking" | "unsupported" | "blocked" | "off" | "on";

function toKeyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// 이 브라우저가 알림을 쓸 수 있는지, 이미 켜져 있는지 확인한다.
async function detectStatus(publicKey: string): Promise<Status> {
  if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    return sub ? "on" : "off";
  } catch {
    return "off";
  }
}

const buttonClass = "rounded-lg border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-zinc-700";

export function BrowserAlerts({ publicKey, subscriber }: { publicKey: string; subscriber: boolean }) {
  const [status, setStatus] = useState<Status>("checking");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let alive = true;
    detectStatus(publicKey).then((next) => {
      if (alive) setStatus(next);
    });
    return () => {
      alive = false;
    };
  }, [publicKey]);

  function turnOn() {
    setMessage(null);
    startTransition(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setStatus(permission === "denied" ? "blocked" : "off");
          setMessage({ ok: false, text: "알림을 허용해야 받을 수 있어요." });
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKeyBytes(publicKey) }));
        const result = await savePushSubscription(sub.toJSON());
        if (!result.ok) await sub.unsubscribe();
        setStatus(result.ok ? "on" : "off");
        setMessage({ ok: result.ok, text: result.message });
      } catch {
        setMessage({ ok: false, text: "알림을 켜지 못했어요. 브라우저 설정을 확인해 주세요." });
      }
    });
  }

  function turnOff() {
    setMessage(null);
    startTransition(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      const result = await removePushSubscription(sub?.endpoint ?? null);
      await sub?.unsubscribe();
      setStatus("off");
      setMessage({ ok: result.ok, text: result.message });
    });
  }

  function test() {
    setMessage(null);
    startTransition(async () => {
      const result = await sendTestPush();
      setMessage({ ok: result.ok, text: result.message });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {subscriber
          ? "조건에 맞는 새 매물이 올라오면 사이트를 닫아 둬도 화면 구석에 알려 드려요(밤 9시~아침 8시는 보내지 않아요)."
          : "브라우저 알림으로 새 매물을 바로 받는 건 구독 회원 혜택이에요. 지금은 알림을 켜고 시험 알림만 받아 볼 수 있어요."}
      </p>

      {status === "checking" && <p className="text-sm text-zinc-500">확인하는 중…</p>}
      {status === "unsupported" && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">이 브라우저에서는 알림을 쓸 수 없어요. 크롬·엣지·사파리 최신 버전에서 열어 주세요.</p>
      )}
      {status === "blocked" && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          이 사이트의 알림이 차단되어 있어요. 주소창 왼쪽 자물쇠 아이콘 → 알림 → 허용으로 바꾼 뒤 새로고침해 주세요.
        </p>
      )}
      {(status === "off" || status === "on") && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">
            이 브라우저: <strong>{status === "on" ? "알림 켜짐" : "알림 꺼짐"}</strong>
          </span>
          {status === "off" ? (
            <button type="button" onClick={turnOn} disabled={pending} className={buttonClass}>
              브라우저 알림 켜기
            </button>
          ) : (
            <>
              <button type="button" onClick={test} disabled={pending} className={buttonClass}>
                시험 알림 보내기
              </button>
              <button type="button" onClick={turnOff} disabled={pending} className={buttonClass}>
                알림 끄기
              </button>
            </>
          )}
        </div>
      )}

      {message && (
        <p role="status" className={`text-sm ${message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
