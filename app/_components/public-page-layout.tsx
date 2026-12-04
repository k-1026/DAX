import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { SiteLogo } from "./site-logo";
import { MainNavigation } from "./main-navigation";

// 안내 페이지에서도 항상 로고·공실 찾기로 지도 서비스에 돌아갈 수 있게 한다.
export function PublicPageLayout({ children }: { children: ReactNode }) {
  return <>
    <header className="sticky top-0 z-30 shrink-0 border-b border-line bg-panel">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <SiteLogo />
        <Suspense fallback={<Link href="/" className="rounded-full px-3 py-1.5 text-sm text-accent">공실 찾기</Link>}>
          <MainNavigation />
        </Suspense>
      </div>
    </header>
    {children}
  </>;
}
