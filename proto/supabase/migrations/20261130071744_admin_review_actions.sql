-- 관리자 버튼: 개선 후보 채택·보류·반려, 가중치 보정안 승인·반려
-- 두 표는 관리자도 읽기만 되므로(직접 쓰기 막힘), 관리자 확인 후 상태를 바꾸는 함수 2개를 추가한다.
-- 누가·언제·왜 바꿨는지(reviewed_by, reviewed_at, 이유)를 함께 남긴다.
-- 보정안 승인은 "팀이 승인했다"는 기록만 남긴다. 점수 가중치를 실제로 바꾸지는 않는다(조정 크기는 스코어링 확정 뒤).
-- 되돌리기: supabase/rollback/20261130071744_admin_review_actions_rollback.sql

-- 개선 후보 처리. 열린 후보(후보·보류)만 바꿀 수 있고, 채택·반려된 후보는 끝난 것으로 본다.
-- 보류는 나중에 다시 채택·반려할 수 있다. 반려는 이유가 꼭 있어야 한다.
create function public.improvement_review(p_id uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  why text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if viewer is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'admin_only');
  end if;
  if p_status not in ('adopted', 'held', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'bad_status');
  end if;
  if p_status = 'rejected' and why is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  update public.improvement_candidates
     set status = p_status, reason = why, reviewed_by = viewer, reviewed_at = now()
   where id = p_id and status in ('candidate', 'held');
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_open');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

-- 보정안 승인·반려. 승인 대기(pending)인 것만. 반려는 이유가 꼭 있어야 한다.
create function public.weight_proposal_review(p_id uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  why text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if viewer is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'admin_only');
  end if;
  if p_status not in ('approved', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'bad_status');
  end if;
  if p_status = 'rejected' and why is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  update public.weight_proposals
     set status = p_status, review_reason = why, reviewed_by = viewer, reviewed_at = now()
   where id = p_id and status = 'pending';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_pending');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

revoke all on function public.improvement_review(uuid, text, text) from public, anon, authenticated;
revoke all on function public.weight_proposal_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.improvement_review(uuid, text, text) to authenticated;
grant execute on function public.weight_proposal_review(uuid, text, text) to authenticated;
