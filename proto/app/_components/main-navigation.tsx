"use client";
import Link from "next/link";
import {useRef,useState} from "react";
import {OPEN_TOUR_CONDITIONS} from "./search-tutorial";

export function MainNavigation() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active,setActive] = useState("공실 찾기");
  const item = "inline-flex min-h-9 items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const itemClass = (name:string) => `${item} ${active === name ? "bg-accent text-panel" : "text-muted hover:bg-soft hover:text-accent"}`;
  // 회사소개는 /about 페이지로 옮겼고, 안내창은 공지사항만 쓴다.
  function openNotice() {
    setActive("공지사항");
    dialog.current?.showModal();
  }
  function findSpace() {
    setActive("공실 찾기");
    window.dispatchEvent(new Event(OPEN_TOUR_CONDITIONS));
    const mobile = document.getElementById("search-form-mobile")?.closest("details");
    if (mobile) mobile.open = true;
    const desktop = window.matchMedia("(min-width:1024px)").matches;
    document.querySelector(desktop ? 'section[aria-label="검색 조건"]' : '#search-form-mobile')?.scrollIntoView({block:"nearest",behavior:"smooth"});
  }
  return <>
    <nav aria-label="메인 메뉴" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
      <button type="button" onClick={findSpace} aria-pressed={active === "공실 찾기"} className={itemClass("공실 찾기")}>공실 찾기</button>
      <Link href="/pricing" onClick={()=>setActive("요금제")} className={itemClass("요금제")}>요금제</Link>
      <Link href="/about" onClick={()=>setActive("회사소개")} className={itemClass("회사소개")}>회사소개</Link>
      <button type="button" onClick={openNotice} aria-pressed={active === "공지사항"} className={itemClass("공지사항")}>공지사항</button>
      <Link href="/report" onClick={()=>setActive("고객센터")} className={itemClass("고객센터")}>고객센터</Link>
    </nav>
    <dialog ref={dialog} aria-label="공지사항" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-panel p-6 text-ink shadow-xl backdrop:bg-black/50" onClick={event=>{if(event.target===event.currentTarget) dialog.current?.close();}}>
      <div className="flex items-center justify-between gap-4"><h2 className="text-lg font-semibold">공지사항</h2><button type="button" aria-label="안내 창 닫기" onClick={()=>dialog.current?.close()} className="rounded-full border border-line px-3 py-1.5 text-sm">닫기</button></div>
      <p className="mt-4 text-sm leading-6 text-muted">공지사항을 준비하고 있어요. 이용 중 궁금한 점이나 불편한 점은 고객센터에 남겨 주세요.</p>
    </dialog>
  </>;
}
