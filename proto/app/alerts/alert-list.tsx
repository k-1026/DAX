// 알림 한 주 묶음(주간 소식) 모양. 알림함 페이지(/alerts)와 🔔 작은 알림 창이 같이 쓴다.
import type React from "react";
import Link from "next/link";
import { won } from "@/app/_components/listing-card";
import { changedFieldNames } from "@/lib/alerts/changed-fields";

type ListingData = {
  gu?: string;
  dong?: string;
  floor?: string;
  deposit?: number | string | null;
  rent?: number | string | null;
  area_m2?: number | string | null;
};
// fields: DB의 changed_fields 그대로라 {"rent": {before, after}} 같은 객체로 온다(예전 모양인 배열도 받아 준다).
type Item = { listing_id: string; data: ListingData; fields?: Record<string, unknown> | string[] | null };
export type Notification = {
  id: string;
  week_start: string;
  read_at: string | null;
  payload: { new: Item[]; new_total: number; changed: Item[]; sold: Item[] };
};
export type NotificationsResult = { ok: boolean; unread: number; items: Notification[] };

// 바뀐 칸 이름(DB 영어 이름) → 화면에 보일 한국어 이름. 이름은 scripts/Aside_매물_올리기_안내.md의 칸 목록 기준.
const FIELD_LABELS: Record<string, string> = {
  rent: "월세",
  deposit: "보증금",
  maintenance_fee: "관리비",
  status: "상태",
  area_m2: "넓이",
  supply_area_m2: "공급 넓이",
  floor: "층",
  total_floors: "전체 층",
  gu: "구",
  dong: "동",
  jibun: "지번",
  address: "주소",
  lat: "위치",
  lng: "위치",
  building_name: "건물 이름",
  building_use_class: "건물 용도",
  approval_date: "사용 승인일",
  property_type: "매물 종류",
  subtype: "세부 종류",
  deal_type: "거래 방식",
  current_use: "현재 업종",
  recommended_use: "추천 업종",
  station_distance_m: "역까지 거리",
  bus_stop_distance_m: "버스 정류장까지 거리",
  features: "특징",
  confirmed_at: "확인 날짜",
  posted_at: "게시일",
  url: "원문 링크",
};

const toNumber = (value: unknown) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function weekLabel(weekStart: string) {
  const day = new Date(`${weekStart}T00:00:00+09:00`);
  return day.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

function changedNote(item: Item) {
  // 같은 한국어 이름(위도·경도 → 위치)은 한 번만, 표에 없는 영어 이름은 "기타 정보"로
  const names = [...new Set(changedFieldNames(item.fields).map((f) => FIELD_LABELS[f] ?? "기타 정보"))];
  return names.length > 0 ? `${names.join("·")} 변경` : "정보 변경";
}

// 작은 알림 창용 한 줄: 위치는 왼쪽, 금액은 오른쪽. 바뀐 점·거래 완료는 색 꼬리표로 아래에.
function CompactLine({ item, tag, tone }: { item: Item; tag?: string; tone?: "warn" | "bad" }) {
  const d = item.data ?? {};
  const place = [d.gu, d.dong, d.floor].filter(Boolean).join(" · ");
  const tagClass = tone === "bad" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn";
  return (
    <li>
      <Link href={`/listings/${item.listing_id}`} className="flex flex-col gap-1 rounded-lg px-2.5 py-2 hover:bg-soft">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-sm font-medium">{place || "매물"}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted">
            보증금 {won(toNumber(d.deposit))} / 월 {won(toNumber(d.rent))}만
          </span>
        </span>
        {tag && <span className={`self-start rounded-md px-1.5 py-0.5 text-[11px] leading-4 ${tagClass}`}>{tag}</span>}
      </Link>
    </li>
  );
}

// 묶음 제목: 옅은 바탕 띠 + 색 점 + 굵은 글씨로, 아래 매물 줄과 확실히 구분되게
const DOT = { accent: "bg-accent", warn: "bg-warn", bad: "bg-bad" } as const;
function CompactGroup({ title, count, tone, wide, children }: { title: string; count: number; tone: keyof typeof DOT; wide: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h3 className="flex items-center gap-2 rounded-lg bg-soft px-2.5 py-1.5 text-[13px] font-medium text-ink">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} />
        <span className="flex-1">{title}</span>
        <span className="text-xs text-muted">{count.toLocaleString()}곳</span>
      </h3>
      <ul
        className={
          wide
            ? "grid grid-cols-2 gap-x-8 pl-2 [&>li]:border-b [&>li]:border-line"
            : "flex flex-col divide-y divide-line pl-2"
        }
      >
        {children}
      </ul>
    </div>
  );
}

// 한 주 소식. compact(🔔 작은 창)는 새 매물 3곳만 한 줄씩, 알림함 페이지는 5곳까지 매물을 두 칸으로.
function Groups({ n, compact }: { n: Notification; compact: boolean }) {
  const p = n.payload;
  const shown = compact ? p.new.slice(0, 3) : p.new;
  const more = p.new_total - shown.length;
  return (
    <>
      {shown.length > 0 && (
        <CompactGroup title="내 조건 새 매물" count={p.new_total} tone="accent" wide={!compact}>
          {shown.map((item) => (
            <CompactLine key={item.listing_id} item={item} />
          ))}
          {more > 0 && (
            <li className="col-span-full border-b-0!">
              <Link href="/" className="block px-2.5 py-1 text-xs text-accent hover:underline">
                새 매물 {more.toLocaleString()}곳 더 보기 ›
              </Link>
            </li>
          )}
        </CompactGroup>
      )}
      {p.changed.length > 0 && (
        <CompactGroup title="담은 매물 정보 변경" count={p.changed.length} tone="warn" wide={!compact}>
          {p.changed.map((item) => (
            <CompactLine key={item.listing_id} item={item} tag={changedNote(item)} tone="warn" />
          ))}
        </CompactGroup>
      )}
      {p.sold.length > 0 && (
        <CompactGroup title="담은 매물 거래 완료" count={p.sold.length} tone="bad" wide={!compact}>
          {p.sold.map((item) => (
            <CompactLine key={item.listing_id} item={item} tag="거래 완료" tone="bad" />
          ))}
        </CompactGroup>
      )}
    </>
  );
}

// 🔔 작은 창과 알림함 페이지가 같은 모양을 쓴다.
// 작은 창: 날짜 → 묶음을 세로로. 페이지(넓은 화면): 왼쪽에 날짜, 오른쪽에 묶음(매물은 두 칸).
export function NotificationCard({ n, compact = false }: { n: Notification; compact?: boolean }) {
  const badge = !n.read_at && (
    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">새 알림</span>
  );
  if (compact) {
    return (
      <section className="flex flex-col gap-3 py-3.5">
        <div className="flex items-center justify-between gap-3 px-2.5">
          <h2 className="text-sm font-medium">{weekLabel(n.week_start)} 주간 소식</h2>
          {badge}
        </div>
        <Groups n={n} compact />
      </section>
    );
  }
  return (
    <section className="grid gap-4 py-7 md:grid-cols-[170px_1fr] md:gap-10">
      <div className="flex items-center gap-2 md:flex-col md:items-start">
        <h2 className="text-base font-medium">{weekLabel(n.week_start)}</h2>
        <span className="text-sm text-muted">주간 소식</span>
        {badge}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <Groups n={n} compact={false} />
      </div>
    </section>
  );
}
