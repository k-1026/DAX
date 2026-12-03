"use client";
import {useEffect, useReducer, useRef, useState} from "react";
import {tutorialStep} from "@/lib/search/tutorial";
import {placeTutorial} from "@/lib/search/tutorial-layout";
import {APPLY_EVENT} from "./auto-apply-form";

const RESTART = "dax:tutorial-restart";
export const OPEN_TOUR_CONDITIONS = "dax:tutorial-open-conditions";
const storageKey = (userId:string) => `dax.search-tutorial.v1:${userId}`;
const formId = () => window.matchMedia("(min-width: 1024px)").matches ? "search-form" : "search-form-mobile";

export function TutorialRestartButton() {
  return <button type="button" title="3단계 사용 안내 다시 시작하기" onClick={()=>{
    document.documentElement.dataset.tutorialRestart = "1";
    window.dispatchEvent(new Event(RESTART));
  }} className="rounded-full border border-line bg-panel px-3 py-1 text-xs hover:bg-soft">사용 안내</button>;
}

export function SearchTutorial({userId}: {userId:string}) {
  const [step,dispatch] = useReducer(tutorialStep,"hidden");
  const cardRef = useRef<HTMLElement>(null);
  const [cardSize,setCardSize] = useState({width:320,height:182});
  const [position,setPosition] = useState<{left:number;top:number;spotlight:{left:number;top:number;width:number;height:number}} | null>(null);
  const hasPosition = position !== null;
  const save = (value:string) => {try {localStorage.setItem(storageKey(userId),value);} catch {/* 저장 제한 시 현재 화면에서만 유지 */}};

  useEffect(()=>{
    let seen = false;
    try {seen = localStorage.getItem(storageKey(userId)) !== null;} catch {seen = true;}
    const requested = document.documentElement.dataset.tutorialRestart === "1";
    delete document.documentElement.dataset.tutorialRestart;
    if (!seen || requested) dispatch({type:"start"});
    const restart = () => {
      delete document.documentElement.dataset.tutorialRestart;
      dispatch({type:"start"});
    };
    window.addEventListener(RESTART,restart);
    return ()=>window.removeEventListener(RESTART,restart);
  },[userId]);

  useEffect(()=>{
    const select = (event:Event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.name !== "category_id" || input.form?.id !== formId()) return;
      dispatch({type:"selected",valid:input.checked && Number(input.value)>0});
    };
    const applying = (event:Event) => {
      const detail = (event as CustomEvent<{formId:string;pending:boolean}>).detail;
      if (!detail || detail.formId !== formId()) return;
      if (detail.pending) {
        const selected = document.querySelector<HTMLInputElement>(`#${detail.formId} input[name="category_id"]:checked`);
        dispatch({type:"apply",valid:Number(selected?.value)>0});
      } else dispatch({type:"finished",success:document.querySelector('section[aria-label="검색 결과"]') !== null});
    };
    const listing = (event:MouseEvent) => {
      if (step !== "results" || !(event.target instanceof Element) || !event.target.closest("[data-tour-listing]")) return;
      try {localStorage.setItem(storageKey(userId),"completed");} catch {/* 브라우저 저장소 제한 */}
      dispatch({type:"complete"});
    };
    document.addEventListener("change",select);
    document.addEventListener("click",select);
    document.addEventListener("click",listing,true);
    window.addEventListener(APPLY_EVENT,applying);
    return ()=>{
      document.removeEventListener("change",select);
      document.removeEventListener("click",select);
      document.removeEventListener("click",listing,true);
      window.removeEventListener(APPLY_EVENT,applying);
    };
  },[step,userId]);

  useEffect(()=>{
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(()=>{
      const {width,height} = card.getBoundingClientRect();
      setCardSize(current=>current.width===width && current.height===height ? current : {width,height});
    });
    observer.observe(card);
    return ()=>observer.disconnect();
  },[step,hasPosition]);

  useEffect(()=>{
    if (step === "hidden") return;
    if (step === "category") {
      window.dispatchEvent(new Event(OPEN_TOUR_CONDITIONS));
      const mobile = document.getElementById("search-form-mobile")?.closest("details");
      if (mobile) mobile.open = true;
    }
    let target: HTMLElement | null = null;
    const update = () => {
      // 1단계는 필터 전체, 2단계는 추천 실행 버튼만 강조한다.
      const selector = step === "results" ? 'section[aria-label="검색 결과"]'
        : step === "category" ? (formId() === "search-form" ? 'section[aria-label="검색 조건"]' : '#search-form-mobile')
        : `button[form="${formId()}"]`;
      const next = document.querySelector<HTMLElement>(selector);
      if (next !== target) {
        if (target) observer.unobserve(target);
        target = next;
        if (target) {
          observer.observe(target);
        }
      }
      if (!target) return;
      const rect = target.getBoundingClientRect();
      // 스크롤 상자 밖으로 잘린 부분까지 밝게 열리지 않도록 보이는 영역만 계산한다.
      let clipLeft = 0, clipTop = 0, clipRight = window.innerWidth, clipBottom = window.innerHeight;
      for(let parent = target.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
          clipLeft = Math.max(clipLeft,bounds.left);
          clipRight = Math.min(clipRight,bounds.right);
        }
        if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) {
          clipTop = Math.max(clipTop,bounds.top);
          clipBottom = Math.min(clipBottom,bounds.bottom);
        }
      }
      const holeLeft = Math.max(clipLeft,rect.left-6);
      const holeTop = Math.max(clipTop,rect.top-6);
      const hole = {left:holeLeft,top:holeTop,width:Math.max(0,Math.min(clipRight,rect.right+6)-holeLeft),height:Math.max(0,Math.min(clipBottom,rect.bottom+6)-holeTop)};
      const {card:{left,top},spotlight} = placeTutorial(hole,{width:window.innerWidth,height:window.innerHeight},cardSize);
      setPosition(current=>current?.left===left && current.top===top && JSON.stringify(current.spotlight)===JSON.stringify(spotlight) ? current : {left,top,spotlight});
    };
    const frame = requestAnimationFrame(()=>{
      const focusSelector = step === "category" ? `#${formId()} [data-tour="category"]` : step === "recommend" ? `button[form="${formId()}"]` : null;
      if (focusSelector) document.querySelector(focusSelector)?.scrollIntoView({block:"nearest"});
      if (step === "results" && formId() === "search-form-mobile") document.querySelector('section[aria-label="검색 결과"]')?.scrollIntoView({block:"start"});
      update();
    });
    window.addEventListener("resize",update);
    window.addEventListener("scroll",update,true);
    const observer = new ResizeObserver(update);
    const root = document.querySelector("main");
    if(root) observer.observe(root);
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize",update);
      window.removeEventListener("scroll",update,true);
    };
  },[step,cardSize]);

  if(step === "hidden" || !position) return null;
  const index = step === "category" ? 1 : step === "results" ? 3 : 2;
  return <>
  <div aria-hidden="true" data-tour-dimmer className="pointer-events-none fixed z-[990] rounded-lg" style={{...position.spotlight,border:"2px dashed var(--accent)",boxShadow:"0 0 0 9999px rgba(8, 15, 28, 0.62)"}} />
  <aside ref={cardRef} aria-label="처음 사용 안내" className="fixed z-[1000] max-h-[calc(100dvh-24px)] w-80 max-w-[calc(100vw-24px)] overflow-y-auto rounded-2xl border border-accent/30 bg-panel p-4 shadow-xl" style={{left:position.left,top:position.top}}>
    <div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs font-medium text-accent">사용 안내 {index}/3</span><button type="button" onClick={()=>{save("dismissed");dispatch({type:"later"});}} className="text-xs text-muted underline">나중에 보기</button></div>
    <div role="status" aria-live="polite">
      <h2 className="text-sm font-semibold">{index===1 ? "업종을 선택해 주세요" : index===2 ? "원하는 조건으로 추천받아 보세요" : "지도와 순위를 함께 확인하세요"}</h2>
      <p className="mt-1.5 text-xs leading-5 text-muted">{index===1 ? "어떤 업종의 공간을 찾고 계세요? 업종을 누르면 다음 단계로 넘어가요." : step==="waiting" ? "조건에 맞는 추천을 불러오고 있어요. 결과가 나오면 이어서 안내할게요." : index===2 ? "지역과 예산도 고를 수 있어요. 아직 정하지 않았다면 바로 ‘추천 받기’를 눌러보세요." : "지도 번호와 매물 순위는 서로 연결돼요. 관심 있는 번호나 매물을 눌러보세요."}</p>
    </div>
    {index===3 && <button type="button" onClick={()=>{save("completed");dispatch({type:"complete"});}} className="mt-3 rounded-full bg-brand px-3 py-1.5 text-xs text-brand-ink">튜토리얼 마치기</button>}
    <p className="mt-2 text-[10px] text-faint">상단 ‘사용 안내’에서 다시 시작할 수 있어요.</p>
  </aside>
  </>;
}
