"use client";
// 메인화면(소개): 위쪽 바 없음(상단바는 나중에). 영상 자동 재생 → 끝나면 D:OFF 스위치 → 켜면 검색 화면(/)으로. 아래로 내리면 업종 카드.
// 시연 파일 ui 추가/21_DON_시연_메인v10.html을 옮긴 것. 움직임은 시연 파일 스크립트를 그대로 쓴다.
import { useEffect, useRef, type CSSProperties } from "react";
import { BIZ_CARDS } from "./biz-cards";

type Props = { categoryIds: Record<string, number> };

export function IntroLanding({ categoryIds }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const LD = rootRef.current;
    if (!LD) return;
    const q = <T extends Element>(s: string) => LD.querySelector(s) as T;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers: number[] = [];
    const intervals: number[] = [];

    // 첫 화면: 영상 자동 재생 → 끝나고 2초 뒤 D:OFF 스위치
    const stage = q<HTMLDivElement>("#ldStage");
    const vid = q<HTMLVideoElement>("#ldVid");
    let timer = 0;
    function go(n: number) {
      clearTimeout(timer);
      stage.dataset.s = String(n);
      if (n === 1) {
        try {
          vid.currentTime = 0;
        } catch {}
        vid.play().catch(() => go(2));
      } else vid.pause();
    }
    // 영상이 끝나고 스위치가 나오기 전 2초: 아래로 살짝 내려갔다 돌아와서 아래에도 화면이 있다는 걸 알려 주기
    let userScrolled = false;
    const markUser = () => (userScrolled = true);
    LD.addEventListener("wheel", markUser, { passive: true });
    LD.addEventListener("touchstart", markUser, { passive: true });
    LD.addEventListener("keydown", markUser);
    // 내려갔다가 바로 올라오기 (둘 다 부드럽게 감속, 튕김 없음)
    const easeOut = (p: number) => 1 - (1 - p) ** 3;
    const glide = (to: number, ms: number, ease: (p: number) => number, done?: () => void) => {
      const from = LD.scrollTop;
      const t0 = performance.now();
      const tick = (now: number) => {
        if (userScrolled) return;
        const p = Math.min(1, (now - t0) / ms);
        LD.scrollTop = from + (to - from) * ease(p);
        if (p < 1) requestAnimationFrame(tick);
        else done?.();
      };
      requestAnimationFrame(tick);
    };
    const peek = () => {
      if (reduce || userScrolled || LD.scrollTop > 0) return;
      glide(140, 380, easeOut, () => glide(0, 380, easeOut));
    };
    const onEnded = () => {
      clearTimeout(timer);
      timers.push(window.setTimeout(peek, 300));
      timer = window.setTimeout(() => {
        if (stage.dataset.s === "1") go(2);
      }, 2000);
    };
    const onError = () => go(2);
    vid.addEventListener("ended", onEnded);
    vid.addEventListener("error", onError);
    // 화면이 늦게 준비되면 영상이 이미 끝나 있을 수 있음 → 그때도 스위치로 넘어가기
    if (vid.ended) onEnded();
    else if (vid.error) onError();

    // 영상 양옆: 같은 영상을 작게 그려 크게 흐리게
    const amb = q<HTMLCanvasElement>("#ldAmb");
    const actx = amb.getContext("2d");
    const drawAmb = () => {
      if (actx && vid.readyState >= 2) {
        try {
          actx.drawImage(vid, 0, 0, amb.width, amb.height);
        } catch {}
      }
    };
    const ambLoop = () => {
      drawAmb();
      if (!vid.paused && !vid.ended) requestAnimationFrame(ambLoop);
    };
    const onPlay = () => requestAnimationFrame(ambLoop);
    vid.addEventListener("play", onPlay);
    vid.addEventListener("loadeddata", drawAmb);
    vid.addEventListener("seeked", drawAmb);
    if (!reduce) intervals.push(window.setInterval(() => !vid.paused && drawAmb(), 250));

    timers.push(window.setTimeout(() => q("#ldHero").classList.add("ld-ready"), 120));

    // 스크롤: 영상 천천히 밀리기
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = LD.scrollTop;
        if (!reduce && y < innerHeight * 1.2) {
          stage.style.transform = `translateY(${y * 0.22}px)`;
          stage.style.opacity = Math.max(0, 1 - y / 600).toFixed(2);
        }
        ticking = false;
      });
    };
    LD.addEventListener("scroll", onScroll, { passive: true });

    // 화면에 들어오면 아래에서 떠오르기
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add("in");
          io.unobserve(e.target);
        }),
      { root: LD, threshold: 0.15 },
    );
    LD.querySelectorAll(".rv").forEach((el) => io.observe(el));

    // 업종 카드 자동 넘김 (마우스를 올리면 멈춤)
    const row = q<HTMLDivElement>("#bzRow");
    const step = () => {
      const c = row.querySelector(".bz-card");
      return c ? c.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap || "20") : 300;
    };
    const slide = (dir: number) => {
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
      if (dir > 0 && end) row.scrollTo({ left: 0 });
      else if (dir < 0 && row.scrollLeft <= 4) row.scrollTo({ left: row.scrollWidth });
      else row.scrollBy({ left: dir * step() });
    };
    let bzHold = false;
    let bzSeen = false;
    const hold = () => (bzHold = true);
    const release = () => (bzHold = false);
    row.addEventListener("mouseenter", hold);
    row.addEventListener("mouseleave", release);
    row.addEventListener("focusin", hold);
    row.addEventListener("focusout", release);
    const seen = new IntersectionObserver((es) => es.forEach((e) => (bzSeen = e.isIntersecting)), { root: LD, threshold: 0.4 });
    seen.observe(row);
    if (!reduce) intervals.push(window.setInterval(() => bzSeen && !bzHold && !document.hidden && slide(1), 3500));

    // 누르면 다음 화면으로
    const enter = (href: string) => window.location.assign(href);
    const pw = q<HTMLButtonElement>("#ldPw");
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      if (t.closest("[data-ld-power]")) {
        if (pw.classList.contains("is-on")) return;
        pw.classList.add("is-on");
        pw.setAttribute("aria-pressed", "true");
        timers.push(window.setTimeout(() => enter("/"), reduce ? 0 : 800));
        return;
      }
      const bz = t.closest<HTMLElement>("[data-ld-biz]");
      if (bz) {
        const id = categoryIds[bz.dataset.ldBiz ?? ""];
        return enter(id ? `/?category_id=${id}` : "/");
      }
      const bzc = t.closest<HTMLElement>("[data-bz]");
      if (bzc) return slide(Number(bzc.dataset.bz));
    };
    LD.addEventListener("click", onClick);

    return () => {
      clearTimeout(timer);
      timers.forEach(clearTimeout);
      intervals.forEach(clearInterval);
      io.disconnect();
      seen.disconnect();
      LD.removeEventListener("scroll", onScroll);
      LD.removeEventListener("click", onClick);
      LD.removeEventListener("wheel", markUser);
      LD.removeEventListener("touchstart", markUser);
      LD.removeEventListener("keydown", markUser);
      vid.removeEventListener("ended", onEnded);
      vid.removeEventListener("error", onError);
      vid.removeEventListener("play", onPlay);
      vid.removeEventListener("loadeddata", drawAmb);
      vid.removeEventListener("seeked", drawAmb);
      row.removeEventListener("mouseenter", hold);
      row.removeEventListener("mouseleave", release);
      row.removeEventListener("focusin", hold);
      row.removeEventListener("focusout", release);
    };
  }, [categoryIds]);

  return (
    <div id="landing" ref={rootRef} aria-label="DːON 메인화면">
      <section className="ld-hero" id="ldHero">
        <div className="ld-stage" id="ldStage" data-s="1">
          <canvas className="ld-amb" id="ldAmb" width={64} height={36} aria-hidden="true" />
          <video className="ld-vid" id="ldVid" src="/intro/intro.mp4" muted playsInline autoPlay preload="auto" aria-label="DːON 소개 영상" />
          <div className="ld-start">
            <div className="ld-city" aria-hidden="true" />
            <button type="button" className="ld-pw" id="ldPw" data-ld-power aria-pressed="false" aria-label="DːON 켜고 시작하기">
              <span className="dn">
                D
                <svg className="tri" viewBox="0 0 10 22" aria-hidden="true">
                  <polygon points="0,0 10,0 5,9.5" />
                  <polygon points="5,12.5 10,22 0,22" />
                </svg>
              </span>
              <span className="tg">
                <i />
              </span>
              <span className="w">
                <b className="off">OFF</b>
                <b className="on">ON</b>
              </span>
            </button>
          </div>
        </div>
      </section>

      <section className="ld-screen bz-screen" id="ld-biz">
        <h2 className="bz-h rv">
          내 가게에 맞는 자리, 업종부터 골라보세요.
        </h2>
        <div className="bz-wrap rv">
          <div className="bz-row" id="bzRow">
            {BIZ_CARDS.map((card) => (
              <button
                key={card.name}
                type="button"
                className="bz-card"
                data-ld-biz={card.name}
                style={{ "--c1": card.c1, "--c2": card.c2 } as CSSProperties}
                aria-label={`${card.name} 매물 보기`}
              >
                <span className="bz-k">{card.examples || " "}</span>
                <span className="bz-t">{card.name}</span>
                <span dangerouslySetInnerHTML={{ __html: card.art }} />
                <span className="bz-go" aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </div>
          <div className="bz-ctl">
            <button type="button" data-bz="-1" aria-label="이전 업종">
              ‹
            </button>
            <button type="button" data-bz="1" aria-label="다음 업종">
              ›
            </button>
          </div>
        </div>
        <div className="ld-foot">매물은 시험 DB(2026-11-26 기준) 실제 수집 자료이고, 업종은 중개사가 적은 추천 업종으로 나눴어요.</div>
      </section>
    </div>
  );
}
