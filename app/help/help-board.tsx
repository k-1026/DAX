"use client";
// 고객센터 검색창 + 추천 키워드 + 분류 탭 + 질문 목록 (화면 안에서만 도는 작은 기능). 질문을 누르면 답이 펼쳐진다.
import Link from "next/link";
import { useState } from "react";
import { FAQ, FAQ_CATEGORIES, KEYWORDS } from "./faq";

const TOP = "질문 TOP";

export function HelpBoard() {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<string>(TOP);

  const q = query.trim();
  const shown = q
    ? FAQ.filter((item) => `${item.q} ${item.a} ${item.tags.join(" ")}`.includes(q))
    : FAQ.filter((item) => (tab === TOP ? item.top : item.category === tab));

  function pickKeyword(word: string) {
    setQuery(word);
    document.getElementById("faq")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      <section className="flex flex-col items-center px-6 pt-20 pb-16 text-center">
        <h1 className="text-[40px] leading-tight font-semibold tracking-tight">무엇을 도와드릴까요?</h1>
        <div className="relative mt-8 w-full max-w-[560px]">
          <span aria-hidden="true" className="absolute top-1/2 left-5 -translate-y-1/2 text-lg text-faint">
            ⌕
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="궁금한 점을 검색해 보세요."
            aria-label="궁금한 점 검색"
            className="w-full rounded-2xl border border-line bg-panel py-4 pr-5 pl-12 text-base placeholder:text-faint focus:border-accent focus:outline-none"
          />
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {KEYWORDS.map((word) => (
            <button
              key={word}
              type="button"
              onClick={() => pickKeyword(word)}
              className="rounded-lg bg-soft px-3 py-1.5 text-sm text-muted hover:bg-line hover:text-ink"
            >
              {word}
            </button>
          ))}
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-title" className="mx-auto w-full max-w-[880px] scroll-mt-6 px-6 pb-20">
        <h2 id="faq-title" className="text-[28px] font-semibold tracking-tight">
          {q ? `'${q}' 검색 결과` : "자주 묻는 질문"}
        </h2>

        {q ? (
          <button type="button" onClick={() => setQuery("")} className="mt-5 text-sm text-muted hover:text-ink">
            ‹ 검색 지우고 전체 질문 보기
          </button>
        ) : (
          <div role="tablist" aria-label="질문 분류" className="mt-5 flex flex-wrap gap-2">
            {[TOP, ...FAQ_CATEGORIES].map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === name}
                onClick={() => setTab(name)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${
                  tab === name ? "bg-brand text-brand-ink" : "bg-soft text-muted hover:text-ink"
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        )}

        <ul className="mt-6 border-t border-line">
          {shown.length === 0 && (
            <li className="py-12 text-center text-sm text-muted">
              찾는 질문이 없어요. 아래 메일 문의나 문제 신고를 이용해 주세요.
            </li>
          )}
          {shown.map((item) => (
            <li key={item.q} className="border-b border-line">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-4 py-5 hover:text-accent [&::-webkit-details-marker]:hidden">
                  <span className="w-20 shrink-0 text-sm text-faint">{item.category}</span>
                  <span className="flex-1 text-[17px] font-medium">{item.q}</span>
                  <span aria-hidden="true" className="text-faint transition-transform group-open:rotate-180">
                    ⌄
                  </span>
                </summary>
                <div className="mb-5 ml-24 rounded-xl bg-soft px-5 py-4 text-[15px] leading-[1.85] text-muted">
                  <p>{item.a}</p>
                  {item.link && (
                    <Link href={item.link.href} className="mt-2 inline-block text-sm font-medium text-accent hover:underline">
                      {item.link.label} ›
                    </Link>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
