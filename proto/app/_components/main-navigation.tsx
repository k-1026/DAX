"use client";
import Link from "next/link";
import {useState} from "react";
import {OPEN_TOUR_CONDITIONS} from "./search-tutorial";

// 회사소개(/about)·공지사항(/notice)·고객센터(/help, 문제 신고는 그 안의 버튼)는 각자 페이지로 연결한다.
export function MainNavigation() {
  const [active,setActive] = useState("공실 찾기");
  const item = "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const itemClass = (name:string) => `${item} ${active === name ? "bg-accent text-panel" : "text-muted hover:bg-soft hover:text-accent"}`;
  function findSpace() {
    setActive("공실 찾기");
    window.dispatchEvent(new Event(OPEN_TOUR_CONDITIONS));
    const mobile = document.getElementById("search-form-mobile")?.closest("details");
    if (mobile) mobile.open = true;
    const desktop = window.matchMedia("(min-width:1024px)").matches;
    document.querySelector(desktop ? 'section[aria-label="검색 조건"]' : '#search-form-mobile')?.scrollIntoView({block:"nearest",behavior:"smooth"});
  }
  return (
    <nav aria-label="메인 메뉴" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
      <button type="button" onClick={findSpace} aria-pressed={active === "공실 찾기"} className={itemClass("공실 찾기")}>공실 찾기</button>
      <Link href="/pricing" onClick={()=>setActive("요금제")} className={itemClass("요금제")}>요금제</Link>
      <Link href="/about" onClick={()=>setActive("회사소개")} className={itemClass("회사소개")}>회사소개</Link>
      <Link href="/notice" onClick={()=>setActive("공지사항")} className={itemClass("공지사항")}>공지사항</Link>
      <Link href="/help" onClick={()=>setActive("고객센터")} className={itemClass("고객센터")}>고객센터</Link>
    </nav>
  );
}
