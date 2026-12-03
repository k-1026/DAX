-- DB 변경 파일 36개가 이 DB에 들어가 있는지 한 번에 확인하는 SQL (읽기 전용)
-- 사용법: Supabase 대시보드 → SQL Editor → 이 파일 내용을 전부 붙여 넣고 Run
-- 결과: 36줄. "적용됨" 칸이 ✅면 들어가 있음, ☐면 아직 없음.
-- 이 SQL은 아무것도 만들거나 바꾸지 않아요(조회만 해요). 적용기록.md 2절 "테스트 DB"·"실서비스" 칸을 채울 때 써요.
-- 새 변경 파일이 머지되면 아래 목록 끝에 한 줄 추가해요.

with targets (no, file, kind, obj, extra, note) as (
  values
  ( 1, '20261118000100_profiles_consents',     'table',    'user_consents',          null,                 '표 profiles, user_consents'),
  ( 2, '20261119000100_account_withdrawal',    'function', 'withdraw_account',       null,                 '함수 withdraw_account'),
  ( 3, '20261119000200_membership_tiers',      'function', 'current_tier',           null,                 '함수 current_tier'),
  ( 4, '20261119000300_agent_pipeline',        'table',    'listings',               null,                 '표 listings'),
  ( 5, '20261119000400_mail',                  'table',    'saved_listings',         null,                 '표 saved_listings'),
  ( 6, '20261119000500_monitoring',            'table',    'health_checks',          null,                 '표 health_checks'),
  ( 7, '20261119000600_listing_feedback',      'table',    'listing_feedback',       null,                 '표 listing_feedback'),
  ( 8, '20261119000700_feedback_analysis',     'function', 'feedback_weekly_report', null,                 '함수 feedback_weekly_report'),
  ( 9, '20261119000800_quality_reports',       'table',    'quality_reports',        null,                 '표 quality_reports'),
  (10, '20261119000900_improvements',          'function', 'improvement_add_urgent', null,                 '함수 improvement_add_urgent'),
  (11, '20261119001000_collection',            'column',   'ingest_batches',         'collected_at',       '열 ingest_batches.collected_at'),
  (12, '20261119001100_search',                'table',    'guest_search_hits',      null,                 '표 guest_search_hits'),
  (13, '20261123000100_listing_detail',        'function', 'listing_detail',         null,                 '함수 listing_detail'),
  (14, '20261123000200_map_points',            'function', 'listing_map_points',     null,                 '함수 listing_map_points'),
  (15, '20261123000300_saved_compare',         'function', 'saved_state',            null,                 '함수 saved_state'),
  (16, '20261123000400_preferences',           'function', 'set_my_preferences',     null,                 '함수 set_my_preferences'),
  (17, '20261123000500_avatars',               'column',   'profiles',               'avatar_prompted_at', '열 profiles.avatar_prompted_at'),
  (18, '20261123000600_my_feedback',           'function', 'my_feedback_list',       null,                 '함수 my_feedback_list'),
  (19, '20261123000700_search_floors',         'body',     'search_listings',        'ground1',            'search_listings 안에 층 조건(ground1)'),
  (20, '20261123000800_ai_usage',              'table',    'ai_usage',               null,                 '표 ai_usage'),
  (21, '20261123000900_search_summary',        'function', 'search_summary',         null,                 '함수 search_summary'),
  (22, '20261124000100_first_mail',            'column',   'user_preferences',       'first_mail_requested_at', '열 user_preferences.first_mail_requested_at'),
  (23, '20261124000200_ai_assistant_feature',  'body',     'ai_use',                 'ai4_assistant',      'ai_use 안에 ai4_assistant 허용'),
  (24, '20261124000300_admin_ai_usage',        'function', 'admin_ai_usage',         null,                 '함수 admin_ai_usage'),
  (25, '20261126000100_ai_limits_update',      'setting',  'member.ai_daily_limit',  '5',                  '설정값 member.ai_daily_limit = 5'),
  (26, '20261126000200_saved_memo',            'function', 'saved_memo_set',         null,                 '함수 saved_memo_set'),
  (27, '20261130031109_payment_orders',      'table',    'payment_orders',         null,                 '표 payment_orders'),
  (28, '20261130160000_alerts',              'table',    'notifications',          null,                 '표 notifications'),
  (29, '20261130071744_admin_review_actions', 'function', 'weight_proposal_review', null,                 '함수 weight_proposal_review (improvement_review와 같은 파일)'),
  (30, '20261201030405_payment_records',      'column',   'payment_orders',         'card_issuer_code',   '열 payment_orders.card_issuer_code'),
  (31, '20261201040000_scoring_v1',           'function', 'scoring_score',          null,                 '함수 scoring_score'),
  (32, '20261201050000_scoring_v1_speed',     'function', 'scoring_keyword_order',  null,                 '함수 scoring_keyword_order'),
  (33, '20261201060000_scoring_categories',   'function', 'scoring_categories',     null,                 '함수 scoring_categories'),
  (34, '20261201070000_scoring_v1_use_fields', 'function', 'scoring_use_signal_text', null,               '함수 scoring_use_signal_text'),
  (35, '20261201120000_browser_alerts',       'table',    'push_subscriptions',     null,                 '표 push_subscriptions'),
  (36, '20261201143000_browser_alerts_listing', 'body',   'push_collect_batch',     'top_id',             'push_collect_batch 안에 top_id'),
  (37, '20261202020000_listing_score_detail', 'function', 'listing_score_detail',   null,                 '함수 listing_score_detail'),
  (38, '20261203030000_ai_cost',             'table',    'ai_calls',               null,                 '표 ai_calls'),
  (39, '20261203050000_scoring_v3',          'function', 'scoring_v3_load',        null,                 '함수 scoring_v3_load'),
  (40, '20261203090000_mail_category',       'function_has', 'my_first_mail_preview', 'category_id',       'my_first_mail_preview 안에 category_id')
)
select
  t.no   as "#",
  t.file as "파일",
  t.note as "확인 대상",
  case when (
    case t.kind
      when 'table' then to_regclass('public.' || t.obj) is not null
      when 'column' then exists (
        select 1 from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = t.obj and c.column_name = t.extra)
      when 'function' then exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = t.obj)
      when 'body' then exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = t.obj and p.prosrc like '%' || t.extra || '%')
      when 'setting' then to_regclass('public.app_settings') is not null and exists (
        select 1 from public.app_settings s
        where s.key = t.obj and s.value = to_jsonb(t.extra::numeric))
    end
  ) then '✅' else '☐' end as "적용됨"
from targets t
order by t.no;
