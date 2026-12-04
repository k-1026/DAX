// 회사소개 화면 (로그인 없이 볼 수 있다)
// 글과 그림만 있는 페이지. DB에서 불러오는 값은 없고, 내용과 숫자는 최종발표 자료(12/4, D-ON 최종발표 합본)를 따른다.
// 구성: 히어로(회사소개4 첫 부분) → Vision → What we do → History → Team 으로 끝. 히어로 아래는 토스 회사소개(toss.im/company) 모양을 참고. 스크롤 3장 안에 끝나도록 칸을 줄였다.
import type { Metadata } from "next";
import Image from "next/image";

export const metadata: Metadata = { title: "회사소개 | DːON" };

const STATS = [
  { value: "18.9", unit: "%", label: "대구 중대형 상가 공실률" },
  { value: "8", unit: "개 업종", label: "업종별 100점 맞춤 점수" },
  { value: "513", unit: "건", label: "분석한 이용자 불만" },
];

// What we do: 발표자료 3·서비스의 이용 흐름 4단계(찾기 → 추천받기 → 비교하기 → 남기고 받기)
const SERVICES = [
  {
    no: "01",
    en: "Find",
    title: "업종을 고르거나 찍스에게 묻습니다",
    body: <><strong className="font-medium text-ink">8개 업종</strong>을 고르거나, 찍스에게 지역·넓이·월세를 말하면 바로 검색합니다.</>,
  },
  {
    no: "02",
    en: "Score",
    title: "업종별 100점으로 추천합니다",
    body: <><strong className="font-medium text-ink">비용·공간·입지·업종 적합</strong> 4개 묶음으로 점수를 매기고 근거를 보여 드립니다.</>,
  },
  {
    no: "03",
    en: "Compare",
    title: "후보를 담아 나란히 비교합니다",
    body: <>매물을 담아 <strong className="font-medium text-ink">나란히 비교</strong>하고, 임대료 시뮬레이터와 문의 질문 복사로 결정을 돕습니다.</>,
  },
  {
    no: "04",
    en: "Notify",
    title: "새 매물을 먼저 알려 드립니다",
    body: <>평가를 남기면 조건에 맞는 새 매물을 <strong className="font-medium text-ink">알림함과 추천 메일</strong>로 보내 드립니다.</>,
  },
];

// History: 발표자료 2·AI·학습 활용의 개발 일정과 Behind D:ON의 배포 날짜. 마지막(now)은 동그라미를 채운다
const HISTORY = [
  { key: "local", when: "2026. 10. 27", title: "지역 문제 조사", body: "공공데이터로 대구 공실 문제의 근거를 모았습니다." },
  { key: "voc", when: "2026. 11. 5", title: <>이용자 불만 <span className="text-accent">513건</span> 분석</>, body: "불만을 분류하여 서비스 기능을 확정했습니다." },
  { key: "build", when: "2026. 11. 19", title: "서비스 개발", body: "업종별 점수, AI 상담, 추천 메일을 구현했습니다." },
  { key: "open", when: "2026. 12. 3", title: "DːON 실서비스 출시", body: "실서비스를 배포하고 12월 4일 최종 발표합니다.", now: true },
];

// Team: 역할은 팀 안내서 A·B·C·D와 디자인 안내서 디자인1(메인 서비스 화면)·디자인2(공통 요소·바깥 페이지) 기준. 캐릭터 사진 + 이름 + 역할 + 맡은 일 카드 (팀 DAX, 4명). 사진 뒤 배경은 연회색(#f1f3f6)으로 바꿔 둠
const TEAM = [
  { name: "정채은", role: "조장 · AI·관리자", photo: "/about/jung-chaeeun.webp", line: "AI 검색·찍스 상담과 관리자 현황을 담당합니다." },
  { name: "지해나", role: "데이터·DB", photo: "/about/ji-haena.webp", line: "매물 수집, DB 관리, 점수 반영을 담당합니다." },
  { name: "신은혜", role: "알림·메일 · 디자인", photo: "/about/shin-eunhye.webp", line: "알림·메일, 스코어링, 공통 디자인을 담당합니다." },
  { name: "권혜림", role: "결제·배포 · 디자인", photo: "/about/kwon-hyerim.webp", line: "결제·배포, 스코어링, 메인 디자인을 담당합니다." },
];

// 토스처럼: 칸마다 위에 선, 왼쪽 작은 이름표(점 + 영어), 오른쪽 본문
function Section({ label, children, tone = "" }: { label: string; children: React.ReactNode; tone?: string }) {
  return (
    <section className={`border-t border-line py-[68px] ${tone}`}>
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-8 lg:grid-cols-[200px_1fr] lg:gap-10">
        <p className="flex h-fit items-center gap-2.5 pt-2 text-[15px] font-semibold text-muted lg:sticky lg:top-8">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-ink" />
          {label}
        </p>
        <div>{children}</div>
      </div>
    </section>
  );
}

export default function AboutPage() {
  return (
    <main className="flex w-full flex-1 flex-col bg-panel">
      {/* 맨 위 상단바 자리: 상단바(디자인1)가 이 위에 붙는다 */}

      {/* ① 히어로: 회사소개4.html 첫 부분 그대로 (크기·굵기·여백·위쪽 빛). 색만 사이트 강조색 */}
      <section className="relative overflow-hidden px-8 pt-[150px] pb-[140px] text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[-320px] left-1/2 h-[640px] w-[1200px] -translate-x-1/2 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_16%,transparent),transparent)]"
        />
        <h1 className="relative text-[clamp(48px,9vw,112px)] leading-[1.05] font-extrabold tracking-[-0.035em]">
          ABOUT <span className="text-accent">DːON</span>
        </h1>
        <p className="relative mt-[22px] text-[clamp(14px,1.6vw,20px)] font-semibold text-muted">DːON은 가게 자리를 찾는 사장님과 비어 있는 상가를 이어 주는 서비스예요.</p>
      </section>

      {/* ② Vision: 큰 문장 + 설명 + 숫자 */}
      <Section label="Vision">
        <h2 className="text-[42px] leading-[1.3] font-semibold tracking-tight">
          대구의 빈 상가를, 다시 문을 여는
          <br />
          <span className="text-accent">지역 자산</span>으로
        </h2>
        <p className="mt-6 max-w-3xl text-lg leading-relaxed text-muted">
          대구에는 빈 상가와 창업자가 모두 있지만, 서로 만나지 못하고 있습니다. 매물은 여러 곳에 흩어져 있고, 이 자리가 내 업종에
          맞는지 알려 주는 곳도 없습니다. DːON은 <strong className="font-medium text-ink">대구의 공실 매물을 한곳에 모으고</strong>{" "}
          <strong className="font-medium text-ink">업종별 적합도를 점수로 매겨</strong>, 내 업종에 맞는 자리를 근거와 함께 추천합니다.
        </p>
        <dl className="mt-8 flex gap-16">
          {STATS.map((stat) => (
            <div key={stat.label}>
              <dt className="sr-only">{stat.label}</dt>
              <dd>
                <span className="text-5xl font-semibold tracking-tight text-accent">{stat.value}</span>
                <span className="ml-1 text-xl font-medium text-accent">{stat.unit}</span>
                <span className="mt-1 block text-sm text-muted">{stat.label}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-faint">공실률 출처: 한국부동산원 R-ONE, 2026년 2분기 중대형 상가 기준 (전국 14.3%, 서울 9.7%). 매물은 3일마다 갱신합니다.</p>
      </Section>

      {/* ③ What we do: 번호 목록 */}
      <Section label="What we do">
        <h2 className="text-4xl leading-snug font-semibold tracking-tight">업종만 고르면, <span className="text-accent">점수와 근거</span>로 추천합니다</h2>
        <ol className="mt-6 grid gap-8 lg:grid-cols-4">
          {SERVICES.map((service) => (
            <li key={service.no} className="border-t border-line pt-6">
              <p className="text-sm font-medium text-faint">{service.no}</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-accent">{service.en}</p>
              <h3 className="mt-1 text-lg leading-snug font-medium break-keep">{service.title}</h3>
              <p className="mt-3 text-[15px] leading-relaxed break-keep text-muted">{service.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* ④ History: 왼쪽 질문 제목, 오른쪽 세로 타임라인 */}
      <Section label="History">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <h2 className="text-4xl leading-snug font-semibold tracking-tight">DːON이 던진 질문</h2>
            <p className="mt-6 text-2xl leading-snug font-medium break-keep text-accent">“이 자리, 내 업종에 맞을까?”</p>
            <p className="mt-3 text-base leading-relaxed break-keep text-muted">빈 자리도, 창업자도 있었지만 이 질문에 답해 주는 곳은 없었습니다. DːON은 이 질문에서 시작했습니다.</p>
          </div>
          <ol className="relative">
            <span aria-hidden="true" className="absolute top-3 bottom-3 left-[11px] w-px bg-line" />
            {HISTORY.map((item) => (
              <li key={item.key} className="relative pb-4 pl-11 last:pb-0">
                <span
                  aria-hidden="true"
                  className={`absolute top-0.5 left-0 size-6 rounded-full border-[3px] border-accent ${item.now ? "bg-accent" : "bg-panel"}`}
                />
                <p className="text-sm font-medium text-accent">{item.when}</p>
                <h3 className="mt-0.5 text-lg font-medium">{item.title}</h3>
                <p className="mt-0.5 text-[15px] leading-relaxed text-muted">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      {/* ⑤ Team: 흰 카드 4장 */}
      <Section label="Team">
        <h2 className="text-4xl leading-snug font-semibold tracking-tight"><span className="text-accent">DAX</span> 팀을 소개합니다.</h2>
        <ul className="mt-6 grid gap-4 lg:grid-cols-4">
          {TEAM.map((member) => (
            <li key={member.name} className="flex flex-col items-center rounded-3xl border border-line bg-panel px-5 py-4 text-center">
              <Image
                src={member.photo}
                alt={`${member.name} 캐릭터`}
                width={540}
                height={720}
                className="size-26 rounded-2xl border border-line bg-[#f1f3f6] object-cover object-[center_18%]"
              />
              <p className="mt-2.5 rounded-md bg-warn-soft px-2 py-0.5 text-base font-medium text-warn">{member.name}</p>
              <p className="mt-1 text-sm font-medium text-accent">{member.role}</p>
              <p className="mt-2 text-sm leading-relaxed break-keep text-muted">{member.line}</p>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}
