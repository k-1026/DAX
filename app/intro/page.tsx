// 메인화면(소개) /intro: 검색 화면(/)에 들어가기 전에 보여 주는 첫 화면. 시연 파일 v10을 옮김 (12/3, 디자인1과 상의).
// 업종 카드를 누르면 그 업종이 골라진 검색 화면(/?category_id=…)으로 간다. 업종 번호는 이미 있는 읽기 함수로 가져온다.
import type { Metadata } from "next";
import { Suspense } from "react";
import { getCategories } from "@/lib/search/listings";
import { IntroLanding } from "./intro-landing";
import "./intro.css";

export const metadata: Metadata = { title: "DːON · 대구 공실 AI 추천" };

async function Landing() {
  const categories = await getCategories();
  const categoryIds = Object.fromEntries(categories.map((category) => [category.name, category.id]));
  return <IntroLanding categoryIds={categoryIds} />;
}

export default function IntroPage() {
  return (
    <Suspense fallback={<IntroLanding categoryIds={{}} />}>
      <Landing />
    </Suspense>
  );
}
