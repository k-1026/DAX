"use client";
import Image from "next/image";
import {useEffect,useRef,useState} from "react";
import {clampAssistantPosition} from "@/lib/ai/assistant-position";
import {useJjiksVisibility} from "./jjiks-visibility";
const viewport = () => ({width:document.documentElement.clientWidth,height:window.innerHeight});

export function JjiksLauncher({open,onToggle,onHide}:{open:boolean;onToggle:()=>void;onHide:()=>void}) {
  const {hidden,hide} = useJjiksVisibility();
  const [position,setPosition] = useState({right:16,bottom:16});
  const [dragging,setDragging] = useState(false);
  const drag = useRef<{x:number;y:number;right:number;bottom:number;moved:boolean}|null>(null);
  useEffect(()=>{
    const resize = () => setPosition(current=>clampAssistantPosition(current,viewport()));
    window.addEventListener("resize",resize);
    return ()=>window.removeEventListener("resize",resize);
  },[]);
  if(hidden) return null;
  return <div data-jjiks-launcher className="fixed z-40" style={{...position,width:160,height:220}}>
    {!open && <button type="button" onClick={onToggle} className="absolute bottom-[172px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-2xl border border-line bg-panel px-3 py-2 text-sm font-semibold shadow-md after:absolute after:-bottom-1.5 after:left-1/2 after:size-3 after:-translate-x-1/2 after:rotate-45 after:border-b after:border-r after:border-line after:bg-panel">찍스에게 물어봐</button>}
    <button type="button" aria-label="찍스 캐릭터 숨기기" onClick={()=>{hide();onHide();}} className="absolute right-0 top-12 z-10 inline-flex size-7 items-center justify-center rounded-full border border-line bg-panel text-lg text-muted shadow-sm hover:text-ink">×</button>
    <button type="button" aria-label={open ? "찍스 대화창 닫기" : "찍스에게 물어보기"} aria-expanded={open} title="누르면 상담 · 드래그하면 이동" className="absolute bottom-0 left-0 touch-none cursor-grab rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing" style={{width:160,height:160}}
      onPointerDown={event=>{
        if(event.button!==0) return;
        drag.current={x:event.clientX,y:event.clientY,...position,moved:false};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event=>{
        const current=drag.current;
        if(!current || event.buttons===0) return;
        const dx=event.clientX-current.x,dy=event.clientY-current.y;
        if(Math.hypot(dx,dy)>6) current.moved=true;
        if(current.moved) {
          setDragging(true);
          setPosition(clampAssistantPosition({right:current.right-dx,bottom:current.bottom-dy},viewport()));
        }
      }}
      onPointerUp={()=>setDragging(false)}
      onPointerCancel={()=>{drag.current=null;setDragging(false);}}
      onClick={()=>{if(drag.current?.moved){drag.current=null;return;}onToggle();}}
      onKeyDown={event=>{
        const direction = {ArrowLeft:[16,0],ArrowRight:[-16,0],ArrowUp:[0,16],ArrowDown:[0,-16]}[event.key];
        if(!direction) return;
        event.preventDefault();
        setPosition(current=>clampAssistantPosition({right:current.right+direction[0],bottom:current.bottom+direction[1]},viewport()));
      }}>
      <span className={`block ${!dragging ? "jjiks-float" : ""}`}><Image src="/characters/jjiks.png" alt="" width={160} height={160} draggable={false} unoptimized className="pointer-events-none h-40 w-40 select-none object-contain drop-shadow-sm" /></span>
    </button>
    <style jsx>{`
      .jjiks-float { animation: jjiks-float 3.2s ease-in-out infinite; }
      @keyframes jjiks-float { 0%,100% {transform:translateY(0) rotate(-1deg)} 50% {transform:translateY(-5px) rotate(1deg)} }
      @media (prefers-reduced-motion: reduce) { .jjiks-float {animation:none} }
    `}</style>
  </div>;
}
