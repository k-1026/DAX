// 마이페이지: 내 정보 열람·수정과 동의 관리
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getAccess, TIER_LABELS } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { SiteLogo } from "@/app/_components/site-logo";
import { getAreas, getCategories } from "@/lib/search/listings";
import { TierBadge } from "./tier-badge";
import { OptionalConsentRow, PreferencesForm, type Preferences } from "./mypage-forms";
import type { FeedbackPage } from "./actions";
import { FeedbackHistory } from "./feedback-history";
import { ProfileCard } from "./profile-card";
import { BrowserAlerts } from "./browser-alerts";
import { pushPublicKey } from "@/lib/push/runtime";
import { getSavedState } from "@/lib/saved/server";
import { getAiStatus } from "@/lib/ai/usage";

export const metadata: Metadata = { title: "마이페이지 | DːON" };

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  }).format(new Date(value));
}

function formatLimit(limit: number | null, unit: string) {
  return limit === null ? "제한 없음" : `${limit}${unit}`;
}

function Section({ title, badge, children, compact = false }: { title: string; badge?: React.ReactNode; children: React.ReactNode; compact?: boolean }) {
  return (
    <section className={`flex min-w-0 flex-col card ${compact ? "gap-2 p-4" : "gap-3 p-5"}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

// 구독 칸 한도 줄 앞의 작은 아이콘
function LimitIcon({ name }: { name: "saved" | "compare" | "ai" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 text-muted" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {name === "saved" && <path d="M6 4h12v16l-6-4-6 4z" />}
      {name === "compare" && (
        <>
          <rect x="3" y="5" width="7" height="14" rx="1.5" />
          <rect x="14" y="5" width="7" height="14" rx="1.5" />
        </>
      )}
      {name === "ai" && (
        <>
          <path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z" />
          <path d="M18 15l.8 2.2 2.2.8-2.2.8L18 21l-.8-2.2-2.2-.8 2.2-.8z" />
        </>
      )}
    </svg>
  );
}

type UsageRow = { key: "saved" | "ai"; label: string; used: number | null; limit: number | null; unit: string; note: string | null };

// 쓴 양 / 한도 + 막대. 한도가 없으면 막대를 옅게 채운다.
function UsageLine({ row }: { row: UsageRow }) {
  const percent = row.limit && row.used !== null ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 0;
  return (
    <div className="py-2.5 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <dt className="flex items-center gap-2">
          <LimitIcon name={row.key} />
          {row.label}
        </dt>
        <dd>
          {row.used !== null && <span className="font-medium">{row.used}</span>}
          {row.limit === null ? (
            <span className="text-xs">
              {row.used !== null && <span className="text-faint"> / </span>}
              <span className="font-medium text-accent">제한 없음</span>
            </span>
          ) : row.used !== null ? (
            <span className="text-xs text-faint"> / {row.limit}{row.unit}</span>
          ) : (
            <span className="font-medium">{row.key === "ai" ? `하루 ${row.limit}회` : `${row.limit}${row.unit}`}</span>
          )}
        </dd>
      </div>
      {(row.limit === null || row.used !== null) && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-soft">
          <div className={`h-full rounded-full ${row.limit === null ? "w-full bg-accent-soft" : "bg-accent"}`} style={row.limit === null ? undefined : { width: `${percent}%` }} />
        </div>
      )}
      {row.note && <p className="mt-1 text-xs text-faint">{row.note}</p>}
    </div>
  );
}

// 등급 배지에 보여 줄 기능. 일반 회원에게는 신규 매물·구독 안내를 넣지 않는다.
function tierFeatures(access: Awaited<ReturnType<typeof getAccess>>) {
  const features = [
    `담기 ${formatLimit(access.saved_limit, "곳")}`,
    `나란히 비교 ${formatLimit(access.compare_limit, "곳")}`,
    `AI 기능 ${access.ai_limit === null ? "제한 없음" : `하루 ${access.ai_limit}회`}`,
  ];
  if (access.early_access) features.push("새 매물을 24시간 먼저 볼 수 있어요");
  return features;
}

async function MypageContent() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  const [access, { data: prefData }, { data: feedbackData }, areaMap, { data: profile }, { data: consents }, saved, ai, categories] = await Promise.all([
    getAccess(),
    supabase.rpc("my_preferences"),
    supabase.rpc("my_feedback_list", { p_limit: 5, p_offset: 0 }),
    getAreas(),
    supabase
      .from("profiles")
      .select("display_name, avatar_url, contact_email, created_at")
      .eq("id", claims.sub)
      .maybeSingle(),
    supabase
      .from("user_consents")
      .select("consent_type, document_version, agreed_at")
      .eq("user_id", claims.sub)
      .is("withdrawn_at", null)
      .order("agreed_at", { ascending: false }),
    getSavedState(),
    getAiStatus(),
    getCategories(),
  ]);

  const agreedAt = (type: string) => {
    const row = consents?.find((consent) => consent.consent_type === type);
    return row ? formatDate(row.agreed_at) : null;
  };

  // 첫 추천 메일을 받으려면 수신 동의, 메일 주소, 선호 조건이 모두 필요하다.
  const prefs = (prefData ?? {}) as Preferences;
  const hasPrefs =
    Boolean(prefs.category) ||
    (prefs.gu?.length ?? 0) > 0 ||
    [prefs.rent_max, prefs.deposit_max, prefs.area_min, prefs.area_max].some((v) => v !== undefined);
  const missing = [
    !agreedAt("email") && "추천 메일 수신 동의",
    !profile?.contact_email && "메일 수신 주소",
    !hasPrefs && "선호 조건 저장",
  ].filter(Boolean);
  const mailReady = missing.length === 0;

  // 구독 칸: 상태 배지와 지금 쓸 수 있는 한도·쓴 양 (담기 개수, 오늘 AI 쓴 횟수)
  const subscribed = access.tier === "subscriber";
  const isAdmin = access.tier === "admin";
  const savedUsed = saved.ok ? saved.total : null;
  const aiRemaining = ai.ok && ai.limit !== null ? ai.remaining : null;
  const aiUsed = aiRemaining !== null && access.ai_limit !== null ? Math.max(access.ai_limit - aiRemaining, 0) : null;
  const limitRows: UsageRow[] = [
    {
      key: "saved",
      label: "담기",
      used: savedUsed,
      limit: access.saved_limit,
      unit: "곳",
      note:
        access.saved_limit === null
          ? "원하는 만큼 담을 수 있어요"
          : savedUsed === null
            ? null
            : savedUsed >= access.saved_limit
              ? "담을 수 있는 만큼 다 담았어요"
              : `${access.saved_limit - savedUsed}곳 더 담을 수 있어요`,
    },
    {
      key: "ai",
      label: "AI 기능 · 오늘",
      used: aiUsed,
      limit: access.ai_limit,
      unit: "회",
      note:
        access.ai_limit === null
          ? "횟수 제한 없이 쓸 수 있어요"
          : aiRemaining === null
            ? null
            : `오늘 ${aiRemaining}번 남았어요 · 밤 12시에 다시 채워져요`,
    },
  ];
  const mailStatus = mailReady
    ? "추천 메일을 받을 준비가 됐어요."
    : `첫 추천 메일을 받으려면 다음이 필요해요: ${missing.join(", ")}`;

  return (
    <>
      <ProfileCard
        avatarUrl={profile?.avatar_url ?? null}
        displayName={profile?.display_name ?? ""}
        contactEmail={profile?.contact_email ?? ""}
        loginEmail={claims.email ?? "이메일 정보 없음"}
        joinedAt={profile ? formatDate(profile.created_at) : "-"}
        badge={<TierBadge label={TIER_LABELS[access.tier] === "로그인 회원" ? "일반 회원" : TIER_LABELS[access.tier]} features={tierFeatures(access)} />}
        adminLink={
          access.tier === "admin" ? (
            <Link href="/admin" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700">
              관리자 화면
            </Link>
          ) : undefined
        }
      />

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Section title="선호 조건">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              한 세트만 저장돼요. 검색 화면에서 &ldquo;내 선호 조건으로 검색&rdquo;을 누르면 바로 적용돼요.
            </p>
            <p
              className={`rounded-lg px-3 py-2 text-sm ${
                mailReady
                  ? "bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-200"
                  : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
              }`}
            >
              {mailStatus}
            </p>
            <Link href="/mypage/mail-preview" className="self-start text-sm text-accent underline">
              첫 추천 메일 미리보기
            </Link>
            <PreferencesForm areas={Object.keys(areaMap)} categories={categories.map((c) => c.name)} saved={prefs} />
          </Section>

          <Section title="내 평가">
            <FeedbackHistory initial={(feedbackData ?? { total: 0, items: [] }) as FeedbackPage} />
          </Section>
        </div>

        <aside aria-label="구독·알림 및 동의 설정" className="flex min-w-0 flex-col gap-5">
          <Section
            title="구독"
            badge={
              subscribed ? (
                <span className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-panel">구독 중</span>
              ) : isAdmin ? (
                <span className="rounded-full bg-brand px-3 py-1 text-xs font-medium text-brand-ink">관리자</span>
              ) : (
                <span className="rounded-full border border-line bg-soft px-3 py-1 text-xs font-medium text-muted">일반 회원</span>
              )
            }
          >
            <div>
              <p className="text-xs text-muted">지금 쓸 수 있는 한도</p>
              <dl className="divide-y divide-line">
                <UsageLine row={limitRows[0]} />
                <div className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                  <dt className="flex items-center gap-2">
                    <LimitIcon name="compare" />
                    나란히 비교
                  </dt>
                  <dd className={`font-medium ${access.tier === "member" ? "" : "text-accent"}`}>
                    한 번에 {formatLimit(access.compare_limit, "곳")}
                  </dd>
                </div>
                <UsageLine row={limitRows[1]} />
              </dl>
              {access.early_access && (
                <p className="mt-2 text-xs text-accent">새 상위 매물을 24시간 먼저 볼 수 있어요.</p>
              )}
            </div>
            {isAdmin ? (
              <p className="text-sm text-muted">관리자 계정은 구독 없이 모든 기능을 쓸 수 있어요.</p>
            ) : subscribed ? (
              <>
                <p className="text-sm text-muted">이용 기간 확인과 해지는 구독 화면에서 할 수 있어요.</p>
                <Link
                  href="/subscribe"
                  className="self-start rounded-full border border-line bg-panel px-4 py-2 text-sm font-medium hover:bg-soft"
                >
                  내 구독 관리
                </Link>
              </>
            ) : (
              <>
                <p className="text-sm text-muted">
                  구독하면 담기 제한 없음 · 비교 5곳 · AI 하루 20회, 그리고 새 매물을 24시간 먼저 볼 수 있어요.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/subscribe"
                    className="rounded-full border border-accent bg-accent px-4 py-2 text-sm font-medium text-panel hover:opacity-90"
                  >
                    바로 구독하기
                  </Link>
                  <Link
                    href="/pricing"
                    className="rounded-full border border-line bg-panel px-4 py-2 text-sm font-medium hover:bg-soft"
                  >
                    요금제 비교 보기
                  </Link>
                </div>
              </>
            )}
          </Section>

          <Section title="브라우저 알림">
            <BrowserAlerts publicKey={pushPublicKey()} subscriber={access.tier === "subscriber"} />
          </Section>
          <Section title="동의 관리" compact>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              <div className="py-2 text-sm">
                <p className="font-medium">
                  [필수] <Link href="/terms" className="underline">이용약관</Link>
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {agreedAt("terms") ? `${agreedAt("terms")} 동의` : "동의 기록 없음"}
                </p>
              </div>
              <div className="py-2 text-sm">
                <p className="font-medium">
                  [필수] <Link href="/privacy" className="underline">개인정보 처리방침</Link>
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {agreedAt("privacy") ? `${agreedAt("privacy")} 동의` : "동의 기록 없음"}
                </p>
              </div>
              <OptionalConsentRow
                type="behavior_tracking"
                label="검색 조건과 정렬 방식 기록"
                agreedAt={agreedAt("behavior_tracking")}
              />
              <OptionalConsentRow
                type="email"
                label="추천 메일 수신"
                agreedAt={agreedAt("email")}
              />
              <p className="pt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                가입 후 선호 조건을 저장하면 첫 추천 메일을 한 번 보내요. 실제 발송은 서비스 준비 후 시작돼요.
              </p>
            </div>
            <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-400">
              필수 항목의 동의를 철회하려면 회원 탈퇴가 필요합니다.
            </p>
          </Section>
        </aside>
      </div>

      <section aria-label="회원 탈퇴" className="flex flex-col items-end gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
        <p className="text-right text-xs text-muted">탈퇴하면 계정을 복구할 수 없습니다.</p>
        <Link href="/mypage/withdraw" className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
          회원 탈퇴
        </Link>
      </section>
    </>
  );
}

export default function MypagePage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:py-10">
      <div className="flex items-center justify-between">
        <SiteLogo />
        <Link href="/" className="rounded-full border border-line bg-panel px-3.5 py-2 text-sm hover:bg-soft">
          첫 화면
        </Link>
      </div>
      <h1 className="text-xl font-medium">마이페이지</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">불러오는 중…</p>}>
        <MypageContent />
      </Suspense>
    </main>
  );
}
