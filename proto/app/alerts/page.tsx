// 알림함: 매주 월요일에 쌓이는 매물 소식(내 조건 새 매물, 담은 매물 변경·거래 완료)을 보여 준다.
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SiteLogo } from "@/app/_components/site-logo";
import { won } from "@/app/_components/listing-card";
import { changedFieldNames } from "@/lib/alerts/changed-fields";
import { createClient } from "@/lib/supabase/server";
import { markAllRead } from "./actions";

export const metadata: Metadata = { title: "알림함 | DːON" };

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
type Notification = {
  id: string;
  week_start: string;
  read_at: string | null;
  payload: { new: Item[]; new_total: number; changed: Item[]; sold: Item[] };
};

const FIELD_LABELS: Record<string, string> = { rent: "월세", deposit: "보증금", status: "상태", area_m2: "넓이", floor: "층" };

const toNumber = (value: unknown) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function weekLabel(weekStart: string) {
  const day = new Date(`${weekStart}T00:00:00+09:00`);
  return day.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

function ListingLine({ item, note }: { item: Item; note?: string }) {
  const d = item.data ?? {};
  const place = [d.gu, d.dong, d.floor].filter(Boolean).join(" · ");
  return (
    <li>
      <Link href={`/listings/${item.listing_id}`} className="flex flex-col gap-0.5 rounded-lg px-3 py-2 hover:bg-soft">
        <span className="text-sm font-medium">{place || "매물"}</span>
        <span className="text-xs text-muted">
          보증금 {won(toNumber(d.deposit))}만원 · 월세 {won(toNumber(d.rent))}만원
          {note ? ` · ${note}` : ""}
        </span>
      </Link>
    </li>
  );
}

function Group({ title, items, render }: { title: string; items: Item[]; render?: (item: Item) => string | undefined }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="flex flex-col">
        {items.map((item) => (
          <ListingLine key={item.listing_id} item={item} note={render?.(item)} />
        ))}
      </ul>
    </div>
  );
}

async function AlertsContent() {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) redirect("/login");

  const { data } = await supabase.rpc("my_notifications", { p_limit: 20 });
  const result = (data ?? { ok: false, unread: 0, items: [] }) as { ok: boolean; unread: number; items: Notification[] };
  const items = result.items ?? [];

  if (items.length === 0) {
    return (
      <section className="card flex flex-col gap-2 p-5 text-sm">
        <p>아직 받은 알림이 없어요.</p>
        <p className="text-muted">
          매주 월요일에 지난 한 주의 소식을 모아 드려요. 마이페이지에서 선호 조건을 저장하거나 매물을 담아 두면 알림을 받을 수 있어요.
        </p>
        <Link href="/mypage" className="self-start underline">마이페이지에서 조건 저장하기</Link>
      </section>
    );
  }

  return (
    <>
      {result.unread > 0 && (
        <form action={markAllRead} className="self-end">
          <button type="submit" className="rounded-full border border-line bg-panel px-3.5 py-1.5 text-sm hover:bg-soft">
            모두 읽음으로 표시
          </button>
        </form>
      )}
      {items.map((n) => {
        const p = n.payload;
        const extra = p.new_total - p.new.length;
        return (
          <section key={n.id} className="card flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-medium">📬 {weekLabel(n.week_start)} 주간 소식</h2>
              {!n.read_at && <span className="rounded-full bg-brand px-2 py-0.5 text-xs text-brand-ink">새 알림</span>}
            </div>
            <ul className="flex flex-col gap-1 text-sm">
              {p.new_total > 0 && <li>· 내 조건에 맞는 새 매물 {p.new_total}건</li>}
              {p.changed.length > 0 && <li>· 담은 매물 {p.changed.length}건의 정보가 바뀌었어요</li>}
              {p.sold.length > 0 && <li>· 담은 매물 {p.sold.length}건이 거래 완료됐어요</li>}
            </ul>
            <Group title={extra > 0 ? `새 매물 (상위 ${p.new.length}건)` : "새 매물"} items={p.new} />
            {extra > 0 && (
              <Link href="/" className="text-xs underline">나머지 {extra}건은 첫 화면에서 보기</Link>
            )}
            <Group
              title="담은 매물 변경"
              items={p.changed}
              render={(item) => {
                const names = changedFieldNames(item.fields).map((f) => FIELD_LABELS[f] ?? f);
                return names.length > 0 ? `${names.join("·")} 변경` : "정보 변경";
              }}
            />
            <Group title="거래 완료된 담은 매물" items={p.sold} render={() => "거래 완료"} />
          </section>
        );
      })}
    </>
  );
}

export default function AlertsPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-10">
      <div className="flex items-center justify-between">
        <SiteLogo />
        <Link href="/" className="rounded-full border border-line bg-panel px-3.5 py-2 text-sm hover:bg-soft">
          처음으로
        </Link>
      </div>
      <h1 className="text-xl font-medium">🔔 알림함</h1>
      <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
        <AlertsContent />
      </Suspense>
    </main>
  );
}
