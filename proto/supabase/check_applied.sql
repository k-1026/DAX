-- 변경 파일 26개가 이 DB에 들어가 있는지 한 번에 확인하는 SQL (읽기 전용, 아무것도 바꾸지 않음)
-- 사용법: Supabase 대시보드 > SQL Editor > New query 에 전부 붙여 넣고 Run.
--        결과 표의 "적용됨" 칸이 true면 proto/supabase/적용기록.md 의 해당 줄 ☐를 ✅로 바꾼다.
-- 파일마다 대표 확인 대상 1개만 본다. 확인 대상이 있으면 그 파일이 실행된 것으로 본다.
-- 새 변경 파일이 머지되면 아래 values 목록 끝에 한 줄 추가한다.

with checks(no, file, target, ok) as (
  values
  (1,  '20261118000100_profiles_consents',    '표 user_consents',                       to_regclass('public.user_consents') is not null),
  (2,  '20261119000100_account_withdrawal',   '표 account_withdrawals',                 to_regclass('public.account_withdrawals') is not null),
  (3,  '20261119000200_membership_tiers',     '함수 current_tier',                      exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'current_tier')),
  (4,  '20261119000300_agent_pipeline',       '표 listings',                            to_regclass('public.listings') is not null),
  (5,  '20261119000400_mail',                 '표 saved_lists',                         to_regclass('public.saved_lists') is not null),
  (6,  '20261119000500_monitoring',           '표 health_checks',                       to_regclass('public.health_checks') is not null),
  (7,  '20261119000600_listing_feedback',     '표 listing_feedback',                    to_regclass('public.listing_feedback') is not null),
  (8,  '20261119000700_feedback_analysis',    '표 feedback_classifications',            to_regclass('public.feedback_classifications') is not null),
  (9,  '20261119000800_quality_reports',      '표 quality_reports',                     to_regclass('public.quality_reports') is not null),
  (10, '20261119000900_improvements',         '표 improvement_candidates',              to_regclass('public.improvement_candidates') is not null),
  (11, '20261119001000_collection',           '열 ingest_batches.collected_at',         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ingest_batches' and column_name = 'collected_at')),
  (12, '20261119001100_search',               '함수 search_listings',                   exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'search_listings')),
  (13, '20261123000100_listing_detail',       '함수 listing_detail',                    exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'listing_detail')),
  (14, '20261123000200_map_points',           '함수 listing_map_points',                exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'listing_map_points')),
  (15, '20261123000300_saved_compare',        '함수 saved_state',                       exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'saved_state')),
  (16, '20261123000400_preferences',          '함수 set_my_preferences',                exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'set_my_preferences')),
  (17, '20261123000500_avatars',              '열 profiles.avatar_prompted_at',         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'avatar_prompted_at')),
  (18, '20261123000600_my_feedback',          '함수 my_feedback_list',                  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'my_feedback_list')),
  (19, '20261123000700_search_floors',        '검색 함수의 floors 조건',                exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'search_listings' and prosrc like '%''basement''%')),
  (20, '20261123000800_ai_usage',             '표 ai_usage',                            to_regclass('public.ai_usage') is not null),
  (21, '20261123000900_search_summary',       '함수 search_summary',                    exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'search_summary')),
  (22, '20261124000100_first_mail',           '열 user_preferences.first_mail_requested_at', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_preferences' and column_name = 'first_mail_requested_at')),
  (23, '20261124000200_ai_assistant_feature', 'ai_usage에 ai4_assistant 허용',          exists (select 1 from pg_constraint where conname = 'ai_usage_feature_check' and pg_get_constraintdef(oid) like '%ai4_assistant%')),
  (24, '20261124000300_admin_ai_usage',       '함수 admin_ai_usage',                    exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_ai_usage')),
  (25, '20261126000100_ai_limits_update',     '설정값 member.ai_daily_limit = 5',       exists (select 1 from public.app_settings where key = 'member.ai_daily_limit' and value::text in ('5', '"5"'))),
  (26, '20261126000200_saved_memo',           '함수 saved_memo_set',                    exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'saved_memo_set'))
)
select no as "#", file as "파일", target as "확인 대상", ok as "적용됨"
from checks
order by no;
