// 공지 상세 화면: 제목·분류·날짜 + 본문 + 이전글/다음글 + 목록으로
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NOTICES, formatNoticeDate, type Notice } from "../notices";

type Props = { params: Promise<{ id: string }> };

function findNotice(id: string) {
  return NOTICES.find((notice) => String(notice.id) === id);
}

export function generateStaticParams() {
  return NOTICES.map((notice) => ({ id: String(notice.id) }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const notice = findNotice((await params).id);
  return { title: notice ? `${notice.title} | 공지사항 | DːON` : "공지사항 | DːON" };
}

function NavRow({ label, notice, empty }: { label: string; notice?: Notice; empty: string }) {
  const inner = (
    <>
      <span className="w-14 shrink-0 text-faint">{label}</span>
      <span className={notice ? "" : "text-faint"}>{notice ? notice.title : empty}</span>
    </>
  );
  return notice ? (
    <Link href={`/notice/${notice.id}`} className="flex gap-4 border-b border-line px-6 py-4 text-sm last:border-b-0 hover:bg-soft">
      {inner}
    </Link>
  ) : (
    <p className="flex gap-4 border-b border-line px-6 py-4 text-sm last:border-b-0">{inner}</p>
  );
}

// 주소(params)를 읽는 부분은 Suspense 안에서 (다른 상세 페이지 listings/[id]와 같은 방식)
export default function NoticeDetailPage({ params }: Props) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-[880px] flex-1 px-6 pt-12 text-sm text-muted">공지를 불러오는 중…</main>}>
      <NoticeDetail params={params} />
    </Suspense>
  );
}

async function NoticeDetail({ params }: Props) {
  const notice = findNotice((await params).id);
  if (!notice) notFound();

  // 이전글 = 더 오래된 글(id가 작은 쪽), 다음글 = 더 최근 글
  const prev = NOTICES.filter((n) => n.id < notice.id).sort((a, b) => b.id - a.id)[0];
  const next = NOTICES.filter((n) => n.id > notice.id).sort((a, b) => a.id - b.id)[0];

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-1 flex-col gap-4 px-6 pt-12 pb-16">
      <Link href="/notice" className="w-fit text-sm text-muted hover:text-ink">
        ‹ 공지사항 목록
      </Link>

      <article className="overflow-hidden rounded-2xl border border-line bg-panel">
        <header className="flex flex-col gap-2 border-b border-line px-8 py-7">
          <p className="flex gap-1.5">
            {notice.important && <span className="rounded-md bg-bad-soft px-2 py-px text-xs font-medium text-bad">중요</span>}
            <span className="rounded-md bg-soft px-2 py-px text-xs font-medium text-muted">{notice.category}</span>
          </p>
          <h1 className="text-[22px] font-medium tracking-tight">{notice.title}</h1>
          <p className="text-xs text-faint">{formatNoticeDate(notice.date)}</p>
        </header>
        <div className="flex flex-col gap-3.5 px-8 py-8 text-[15px] leading-[1.9] text-muted">{notice.body}</div>
      </article>

      <nav aria-label="이전글 다음글" className="overflow-hidden rounded-2xl border border-line bg-panel">
        <NavRow label="이전글" notice={prev} empty="이전 글이 없어요" />
        <NavRow label="다음글" notice={next} empty="다음 글이 없어요" />
      </nav>

      <div className="flex justify-center">
        <Link href="/notice" className="rounded-full border border-line bg-panel px-5 py-2 text-sm font-medium hover:bg-soft">
          목록으로
        </Link>
      </div>
    </main>
  );
}
