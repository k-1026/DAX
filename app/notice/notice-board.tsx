"use client";
// 공지 목록 + 분류 고르기 + 제목 찾기 (화면 안에서만 도는 작은 기능). 글을 누르면 /notice/[id] 상세로 간다.
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

export type BoardItem = { id: number; category: string; title: string; date: string; important?: boolean };

const NEW_DAYS = 7;
const openedAt = Date.now();
const noSubscribe = () => () => {};

export function NoticeBoard({ items, categories }: { items: BoardItem[]; categories: string[] }) {
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  // NEW 표시는 보는 사람의 날짜 기준. 서버에서 그릴 때는 표시하지 않고, 브라우저에서만 계산한다
  const today = useSyncExternalStore(noSubscribe, () => openedAt, () => null);

  const q = query.trim();
  const shown = items.filter((item) => (!category || item.category === category) && (!q || item.title.includes(q)));
  const isNew = (date: string) =>
    today !== null && today - new Date(`${date.replaceAll(".", "-")}T00:00:00+09:00`).getTime() < NEW_DAYS * 24 * 60 * 60 * 1000;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          aria-label="분류"
          className="rounded-xl border border-line bg-panel px-3 py-2.5 text-sm"
        >
          <option value="">전체 분류</option>
          {categories.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="공지 제목으로 찾기"
          aria-label="공지 제목으로 찾기"
          className="min-w-52 flex-1 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm placeholder:text-faint"
        />
      </div>

      <p className="text-sm text-muted">
        전체 <span className="font-medium text-ink">{shown.length}</span>건
      </p>

      <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
        {shown.length === 0 && <li className="px-6 py-12 text-center text-sm text-muted">찾는 공지가 없어요.</li>}
        {shown.map((item) => (
          <li key={item.id} className="border-b border-line last:border-b-0">
            <Link
              href={`/notice/${item.id}`}
              className={`flex items-center gap-4 px-6 py-5 hover:bg-soft ${item.important ? "bg-accent-soft/40" : ""}`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 text-[15px] font-medium">
                  {item.important && <span className="rounded-md bg-bad-soft px-2 py-px text-xs font-medium text-bad">중요</span>}
                  <span className="font-normal text-muted">[{item.category}]</span>
                  {item.title}
                  {isNew(item.date) && (
                    <span className="rounded-full bg-accent px-1.5 text-[11px] font-medium text-brand-ink" aria-label="새 글">
                      N
                    </span>
                  )}
                </span>
                <span className="text-xs text-faint">{item.date}</span>
              </span>
              <span className="shrink-0 text-sm text-faint">더보기 ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
