"use client";

// 관리자 처리 버튼 묶음(이유 칸 + 버튼). 개선 후보와 보정안이 같이 쓴다.
import { useActionState } from "react";
import { reviewCandidate, reviewProposal, type ReviewState } from "../review-actions";

type Choice = { value: string; label: string; tone: "ok" | "warn" | "bad" };

const KINDS = {
  candidate: {
    action: reviewCandidate,
    choices: [
      { value: "adopted", label: "채택", tone: "ok" },
      { value: "held", label: "보류", tone: "warn" },
      { value: "rejected", label: "반려", tone: "bad" },
    ] as Choice[],
    hint: "이유 (반려는 꼭 적어 주세요)",
  },
  proposal: {
    action: reviewProposal,
    choices: [
      { value: "approved", label: "승인", tone: "ok" },
      { value: "rejected", label: "반려", tone: "bad" },
    ] as Choice[],
    hint: "이유 (반려는 꼭 적어 주세요)",
  },
};

const TONE: Record<Choice["tone"], string> = {
  ok: "border-ok text-ok hover:bg-ok-soft",
  warn: "border-warn text-warn hover:bg-warn-soft",
  bad: "border-bad text-bad hover:bg-bad-soft",
};

export function ReviewForm({ kind, id, label }: { kind: keyof typeof KINDS; id: string; label: string }) {
  const { action, choices, hint } = KINDS[kind];
  const [state, formAction, pending] = useActionState<ReviewState, FormData>(action, null);

  return (
    <form action={formAction} className="mt-2.5 flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <input
        name="reason"
        maxLength={300}
        placeholder={hint}
        aria-label={`${label} 처리 이유`}
        className="min-w-0 flex-1 basis-48 rounded-full border border-line bg-panel px-3 py-1.5 text-xs"
      />
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="submit"
          name="status"
          value={choice.value}
          disabled={pending}
          aria-label={`${label} ${choice.label}`}
          className={`rounded-full border bg-panel px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${TONE[choice.tone]}`}
        >
          {choice.label}
        </button>
      ))}
      {state && (
        <p role="status" className={`basis-full text-xs ${state.ok ? "text-ok" : "text-bad"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
