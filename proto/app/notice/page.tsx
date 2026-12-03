// 공지사항 목록 (로그인 없이 볼 수 있다). 시안: 디자인2 공지사항2.html (카카오 고객센터 공지 참고)
// 글은 notices.tsx 목록에서 꺼내 쓴다(DB 없음). 분류 고르기·제목 찾기는 notice-board.tsx(화면 안 작은 기능).
import type { Metadata } from "next";
import Link from "next/link";
import { NoticeBoard } from "./notice-board";
import { CATEGORIES, formatNoticeDate, sortedNotices } from "./notices";

export const metadata: Metadata = { title: "공지사항 | DːON" };

export default function NoticePage() {
  const items = sortedNotices().map(({ id, category, title, date, important }) => ({
    id,
    category,
    title,
    important,
    date: formatNoticeDate(date),
  }));

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-1 flex-col gap-5 px-6 pt-12 pb-16">
      <div className="pb-4 text-center">
        <h1 className="text-[40px] leading-tight font-semibold tracking-tight">공지사항</h1>
        <p className="mt-2 text-lg text-muted">DːON에서 알려 드려요.</p>
      </div>

      <NoticeBoard items={items} categories={CATEGORIES} />

      <p className="text-center text-sm text-muted">
        찾는 내용이 없나요?{" "}
        <Link href="/help" className="text-accent underline underline-offset-2">
          고객센터
        </Link>
        에서 자주 묻는 질문을 확인해 보세요.
      </p>
    </main>
  );
}
