// 첫 화면 = 매물 검색 (6-A: U01 필터, U02 목록·정렬, U05 상태 표시, U06 로그인 벽, U23 글자 크기)
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AlertsBell } from "@/app/_components/alerts-bell";
import { Avatar } from "@/app/_components/avatar";
import { date, won } from "@/app/_components/listing-card";
import { RankList } from "@/app/_components/rank-list";
import { ConditionBar } from "@/app/_components/condition-bar";
import { AutoApplyForm, SearchSubmitButton } from "@/app/_components/auto-apply-form";
import { ListingMap, type MapPin } from "@/app/_components/listing-map";
import { Panel } from "@/app/_components/panel";
import { SiteLogo } from "@/app/_components/site-logo";
import { MainNavigation } from "@/app/_components/main-navigation";
import { AreaButtons, MoneyField } from "@/app/_components/range-fields";
import { RegionList } from "@/app/_components/region-list";
import { SummaryChips } from "@/app/_components/summary-chips";
import { PrefNote } from "@/app/_components/pref-note";
import { RecommendationSummary } from "@/app/_components/recommendation-summary";
import { GongsilChat } from "@/app/_components/gongsil-chat";
import { JjiksRestoreButton, JjiksVisibilityProvider } from "@/app/_components/jjiks-visibility";
import { PanelLayout, Slot } from "@/app/_components/panel-layout";
import { RecommendLoading } from "@/app/_components/recommend-loading";
import { RecommendTransition } from "@/app/_components/recommend-transition";
import { SearchTutorial, TutorialRestartButton } from "@/app/_components/search-tutorial";
import { conditionLine } from "@/lib/ai/summary-text";
import { listingHref } from "@/lib/scoring/context";
import { getSearchSummary } from "@/lib/search/summary";
import { getAiStatus } from "@/lib/ai/usage";
import { SavedProvider } from "@/app/_components/saved-provider";
import { SavedStudio } from "@/app/_components/saved-studio";
import { getSavedState } from "@/lib/saved/server";
import { daysSince } from "@/lib/listing/detail";
import {
  type Category,
  getAreas,
  getCategories,
  FLOOR_OPTIONS,
  getMapPoints,
  type ListingCard,
  parseSearchParams,
  searchListings,
  SORTS,
  type SearchFilters,
  type SortKey,
} from "@/lib/search/listings";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "./login/actions";

async function UserStatus() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return null;

  // 로그인 상태는 요청할 때마다 확인한다.
  await connection();

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (!claims) {
    return (
      <Link
        href="/login"
        className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-ink"
      >
        로그인 / 회원가입
      </Link>
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_url")
    .eq("id", claims.sub)
    .maybeSingle();
  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    profile?.display_name ??
    (meta.name as string) ??
    (meta.full_name as string) ??
    claims.email ??
    "회원";

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2.5 text-sm">
      <TutorialRestartButton />
      <AlertsBell />
      <Link href="/mypage" aria-label="마이페이지로 이동" title="마이페이지">
        <Avatar url={profile?.avatar_url} name={name} size={36} />
      </Link>
      <span className="hidden max-w-44 truncate sm:inline" title={`${name} 님`}>{name} 님</span>
      <Link href="/mypage" className="underline">
        마이페이지
      </Link>
      <form action={signOut}>
        <button type="submit" className="text-zinc-600 underline dark:text-zinc-400">
          로그아웃
        </button>
      </form>
    </div>
  );
}

const inputClass =
  "min-h-10 w-full rounded-xl border border-zinc-300 bg-panel px-3.5 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft dark:border-zinc-700";

// 지도 위 조건 패널은 각 그룹의 이름을 선택지 위에 두고 조밀하게 배치한다.
function Row({ label, wide, note, children }: { label: string; wide?: boolean; note?: string; children: React.ReactNode }) {
  return (
    <div data-tour={label === "업종" ? "category" : undefined} className={wide ? "min-w-0 flex flex-col gap-1.5 border-b border-line pb-2.5" : "flex flex-col gap-2"}>
      <span className="shrink-0 text-sm font-medium">{label}</span>
      <div className="min-w-0 flex-1">
        {children}
        {note && <p className={`${wide ? "mt-1.5 leading-4" : "mt-2 leading-5"} text-xs text-muted`}>{note}</p>}
      </div>
    </div>
  );
}

function SearchForm({
  areas,
  categories,
  filters,
  sort,
  canSort,
  alwaysOpen = false,
  bare = false,
  wide = false,
  prefHref,
}: {
  prefHref?: string;
  /** 추천 위 가로 상자: 칸을 여러 줄로 나란히 */
  wide?: boolean;
  bare?: boolean;
  areas: Record<string, string[]>;
  categories: Category[];
  filters: SearchFilters;
  sort: SortKey;
  canSort: boolean;
  alwaysOpen?: boolean;
}) {
  const active =
    (filters.gu.length > 0 ? 1 : 0) +
    (filters.dong.length > 0 ? 1 : 0) +
    (filters.floors.length > 0 ? 1 : 0) +
    (filters.category_id !== undefined ? 1 : 0) +
    [filters.rent_max, filters.deposit_max, filters.area_min, filters.area_max].filter((v) => v !== undefined).length;
  // 넓은 화면(왼쪽 칸)에서는 늘 펼친다. 좁은 화면은 처음엔 펼치고, 검색한 뒤에는 결과가 바로 보이게 접는다.
  const open = alwaysOpen || (active === 0 && sort === "recommended");
  return (
    <details open={bare || open} className={bare ? "group [&>summary]:hidden" : "group card"}>
      <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium">
        <span>
          검색 조건{active > 0 && <span className="ml-1 text-blue-700 dark:text-blue-300">({active}개 적용)</span>}
        </span>
        <span className="text-zinc-500 group-open:hidden">펼치기</span>
        <span className="hidden text-zinc-500 group-open:inline">접기</span>
      </summary>
    <AutoApplyForm id={bare ? "search-form" : "search-form-mobile"} className={wide ? "grid grid-cols-1 items-start gap-y-2.5 [&_:is(label,button).rounded-full]:min-h-7 [&_:is(label,button).rounded-full]:px-2.5 [&_:is(label,button).rounded-full]:py-0.5 [&_:is(label,button).rounded-full]:text-xs [&_div.flex-wrap]:gap-1 [&_span.bg-soft]:min-h-7 [&_span.bg-soft]:py-0.5" : `flex flex-col gap-3.5 [&_:is(label,button).rounded-full]:min-h-9 [&_:is(label,button).rounded-full]:px-3 [&_:is(label,button).rounded-full]:py-1.5 [&_div.flex-wrap]:gap-1.5 ${bare ? "" : "border-t border-zinc-200 p-4 dark:border-zinc-800"}`}>
      {categories.length > 0 && (
        <Row label="업종" wide={wide} note="업종을 고르면 그 업종에 맞는 점수로 추천순을 보여 드려요.">
          <div className="flex flex-wrap gap-2">
            {[{ id: 0, name: "선택 안 함" }, ...categories].map((category) => (
              <label key={category.id} className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line px-3.5 py-2 text-sm transition-colors hover:bg-soft has-[:checked]:border-accent/30 has-[:checked]:bg-accent-soft has-[:checked]:text-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent">
                <input
                  type="radio"
                  name="category_id"
                  value={category.id === 0 ? "" : category.id}
                  defaultChecked={(filters.category_id ?? 0) === category.id}
                  className="sr-only"
                />
                {category.name}
              </label>
            ))}
          </div>
        </Row>
      )}

      <Row label="지역" wide={wide}>
        <RegionList areas={Object.keys(areas)} selected={filters.gu} />
        <details className="mt-2 text-sm" open={filters.dong.length > 0}>
          <summary className="cursor-pointer text-xs text-muted">동 고르기 ▾</summary>
          <div className="mt-2 flex max-h-56 flex-col gap-3 overflow-y-auto rounded-xl border border-line p-3">
            {Object.entries(areas).map(([gu, dongs]) => (
              <div key={gu}>
                <p className="mb-1 text-xs font-medium">{gu}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {dongs.map((dong) => (
                    <label key={`${gu}-${dong}`} className="flex items-center gap-1">
                      <input type="checkbox" name="dong" value={dong} defaultChecked={filters.dong.includes(dong)} />
                      {dong}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      </Row>

      <Row label="월세+관리비" wide={wide} note="관리비가 안 적힌 매물은 0으로 계산해요.">
        <MoneyField name="rent_max" kind="rent" value={filters.rent_max} />
      </Row>
      <Row label="보증금" wide={wide}>
        <MoneyField name="deposit_max" kind="deposit" value={filters.deposit_max} />
      </Row>

      <Row label="넓이" wide={wide}>
        <AreaButtons min={filters.area_min} max={filters.area_max} />
      </Row>

      <Row label="층" wide={wide}>
        <div className="flex flex-wrap gap-2">
          {FLOOR_OPTIONS.map((option) => (
            <label key={option.key} className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line px-3.5 py-2 text-sm transition-colors hover:bg-soft has-[:checked]:border-accent/30 has-[:checked]:bg-accent-soft has-[:checked]:text-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent">
              <input type="checkbox" name="floors" value={option.key} defaultChecked={filters.floors.includes(option.key)} className="sr-only" />
              {option.label}
            </label>
          ))}
        </div>
      </Row>

      <Row label="정렬" wide={wide}>
        <select name="sort" defaultValue={sort} disabled={!canSort} className={`${inputClass} max-w-56`}>
          {SORTS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
        {!canSort && <span className="ml-2 text-xs text-muted">정렬은 로그인하면 바꿀 수 있어요.</span>}
      </Row>

      {categories.length === 0 && (
        <p className="text-xs text-faint">ⓘ 업종 선택과 ‘무엇을 중요하게 볼지’는 점수 기준이 정해지면 열려요.</p>
      )}

      {!bare && (
        <>
          <div className="flex gap-2">
            <SearchSubmitButton formId="search-form-mobile" className="flex-1 rounded-full bg-brand px-5 py-3 text-sm font-medium text-brand-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              추천 받기
            </SearchSubmitButton>
            <Link href="/" className="rounded-full border border-line px-4 py-2.5 text-sm">
              초기화
            </Link>
          </div>
          {prefHref && (
            <Link href={prefHref} className="text-center text-sm underline">
              내 선호 조건으로 검색
            </Link>
          )}
        </>
      )}
    </AutoApplyForm>
    </details>
  );
}

function pageLink(params: Record<string, string | string[] | undefined>, offset: number) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "offset" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) if (item !== "") query.append(key, item);
  }
  if (offset > 0) query.set("offset", String(offset));
  const text = query.toString();
  return text ? `/?${text}` : "/";
}

// 01 문서 기준값 listing.stale_days(30일)와 같게 맞춘다.
const STALE_DAYS = 30;

function buildPins(items: ListingCard[], points: { id: string; lat: number; lng: number }[], offset: number, categoryId?: number): MapPin[] {
  const byId = new Map(points.map((point) => [point.id, point]));
  return items.flatMap((card, index) => {
    const point = byId.get(card.id);
    if (!point) return [];
    const days = daysSince(card.confirmed_at);
    const floor = card.floor ? ` ${card.floor}` : "";
    return [
      {
        n: offset + index + 1,
        id: card.id,
        href: listingHref(card.id, categoryId, card.detail_token),
        lat: point.lat,
        lng: point.lng,
        title: `${card.gu} ${card.dong}${floor}`,
        price: `보증금 ${won(card.deposit)} / 월세 ${won(card.rent)} (만원)`,
        info: `전용 ${card.area_m2 ?? "-"}㎡ · 관리비 ${card.maintenance_fee === null ? "미기재" : `${won(card.maintenance_fee)}만원`}`,
        freshness:
          days === null
            ? `중개사 확인일 없음 · ${date(card.checked_at)} 수집`
            : `중개사 확인 ${days}일 전${days > STALE_DAYS ? " · 오래된 정보" : ""}`,
        stale: days !== null && days > STALE_DAYS,
      },
    ];
  });
}

/** 로그인한 회원이면 회원 번호와 저장한 선호 조건을 돌려준다(비회원은 null). */
async function getMemberPrefs(): Promise<{ userId: string | undefined; prefs: Record<string, unknown> } | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return null;
  const { data: prefs } = await supabase.rpc("my_preferences");
  return { userId: auth.claims.sub, prefs: (prefs ?? {}) as Record<string, unknown> };
}

async function SearchSection({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  // 검색 결과는 요청할 때마다 만든다(로그인 확인에 현재 시각을 쓰기 때문).
  await connection();
  const params = await searchParams;
  const { filters, sort, offset } = parseSearchParams(params);
  // 서로 기다릴 필요가 없는 조회는 한꺼번에 보낸다(차례로 보내면 왕복 시간이 쌓여 화면이 늦게 뜬다).
  // 지도 좌표만 검색 결과(매물 번호)가 있어야 해서 그다음에 가져온다.
  const [result, areas, categories, savedState, member, aiStatus, { summary }] = await Promise.all([
    searchListings(filters, sort, offset),
    getAreas(),
    getCategories(),
    getSavedState(),
    getMemberPrefs(),
    getAiStatus(),
    getSearchSummary(filters),
  ]);
  const guest = result.tier === "guest";
  const points = result.items.length > 0 ? await getMapPoints(result.items.map((card) => card.id), guest) : [];
  const pins = points ? buildPins(result.items, points, result.offset, filters.category_id) : null;
  // 회원이 선호 조건을 저장해 뒀으면 "내 선호 조건으로 검색" 링크를 만든다.
  let prefHref: string | undefined;
  let tutorialUserId: string | undefined;
  if (!guest && member) {
    tutorialUserId = member.userId;
    const saved = member.prefs;
    const query = new URLSearchParams();
    const savedCategory = categories.find((category) => category.name === saved.category);
    if (savedCategory) query.set("category_id", String(savedCategory.id));
    for (const gu of Array.isArray(saved.gu) ? saved.gu : []) query.append("gu", String(gu));
    for (const key of ["rent_max", "deposit_max", "area_min", "area_max"]) {
      if (typeof saved[key] === "number") query.set(key, String(saved[key]));
    }
    if (query.size > 0) prefHref = `/?${query.toString()}`;
  }
  const searchString = (() => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === "offset" || value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) if (item !== "") query.append(key, item);
    }
    return query.toString();
  })();
  const headingLine = conditionLine(filters);
  const formProps = { areas, categories, filters, sort: result.sort ?? sort, canSort: !guest, prefHref };

  return (
    <SavedProvider state={savedState}>
    <PanelLayout withLeft={false}>
      <div className="flex flex-col gap-4 lg:hidden">
        <SearchForm key={searchString} {...formProps} />
      </div>

      <Slot side="center">
      <div className="relative flex min-h-0 min-w-0 flex-col lg:h-full">
      <ConditionBar
        summary={headingLine}
        defaultOpen={false}
        actions={
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <Link href="/" className="text-xs underline">초기화</Link>
            {prefHref && <Link href={prefHref} className="text-xs underline">내 선호 조건</Link>}
            <SearchSubmitButton formId="search-form" className="min-w-40 rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              이 조건으로 추천 받기
            </SearchSubmitButton>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <SearchForm key={searchString} {...formProps} alwaysOpen bare wide />
          <PrefNote />
        </div>
      </ConditionBar>

      <RecommendTransition>
      <Panel
        title="추천"
        className="lg:min-h-0 lg:flex-1"
        bodyClassName="flex flex-col !p-0 lg:overflow-hidden"
        header={<></>}
      >
      {result.error ? (
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800 lg:pt-20 dark:bg-red-950 dark:text-red-200">
          매물을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : result.rate_limited ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 lg:pt-20 dark:bg-amber-950 dark:text-amber-200">
          <p>짧은 시간에 검색이 많아 잠시 멈췄습니다. 1시간 뒤에 다시 시도하거나 로그인해 주세요.</p>
          <Link href="/login" className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-white">
            로그인하기
          </Link>
        </div>
      ) : (
        <>

          {result.items.length === 0 ? (
            <p className="rounded-lg bg-zinc-50 p-6 text-center text-sm text-zinc-600 lg:pt-20 dark:bg-zinc-900 dark:text-zinc-400">
              조건에 맞는 매물이 없습니다. 지역을 넓히거나 금액 조건을 조금 올려 보세요.
            </p>
          ) : (
            <section aria-label="검색 결과" className="flex min-h-0 shrink-0 flex-col gap-3 lg:flex-1 lg:flex-row">
              <div className="flex min-h-0 min-w-0 flex-col lg:flex-1">
                {pins === null ? (
                  <p className="rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600 lg:pt-20 dark:bg-zinc-900 dark:text-zinc-400">
                    지도를 불러오지 못했습니다. 오른쪽 목록에서 매물을 볼 수 있어요.
                  </p>
                ) : (
                  <ListingMap pins={pins} missing={result.items.length - pins.length} fill />
                )}
              </div>

              <div className="flex min-h-0 flex-col gap-3 lg:w-[380px] lg:shrink-0 lg:overflow-y-auto lg:pr-1">
                {summary && <RecommendationSummary key={searchString} summary={summary}>
                  {summary.total > 0 && <SummaryChips search={searchString} guest={guest} remaining={aiStatus.remaining} />}
                </RecommendationSummary>}
                <p className="shrink-0 text-xs text-muted">{result.has_scores ? "ⓘ 건물 용도 정보가 없어 점수에 넣지 않았어요. 입점 가능 여부는 구청 확인이 필요해요." : "업종을 고르면 그 업종의 추천 점수 순으로 보여 드려요."}</p>
                <p className="text-xs text-muted">순위를 누르면 자세한 정보 창이 열려요.</p>
                <RankList items={result.items} offset={result.offset} showScore={!guest} categoryId={filters.category_id} />

                {guest && (result.total ?? 0) > result.items.length && (
                  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-zinc-300 p-4 text-center dark:border-zinc-700">
                    <p className="text-sm font-medium">
                      나머지 {((result.total ?? 0) - result.items.length).toLocaleString("ko-KR")}곳은 로그인하면 볼 수 있어요
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">로그인하면 정렬, 전체 지도, 담기, 비교, 점수 근거도 쓸 수 있어요. 가입은 무료예요.</p>
                    <Link href="/login" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
                      무료로 로그인하기
                    </Link>
                  </div>
                )}

                {!guest && (result.total ?? 0) > result.page_size && (
                  <nav aria-label="쪽 이동" className="flex items-center justify-between text-sm">
                    {result.offset > 0 ? (
                      <Link href={pageLink(params, Math.max(result.offset - result.page_size, 0))} className="underline">← 이전</Link>
                    ) : (
                      <span />
                    )}
                    <span className="text-xs text-zinc-500">
                      {result.offset + 1}–{Math.min(result.offset + result.page_size, result.total ?? 0)} / {(result.total ?? 0).toLocaleString("ko-KR")}
                    </span>
                    {result.offset + result.page_size < (result.total ?? 0) ? (
                      <Link href={pageLink(params, result.offset + result.page_size)} className="underline">다음 →</Link>
                    ) : (
                      <span />
                    )}
                  </nav>
                )}
                <p className="text-[11px] leading-relaxed text-faint">
                  매물 정보는 네이버 부동산에 중개사가 올린 내용을 수집한 것으로, 실제와 다를 수 있어요. 공실 여부와 조건은 계약 전에 원문과 현장에서 꼭 확인하세요. AI 추천은 참고용이며, 계약 전 등기부등본·건축물대장도 꼭 확인해 주세요.
                </p>
                <p className="flex flex-wrap gap-3 text-[11px] text-faint">
                  <span>네이버 부동산 실제 매물 · 3일마다 갱신 예정</span>
                  <Link href="/terms" className="underline">이용약관</Link>
                  <Link href="/privacy" className="font-medium underline">개인정보 처리방침</Link>
                  <Link href="/report" className="underline">문제 신고</Link>
                </p>
              </div>
            </section>
          )}

        </>
      )}
      </Panel>
      </RecommendTransition>
      </div>
      </Slot>
      <Slot side="right" label="스튜디오">
      <Panel title="스튜디오" label="담기·비교 스튜디오">
        <SavedStudio candidates={result.items.map((card) => ({ id: card.id, title: card.building_name || `${card.gu} ${card.dong}`, place: `${card.gu} ${card.dong}${card.floor ? ` ${card.floor}` : ""}`, rent: card.rent, fee: card.maintenance_fee }))} />
      </Panel>
      </Slot>
    </PanelLayout>
    {tutorialUserId && categories.length > 0 && <SearchTutorial userId={tutorialUserId} />}
    </SavedProvider>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <JjiksVisibilityProvider>
    <main data-fullscreen className="flex w-full flex-1 flex-col gap-2 px-2 py-1 lg:h-dvh lg:flex-none lg:overflow-hidden">
      <header className="-mx-2 -mt-1 flex min-h-14 shrink-0 flex-wrap items-center justify-start gap-x-6 gap-y-2 border-b border-line bg-panel px-5 py-2">
        <div className="flex shrink-0 items-center gap-3 [&>a]:gap-2 [&>a>span:first-child]:size-9 [&>a>span:last-child]:font-semibold"><SiteLogo /><span className="text-xs text-muted">대구 공실 AI 추천</span></div>
        <MainNavigation />
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 [&_button]:min-h-8 [&_button]:py-1">
          <JjiksRestoreButton />
          <Suspense fallback={null}>
            <UserStatus />
          </Suspense>
        </div>
      </header>

      <div className="min-h-0 flex-1">
        <Suspense fallback={<RecommendLoading />}>
          <SearchSection searchParams={props.searchParams} />
        </Suspense>
      </div>
      <GongsilChat />
    </main>
    </JjiksVisibilityProvider>
  );
}
