"use client";
// 🔔 버튼과 작은 알림 창: 누르면 페이지를 옮기지 않고 종 아래에 창이 열린다.
// 바깥을 누르거나 Esc를 누르면 닫힌다. 창 안의 내용은 AlertsBell(서버)이 만들어서 children으로 넘긴다.
import { useEffect, useRef, useState, type ReactNode } from "react";

type Props = { label: string; unread: number; children: ReactNode };

export function AlertsPopover({ label, unread, children }: Props) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs hover:bg-soft ${
          open ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel"
        }`}
      >
        {/* 옆 "사용 안내" 버튼과 같은 둥근 테두리 버튼 모양: 🔔 알림 (안 읽은 수) */}
        <span aria-hidden className="text-sm leading-none">🔔</span>
        <span>알림</span>
        {unread > 0 && (
          <span aria-hidden className="min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[11px] font-semibold leading-[18px] text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="알림"
          className="absolute right-0 top-full z-50 mt-2 flex max-h-[70vh] w-[380px] flex-col overflow-hidden rounded-2xl border border-line bg-panel text-left shadow-lg"
          onClick={(e) => {
            // 창 안의 링크를 누르면 창을 닫는다
            if ((e.target as Element).closest("a")) setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
