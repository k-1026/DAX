"use client";
// 6-C 지도: 검색 결과 한 쪽을 목록 번호와 같은 번호 핀으로 보여 준다(카카오맵).
// 순위 1~3은 노란 핀, 나머지는 하늘색 핀으로 표시한다(점수 등급과 무관).
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FOCUS_EVENT } from "./map-focus-button";
import { SavedButton } from "./saved-button";

export type MapPin = {
  n: number;
  id: string;
  /** 비로그인은 상세 열람 표시가 붙은 주소 */
  href: string;
  lat: number;
  lng: number;
  title: string;
  price: string;
  info: string;
  freshness: string;
  stale: boolean;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    kakao?: any;
  }
}

let loader: Promise<any> | null = null;

export function loadKakao(key: string) {
  if (window.kakao?.maps?.LatLng) return Promise.resolve(window.kakao);
  loader ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
    script.async = true;
    script.onload = () => window.kakao.maps.load(() => resolve(window.kakao));
    script.onerror = () => {
      loader = null;
      reject(new Error("kakao_load_failed"));
    };
    document.head.appendChild(script);
  });
  return loader;
}

function createPin(rank: number) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "rank-map-pin";
  el.dataset.rank = String(rank);
  const art = document.createElement("span");
  art.className = "rank-map-pin-art";
  art.setAttribute("aria-hidden", "true");
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 40 52");
  const shape = document.createElementNS(ns, "path");
  shape.setAttribute("d", "M20 1C9.5 1 1 9.5 1 20c0 11.5 19 31 19 31s19-19.5 19-31C39 9.5 30.5 1 20 1Z");
  shape.setAttribute("fill", "currentColor");
  shape.setAttribute("stroke", "white");
  shape.setAttribute("stroke-width", "1.5");
  const center = document.createElementNS(ns, "circle");
  center.setAttribute("cx", "20");
  center.setAttribute("cy", "20");
  center.setAttribute("r", "13");
  center.setAttribute("fill", "white");
  svg.append(shape, center);
  const number = document.createElement("span");
  number.className = "rank-map-pin-number";
  number.textContent = String(rank);
  art.append(svg, number);
  el.append(art);
  return el;
}

export function ListingMap({ pins, missing, fill = false }: { pins: MapPin[]; missing: number; fill?: boolean }) {
  // 핀 번호를 누르면 매물 상세 창을 바로 연다(지도가 다시 그려지지 않도록 ref로 들고 있음).
  const router = useRouter();
  const pathname = usePathname();
  const previousPath = useRef(pathname);
  const routerRef = useRef(router);
  useEffect(() => { routerRef.current = router; }, [router]);
  const listWord = fill ? "오른쪽 목록" : "아래 목록";
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<MapPin | null>(null);
  const mapRef = useRef<any>(null);
  const pinRefs = useRef(new Map<string, { element: HTMLButtonElement; overlay: any }>());
  const key = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY;

  useEffect(() => {
    if (!key || !box.current || pins.length === 0) return;
    let overlays: any[] = [];
    let observer: ResizeObserver | null = null;
    let cancelled = false;
    const pinElements = pinRefs.current;

    loadKakao(key)
      .then((kakao) => {
        if (cancelled || !box.current) return;
        box.current.innerHTML = "";
        const map = new kakao.maps.Map(box.current, {
          center: new kakao.maps.LatLng(pins[0].lat, pins[0].lng),
          level: 6,
        });
        mapRef.current = map;
        map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
        const bounds = new kakao.maps.LatLngBounds();

        // 같은 건물(같은 좌표) 매물은 핀이 겹치므로, 한 줄에 4개씩 옆으로 벌려 각각 누를 수 있게 한다.
        const groups = new Map<string, number>();
        const place = pins.map((pin) => {
          const key = `${pin.lat.toFixed(5)},${pin.lng.toFixed(5)}`;
          const k = groups.get(key) ?? 0;
          groups.set(key, k + 1);
          return { key, k };
        });
        overlays = pins.map((pin, index) => {
          const position = new kakao.maps.LatLng(pin.lat, pin.lng);
          bounds.extend(position);
          const el = createPin(pin.n);
          el.dataset.tourListing = pin.id;
          el.setAttribute("aria-label", `${pin.n}번 ${pin.title}`);
          const { key, k } = place[index];
          const size = groups.get(key) ?? 1;
          if (size > 1) {
            const cols = Math.min(size, 4);
            const col = k % 4;
            const row = Math.floor(k / 4);
            el.style.marginLeft = `${(col - (cols - 1) / 2) * 30}px`;
            el.style.marginTop = `${row * 38}px`;
            el.title = `같은 건물 매물 ${size}곳`;
          }
          el.addEventListener("click", () => { setSelected(pin); routerRef.current.push(pin.href, { scroll: false }); });
          const overlay = new kakao.maps.CustomOverlay({ position, content: el, yAnchor: 1, zIndex: 100 - pin.n });
          pinElements.set(pin.id, { element: el, overlay });
          overlay.setMap(map);
          return overlay;
        });

        // 화면 폭이 바뀌면(휴대폰 회전, 창 크기 조절) 지도를 다시 그리고 핀이 모두 보이게 맞춘다.
        const fit = () => {
          map.relayout();
          if (pins.length > 1) map.setBounds(bounds, 80, 50, 60, 50);
          else map.setCenter(bounds.getSouthWest());
        };
        fit();
        let timer: ReturnType<typeof setTimeout> | undefined;
        observer = new ResizeObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(fit, 150);
        });
        observer.observe(box.current);
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      observer?.disconnect();
      overlays.forEach((overlay) => overlay.setMap(null));
      pinElements.clear();
    };
  }, [key, pins]);

  // 상세창의 X·Esc·뒤로 가기로 지도에 돌아온 뒤에만, 방금 본 매물의 핀을 강조한다.
  useEffect(() => {
    const previous = previousPath.current;
    previousPath.current = pathname;
    if (!previous.startsWith("/listings/") || pathname.startsWith("/listings/")) return;
    const id = previous.split("/")[2];
    const target = pinRefs.current.get(id);
    const pin = pins.find(item => item.id === id);
    if (!target || !pin) return;
    pinRefs.current.forEach(({ element, overlay }, pinId) => {
      element.removeAttribute("data-highlighted");
      element.querySelector(".rank-map-pin-art")?.getAnimations().forEach(animation => animation.cancel());
      overlay.setZIndex(pinId === id ? 1000 : 100 - Number(element.dataset.rank));
    });
    target.element.dataset.highlighted = "true";
    if (window.kakao && mapRef.current) mapRef.current.panTo(new window.kakao.maps.LatLng(pin.lat, pin.lng));
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      target.element.querySelector(".rank-map-pin-art")?.animate(
        [{ transform: "translateY(0)", offset: 0 }, { transform: "translateY(-14px)", offset: 0.5 }, { transform: "translateY(0)", offset: 1 }],
        { duration: 1000, iterations: 3, easing: "linear" },
      );
    }
  }, [pathname, pins]);

  // 카드의 [지도] 버튼: 해당 핀을 선택하고 지도 중심을 옮긴다.
  useEffect(() => {
    const onFocus = (event: Event) => {
      const id = (event as CustomEvent<{ id: string }>).detail?.id;
      const pin = pins.find((item) => item.id === id);
      if (!pin) return;
      setSelected(pin);
      const kakao = window.kakao;
      if (kakao && mapRef.current) mapRef.current.panTo(new kakao.maps.LatLng(pin.lat, pin.lng));
    };
    window.addEventListener(FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_EVENT, onFocus);
  }, [pins]);

  return (
    <section aria-label="지도" className={`flex flex-col gap-2 ${fill ? "h-full min-h-0" : ""}`}>
      <div className={`relative overflow-hidden card bg-zinc-50 dark:bg-zinc-900 ${fill ? "h-80 lg:h-auto lg:min-h-0 lg:flex-1" : "h-80 lg:h-96"}`}>
        {!key || failed ? (
          <p className="p-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
            지도를 불러오지 못했습니다. {listWord}에서 매물을 볼 수 있어요.
          </p>
        ) : pins.length === 0 ? (
          <p className="p-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
            이 쪽 매물은 위치 정보가 없어 지도에 표시할 수 없어요. {listWord}에서 볼 수 있어요.
          </p>
        ) : (
          <div ref={box} className="h-full w-full" />
        )}

        {selected && (
          <div className="absolute bottom-3 right-3 z-10 w-64 max-w-[calc(100%-24px)] rounded-xl border border-zinc-300 bg-white p-3 text-sm shadow-md dark:border-zinc-700 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">
                <span className="mr-1 text-blue-700 dark:text-blue-300">{selected.n}</span>
                {selected.title}
              </p>
              <button type="button" aria-label="닫기" onClick={() => setSelected(null)} className="text-zinc-500">
                ✕
              </button>
            </div>
            <p className="mt-1">{selected.price}</p>
            <p className="text-zinc-600 dark:text-zinc-400">{selected.info}</p>
            <p className={`mt-1 text-xs ${selected.stale ? "text-amber-700 dark:text-amber-300" : "text-zinc-500"}`}>
              {selected.freshness}
            </p>
            <Link
              href={selected.href}
              className="mt-2 block rounded-lg bg-zinc-900 py-1.5 text-center text-white dark:bg-zinc-100 dark:text-zinc-900"
            >
              자세히 보기
            </Link>
            <div className="mt-2"><SavedButton listingId={selected.id} /></div>
          </div>
        )}
      </div>
      {missing > 0 && pins.length > 0 && (
        <p className="text-xs text-zinc-500">
          이 쪽 매물 중 {missing}곳은 위치 정보가 없어 지도에서 빠졌어요. {listWord}에서 볼 수 있어요.
        </p>
      )}
    </section>
  );
}
