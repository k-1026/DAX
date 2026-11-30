"use server";

// 관리자 버튼: 개선 후보 채택·보류·반려, 가중치 보정안 승인·반려.
// 로그인한 관리자 본인 권한으로 DB 함수를 부른다. DB 함수가 관리자인지 한 번 더 확인하고 처리자·시각·이유를 남긴다.
import { revalidatePath } from "next/cache";
import { getAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

export type ReviewState = { ok: boolean; message: string } | null;

const ERRORS: Record<string, string> = {
  admin_only: "관리자만 처리할 수 있어요.",
  bad_status: "알 수 없는 처리 방법이에요.",
  reason_required: "반려할 때는 이유를 적어 주세요.",
  not_open: "이미 처리가 끝난 후보예요. 새로고침해 주세요.",
  not_pending: "이미 처리가 끝난 보정안이에요. 새로고침해 주세요.",
};

const DONE: Record<string, string> = {
  adopted: "채택했어요.",
  held: "보류했어요.",
  rejected: "반려했어요.",
  approved: "승인했어요.",
};

const UUID = /^[0-9a-f-]{36}$/;

async function review(fn: "improvement_review" | "weight_proposal_review", path: string, formData: FormData): Promise<ReviewState> {
  const access = await getAccess();
  if (access.tier !== "admin") return { ok: false, message: ERRORS.admin_only };

  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  const reason = String(formData.get("reason") ?? "").slice(0, 300);
  if (!UUID.test(id)) return { ok: false, message: "대상을 찾지 못했어요." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, { p_id: id, p_status: status, p_reason: reason });
  if (error || !data) return { ok: false, message: "저장하지 못했어요. 잠시 후 다시 시도해 주세요." };
  if (!data.ok) return { ok: false, message: ERRORS[data.error] ?? "저장하지 못했어요." };

  revalidatePath(path);
  revalidatePath("/admin");
  return { ok: true, message: DONE[status] ?? "처리했어요." };
}

export async function reviewCandidate(_prev: ReviewState, formData: FormData) {
  return review("improvement_review", "/admin/quality", formData);
}

export async function reviewProposal(_prev: ReviewState, formData: FormData) {
  return review("weight_proposal_review", "/admin/weights", formData);
}
