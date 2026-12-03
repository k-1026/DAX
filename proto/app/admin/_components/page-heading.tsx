"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES: Record<string, { title: string; description: string }> = {
  "/admin": { title: "운영 개요", description: "서비스 운영 현황과 지금 확인할 일을 한눈에 살펴보세요." },
  "/admin/listings": { title: "매물 갱신", description: "새로 들어온 매물과 변경 내역, 최근 수집 과정을 확인하세요." },
  "/admin/agents": { title: "에이전트 실행", description: "에이전트의 현재 상태와 실행 기록을 함께 확인하세요." },
  "/admin/mail": { title: "메일 발송", description: "추천 메일의 발송 흐름과 성공·실패 내역을 살펴보세요." },
  "/admin/quality": { title: "품질·개선 제안", description: "서비스 품질 지표를 확인하고 개선 후보를 검토하세요." },
  "/admin/weights": { title: "가중치 보정안", description: "평가가 모이는 현황과 보정안의 근거를 확인하세요." },
  "/admin/users": { title: "사용자 현황", description: "회원 구성과 가입·탈퇴 흐름을 숫자로 살펴보세요." },
  "/admin/ai": { title: "AI 사용량", description: "기능별 사용 추이와 한도, 비용을 한곳에서 확인하세요." },
  "/admin/settings": { title: "설정값", description: "서비스 운영에 사용하는 기준과 한도를 확인하세요." },
  "/admin/billing": { title: "구독·결제", description: "구독 현황과 유지 기간, 월별 결제 기록을 살펴보세요." },
};

export function AdminPageHeading() {
  const pathname = usePathname();
  const page = PAGES[pathname] ?? PAGES["/admin"];
  return <div className="admin-page-heading">
    <div>
      <div className="admin-breadcrumb"><Link href="/admin">관리자</Link><span aria-hidden="true">/</span><span>{page.title}</span></div>
      <h1>{page.title}</h1>
      <p>{page.description}</p>
    </div>
    <span className="admin-page-tag">운영 대시보드</span>
  </div>;
}
