// 관리자 공통 틀: 위쪽 로고 + 왼쪽 메뉴 + 오른쪽 내용. 관리자가 아니면 페이지가 없는 것처럼 처리한다.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { getAccess } from "@/lib/auth/access";
import { SiteLogo } from "@/app/_components/site-logo";
import { AdminNav } from "./admin-nav";
import { AdminPageHeading } from "./_components/page-heading";
import "./admin-theme.css";

export const metadata: Metadata = {
  title: "관리자 | DːON",
  robots: { index: false, follow: false },
};

async function Gate({ children }: { children: ReactNode }) {
  await connection();
  const access = await getAccess();
  if (access.tier !== "admin") notFound();
  return <>{children}</>;
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <main className="admin-shell mx-auto flex w-full flex-1 flex-col">
      <div className="admin-topbar flex items-center justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <SiteLogo />
          <span className="whitespace-nowrap rounded-full bg-[#4FB4D3] px-3.5 py-2 text-sm font-medium text-white">관리자 계정</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/mypage" className="rounded-full border border-line bg-panel px-3.5 py-2 text-sm hover:bg-soft">
            마이페이지
          </Link>
        </div>
      </div>
      <div className="admin-workspace">
        <AdminNav />
        <div className="admin-main">
          <Suspense fallback={<div className="h-24" />}><AdminPageHeading /></Suspense>
          <div className="admin-page-body">
          <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
            <Gate>{children}</Gate>
          </Suspense>
          </div>
        </div>
      </div>
    </main>
  );
}
