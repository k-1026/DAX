-- 20261201040000_scoring_v1 되돌리기
-- 점수 규칙 v1을 내리고(retired) 그 점수를 지운다. 화면은 다시 "미확정"(최근 확인순)이 된다.
-- 업종 8개는 지우지 않고 숨긴다(is_active = false). 지우면 업종에 묶인 가중치 보정안·평가 기록까지 함께 지워지기 때문.
-- 3일 갱신의 점수 단계는 원래대로 "방식 미정"으로 건너뛴다.

delete from public.listing_scores
where version_id in (select id from public.scoring_versions where version = 'v1-1201');

update public.scoring_versions set status = 'retired' where version = 'v1-1201';

update public.business_categories set is_active = false
where name in ('식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설');

create or replace function public.pipeline_score(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return jsonb_build_object('skipped', true, 'reason', '스코어링 방식 미정');
end;
$$;

drop function if exists public.scoring_recompute();
drop function if exists public.scoring_score(jsonb, text, jsonb, jsonb);
drop function if exists public.scoring_use_signal(jsonb, jsonb);
drop function if exists public.scoring_date(text);
drop function if exists public.scoring_floor_band(text);
drop function if exists public.scoring_interp(numeric, jsonb);
