"use client";
// 조건 상자 폼: 조건을 고른 뒤 검색 버튼으로 반영한다. 같은 조건도 다시 조회한다.
// 페이지를 새로 불러오지 않고 주소만 바꿔서 지도·순위·요약이 함께 바뀐다.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { queryFromForm } from "@/lib/search/query";
import { navigateSearch } from "@/lib/search/navigation";

export const APPLY_EVENT = "dax:conditions-applying";

type ApplyingState = { formId: string; pending: boolean };

export function useSearchApplying(formId: string) {
  const [applying, setApplying] = useState(false);
  useEffect(() => {
    const onApplying = (event: Event) => {
      const detail = (event as CustomEvent<ApplyingState>).detail;
      if (detail?.formId === formId) setApplying(detail.pending);
    };
    window.addEventListener(APPLY_EVENT, onApplying);
    return () => window.removeEventListener(APPLY_EVENT, onApplying);
  }, [formId]);
  return applying;
}

export function SearchSubmitButton({ formId, children, className = "" }: { formId: string; children: React.ReactNode; className?: string }) {
  const applying = useSearchApplying(formId);
  return <button type="submit" form={formId} disabled={applying} aria-busy={applying} className={`inline-flex min-h-10 items-center justify-center gap-2 transition-colors disabled:cursor-wait disabled:opacity-70 ${className}`}>
    {applying && <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />}
    {applying ? "검색 중…" : children}
  </button>;
}

export function AutoApplyForm({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [pending, startTransition] = useTransition();

  // 반영 중인지 조건 상자 머리에 알려 준다.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent<ApplyingState>(APPLY_EVENT, { detail: { formId: id, pending } }));
    if (!pending) inFlight.current = false;
  }, [id, pending]);
  useEffect(() => () => {
    window.dispatchEvent(new CustomEvent<ApplyingState>(APPLY_EVENT, { detail: { formId: id, pending: false } }));
  }, [id]);

  function apply() {
    if (!ref.current || inFlight.current) return;
    const href = queryFromForm(ref.current);
    inFlight.current = true;
    window.dispatchEvent(new CustomEvent<ApplyingState>(APPLY_EVENT, { detail: { formId: id, pending: true } }));
    startTransition(() => navigateSearch(router, href, `${window.location.pathname}${window.location.search}`));
  }

  return (
    <form
      ref={ref}
      id={id}
      action="/"
      method="get"
      aria-busy={pending}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      {children}
      <p role="status" aria-live="polite" className={pending ? "text-xs text-accent" : "sr-only"}>{pending ? "조건에 맞는 매물을 불러오고 있어요. 잠시만 기다려 주세요." : ""}</p>
    </form>
  );
}
