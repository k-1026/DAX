// 고객센터 (로그인 없이 볼 수 있다). 참고: 토스 고객센터(support.toss.im) — 가운데 "무엇을 도와드릴까요?" 검색,
// 추천 키워드, 질문 TOP·분류 탭, 아래 연락 칸(메일 문의·문제 신고). 질문은 faq.ts 목록(DB 없음), 검색·탭은 help-board.tsx(화면 안 작은 기능).
import type { Metadata } from "next";
import Link from "next/link";
import { HelpBoard } from "./help-board";

export const metadata: Metadata = { title: "고객센터 | DːON" };

const CONTACT_EMAIL = "don.service.team@gmail.com";

const REPORTS = [
  { kind: "listing_error", label: "매물 정보가 실제와 달라요" },
  { kind: "payment", label: "결제 오류" },
  { kind: "outage", label: "사이트 오류·접속 장애" },
  { kind: "privacy", label: "개인정보 문제" },
];

export default function HelpPage() {
  return (
    <main className="flex w-full flex-1 flex-col">
      <HelpBoard />

      <section className="bg-soft">
        <div className="mx-auto grid w-full max-w-[880px] gap-12 px-6 py-16 lg:grid-cols-2">
          <div className="flex flex-col">
            <h2 className="text-[28px] leading-snug font-semibold tracking-tight">
              문제가 아직 해결되지 않았다면
              <br />
              메일로 물어보세요
            </h2>
            <p className="mt-6 text-sm text-muted">확인한 뒤 메일로 답해 드려요.</p>
            <div className="mt-3 flex flex-1 flex-col rounded-xl bg-panel px-5 py-4">
              <p className="text-sm text-muted">문의 메일</p>
              <p className="mt-1 text-lg font-medium text-ink">{CONTACT_EMAIL}</p>
              <p className="mt-3 text-sm text-muted">함께 적어 주시면 더 빨리 확인할 수 있어요.</p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-muted">
                <li>가입한 메일 주소</li>
                <li>문제가 생긴 화면이나 매물 주소</li>
                <li>화면 캡처</li>
              </ul>
              <div className="mt-auto pt-4">
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-medium text-brand-ink hover:opacity-90"
                >
                  메일 쓰기
                </a>
              </div>
            </div>
          </div>

          <div className="flex flex-col">
            <h2 className="text-[28px] leading-snug font-semibold tracking-tight">
              이상한 매물이나
              <br />
              오류를 발견했나요?
            </h2>
            <p className="mt-6 text-sm text-muted">로그인하지 않아도 신고할 수 있어요.</p>
            <ul className="mt-3 flex flex-1 flex-col justify-between gap-2">
              {REPORTS.map((report) => (
                <li key={report.kind}>
                  <Link
                    href={`/report?kind=${report.kind}`}
                    className="flex items-center justify-between rounded-xl bg-panel px-5 py-3.5 text-[15px] hover:text-accent"
                  >
                    {report.label}
                    <span aria-hidden="true" className="text-faint">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
