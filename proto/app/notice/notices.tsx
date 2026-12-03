// 공지 글 목록 (DB 없이 이 파일에 적는다). 새 공지 = 맨 위에 한 개 추가 + PR.
// id가 클수록 최근 글. important: true면 목록 맨 위에 "중요"로 고정한다.
// id 3(시험 결제 기간 안내)은 12/3 뺐다. 주소가 바뀌지 않도록 다른 글 번호는 그대로 둔다.
import Link from "next/link";
import type { ReactNode } from "react";

export type Notice = {
  id: number;
  category: "서비스" | "새 기능" | "결제" | "데이터" | "약관";
  title: string;
  date: string; // YYYY-MM-DD
  important?: boolean;
  body: ReactNode;
};

const linkClass = "text-accent underline underline-offset-2";
const boxClass = "rounded-xl bg-soft px-5 py-4 text-sm";

export const CATEGORIES: Notice["category"][] = ["서비스", "새 기능", "데이터", "약관"];

export const NOTICES: Notice[] = [
  {
    id: 5,
    category: "서비스",
    title: "DːON 서비스를 시작했어요",
    date: "2026-12-03",
    important: true,
    body: (
      <>
        <p>안녕하세요, DːON이에요. 대구의 빈 상가 중에서 내 업종에 맞는 자리를 점수와 근거로 추천해 드리는 DːON을 시작했어요.</p>
        <p className="font-medium text-ink">지금 쓸 수 있는 기능</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>조건(지역·면적·보증금·월세·층·업종)으로 공실 찾기와 지도 보기</li>
          <li>8개 업종별 점수로 매긴 추천 순위와 점수 근거</li>
          <li>문장으로 찾기와 AI 상담사 찍스</li>
          <li>매물 담기·메모·나란히 비교 (로그인 회원)</li>
          <li>조건에 맞는 새 매물을 추천 메일·브라우저 알림으로 받기 (구독 회원)</li>
        </ul>
        <p>
          써 보시고 불편한 점은{" "}
          <Link href="/help" className={linkClass}>
            고객센터
          </Link>
          나{" "}
          <Link href="/report" className={linkClass}>
            문제 신고
          </Link>
          로 알려 주세요. 하나씩 고쳐 나갈게요.
        </p>
      </>
    ),
  },
  {
    id: 4,
    category: "새 기능",
    title: "업종별 점수 추천이 생겼어요",
    date: "2026-12-03",
    body: (
      <>
        <p>이제 업종을 고르면 그 업종에 맞는 점수로 추천 순위를 보여 드려요.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>식음료·소매·뷰티·공연문화·사무업무·교육·의료·운동시설, 8개 업종을 고를 수 있어요.</li>
          <li>점수는 비용·공간·입지·업종 적합 4개 묶음으로 매겨요. 업종마다 중요하게 보는 묶음이 달라요.</li>
          <li>매물 상세에서 어느 항목에서 점수를 얻었는지 함께 볼 수 있어요.</li>
        </ul>
        <div className={boxClass}>
          추천 점수는 정해진 기준으로 자동 계산한 참고 지표예요. 창업 성과나 매출을 보장하지 않으며, 구독 여부는 점수와 순위에 영향을 주지
          않아요.
        </div>
      </>
    ),
  },
  {
    id: 2,
    category: "약관",
    title: "이용약관·개인정보 처리방침 시행 안내",
    date: "2026-12-03",
    body: (
      <>
        <p>DːON 이용약관과 개인정보 처리방침을 아래와 같이 시행해요.</p>
        <div className={boxClass}>
          <p>시행일: 2026년 12월 3일</p>
          <p className="mt-1">
            주요 내용: 서비스 이용 범위(비회원·회원·구독 회원), 구독 결제와 환불, 매물 정보와 추천 점수의 성격, AI 기능 이용 안내
          </p>
        </div>
        <p>
          전문은{" "}
          <Link href="/terms" className={linkClass}>
            이용약관
          </Link>
          과{" "}
          <Link href="/privacy" className={linkClass}>
            개인정보 처리방침
          </Link>
          에서 볼 수 있어요.
        </p>
      </>
    ),
  },
  {
    id: 1,
    category: "데이터",
    title: "매물 정보 기준일 안내",
    date: "2026-12-02",
    body: (
      <>
        <p>
          지금 보이는 매물은 <strong className="font-medium text-ink">11월 30일</strong>에 모은 네이버 부동산 대구 지역 공실 매물{" "}
          <strong className="font-medium text-ink">3,414건</strong>이에요. 매물 정보는 3일마다 새로 갱신할 예정이에요.
        </p>
        <p>게시 시점의 정보라 지금의 공실 여부나 가격과 다를 수 있어요. 매물마다 수집일이 함께 표시되니, 실제 계약 전에는 꼭 중개사무소에 확인해 주세요.</p>
      </>
    ),
  },
];

/** 목록 순서: 중요 글 먼저, 그다음 최근 글 */
export function sortedNotices() {
  return [...NOTICES].sort((a, b) => Number(Boolean(b.important)) - Number(Boolean(a.important)) || b.id - a.id);
}

/** 화면에 쓰는 날짜: 2026.12.03 */
export function formatNoticeDate(date: string) {
  return date.replaceAll("-", ".");
}
