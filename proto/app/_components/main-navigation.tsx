"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {OPEN_TOUR_CONDITIONS} from "./search-tutorial";

// 회사소개(/about)·공지사항(/notice)·고객센터(/help, 문제 신고는 그 안의 버튼)는 각자 페이지로 연결한다.
export function MainNavigation() {
  const pathname = usePathname();
  const onHome = pathname === "/" || pathname.startsWith("/listings/");
  const pages = [
    { href: "/pricing", label: "요금제" },
    { href: "/about", label: "회사소개" },
    { href: "/notice", label: "공지사항" },
    { href: "/help", label: "고객센터" },
  ];
  const item = "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const itemClass = (active:boolean) => `${item} ${active ? "bg-accent text-panel" : "text-muted hover:bg-soft hover:text-accent"}`;
  function findSpace() {
    window.dispatchEvent(new Event(OPEN_TOUR_CONDITIONS));
    const mobile = document.getElementById("search-form-mobile")?.closest("details");
    if (mobile) mobile.open = true;
    const desktop = window.matchMedia("(min-width:1024px)").matches;
    document.querySelector(desktop ? 'section[aria-label="검색 조건"]' : '#search-form-mobile')?.scrollIntoView({block:"nearest",behavior:"smooth"});
  }
  return (
    <nav aria-label="메인 메뉴" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
      <Link href="/intro" className={itemClass(pathname === "/intro")} title="소개 첫 화면으로 돌아가기">첫 화면</Link>
      {onHome ? <button type="button" onClick={findSpace} aria-pressed="true" className={itemClass(true)}>공실 찾기</button> : <Link href="/" className={itemClass(false)}>공실 찾기</Link>}
      {pages.map(page => {
        const active = pathname === page.href || pathname.startsWith(`${page.href}/`);
        return <Link key={page.href} href={page.href} aria-current={active ? "page" : undefined} className={itemClass(active)}>{page.label}</Link>;
      })}
    </nav>
  );
}
