"use client";
// 구독 해지 버튼. 실수로 누르지 않도록 한 번 더 묻고, [해지할게요]를 눌러야 해지 신청이 보내진다.
import { useState } from "react";

export function CancelButton({ action, until }: { action: () => Promise<void>; until: string }) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <div>
        <button type="button" onClick={() => setAsking(true)} className="text-sm text-red-700 underline dark:text-red-400">
          구독 해지하기
        </button>
        <p className="mt-1 text-xs text-muted">해지해도 이미 결제한 기간이 끝날 때까지 계속 쓸 수 있어요.</p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border border-line bg-soft p-4">
      <div>
        <p className="text-sm font-medium">정말 구독을 해지할까요?</p>
        <p className="mt-1 text-xs text-muted">
          {until}까지는 지금처럼 쓸 수 있어요. 해지 신청은 이 화면에서 되돌릴 수 없어요.
        </p>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="rounded-full border border-red-700 bg-panel px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-400 dark:text-red-400">
          해지할게요
        </button>
        <button type="button" onClick={() => setAsking(false)} className="rounded-full border border-line bg-panel px-4 py-2 text-sm font-medium hover:bg-soft">
          그대로 둘게요
        </button>
      </div>
    </form>
  );
}
