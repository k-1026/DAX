// 요금제 안내 화면 (로그인 없이 볼 수 있다)
// 비회원·무료 회원·구독을 비교해 고르는 곳. 결제는 /subscribe 에서 한다.
// 숫자는 이용약관 제4조 표(lib/legal/documents.ts)와 같게 맞춘다. 약관이 바뀌면 이 화면도 같이 바꾼다.
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "요금제 | DːON" };

type Plan = {
  name: string;
  tagline: string;
  price: string;
  unit?: string;
  cta: { label: string; href: string };
  lead: string;
  features: string[];
  best?: boolean;
};

const PLANS: Plan[] = [
  {
    name: "비회원",
    tagline: "가입 없이 둘러보기",
    price: "0원",
    cta: { label: "공실 찾아보기", href: "/" },
    lead: "가입 없이 쓸 수 있어요",
    features: ["추천 상위 3곳 보기", "지도에 상위 3곳 표시", "AI 기능 전체 3회"],
  },
  {
    name: "무료 회원",
    tagline: "로그인만 하면",
    price: "0원",
    cta: { label: "무료로 가입하기", href: "/login" },
    lead: "비회원 기능에 더해",
    features: [
      "공개된 매물 전체 · 정렬",
      "지도 전체 보기",
      "담기 3곳",
      "나란히 비교 2곳",
      "AI 기능 하루 5회",
      "추천 메일 가입 후 1회",
    ],
  },
  {
    name: "구독",
    tagline: "좋은 자리를 먼저",
    price: "9,900원",
    unit: "/ 월",
    cta: { label: "구독하기", href: "/subscribe" },
    lead: "무료 회원 기능에 더해",
    features: [
      "새 상위 매물 24시간 먼저 보기",
      "담기 제한 없음",
      "나란히 비교 5곳",
      "AI 기능 하루 20회",
      "조건 매물 · 관심 매물 변동 메일 (월 최대 10통)",
      "조건에 맞는 새 매물 브라우저 알림",
    ],
    best: true,
  },
];

type Cell = string | { text: string; strong?: boolean; hint?: string } | null;
type Row = { label: string; hint?: string; cells: [Cell, Cell, Cell] };
type Group = { title: string; rows: Row[] };

const COMPARE: Group[] = [
  {
    title: "매물 찾기",
    rows: [
      { label: "매물 보기", cells: ["추천 상위 3곳", "공개된 매물 전체", "전체"] },
      { label: "새 상위 매물 먼저 보기", cells: [null, null, { text: "24시간 먼저", strong: true }] },
      { label: "정렬", cells: [null, "✓", "✓"] },
      { label: "지도", cells: ["상위 3곳만", "✓", "✓"] },
    ],
  },
  {
    title: "모으고 비교하기",
    rows: [
      { label: "담기", cells: [null, "3곳", { text: "제한 없음", strong: true }] },
      { label: "나란히 비교", cells: [null, "2곳", { text: "5곳", strong: true }] },
    ],
  },
  {
    title: "AI 기능",
    rows: [
      {
        label: "문장으로 찾기 · AI 상담",
        hint: "결과는 참고용이에요",
        cells: ["전체 3회", "하루 5회", { text: "하루 20회", strong: true }],
      },
    ],
  },
  {
    title: "알림",
    rows: [
      {
        label: "추천 메일",
        hint: "수신에 동의한 경우",
        cells: [null, "가입 후 1회", { text: "월 최대 10통", hint: "조건 매물 · 관심 매물 변동" }],
      },
      {
        label: "브라우저 알림",
        hint: "직접 켠 경우",
        cells: [null, "시험 알림만", { text: "새 매물 알림", hint: "밤에는 보내지 않아요" }],
      },
    ],
  },
];

const FAQ = [
  {
    q: "자동으로 다시 결제되나요?",
    a: "아니요. 결제한 때부터 1개월 동안 쓸 수 있고, 자동으로 다시 결제되지 않아요. 기간 중에 다시 결제하면 남은 기간 뒤로 1개월이 늘어나요.",
  },
  {
    q: "환불은 어떻게 받나요?",
    a: "결제일부터 7일 안에 청약을 철회할 수 있어요. 유료 기능을 쓰지 않았다면 전액, 썼다면 쓴 날만큼 빼고 돌려 드려요. 환불은 3영업일 안에 처리해요.",
  },
  {
    q: "해지하면 바로 못 쓰나요?",
    a: "아니요. 이미 결제한 기간이 끝날 때까지 계속 쓸 수 있어요.",
  },
  {
    q: "구독하면 추천 순위가 올라가나요?",
    a: "아니요. 추천 점수와 순위는 모든 회원에게 같은 기준으로 계산돼요.",
  },
];

const button =
  "inline-flex w-full items-center justify-center rounded-full border px-4 py-2.5 text-sm font-medium transition-colors";
const buttonBase = `${button} border-line bg-panel text-ink hover:bg-soft`;
const buttonAccent = `${button} border-accent bg-accent text-panel hover:opacity-90`;
const smallButton = "inline-flex items-center justify-center rounded-full border px-3.5 py-1.5 text-xs font-medium";

function Check({ accent }: { accent?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${
        accent ? "border-accent bg-accent text-panel" : "border-line bg-soft text-muted"
      }`}
    >
      <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 8.2l3 3 6-6" />
      </svg>
    </span>
  );
}

// 비교표 칸: 요금제 칸은 모두 가운데 정렬, 세로선은 요금제 칸 사이에만 (기능 칸과 비회원 칸 사이는 표의 nth-child(2) 규칙으로 뺌)
const colLine = "border-l border-line";

function CompareCell({ cell, best }: { cell: Cell; best?: boolean }) {
  const base = `${colLine} px-4 py-3 text-center align-middle ${best ? "font-medium text-accent" : ""}`;
  if (cell === null)
    return (
      <td className={`${base} text-faint`}>
        <span aria-label="없음">—</span>
      </td>
    );
  if (cell === "✓")
    return (
      <td className={base}>
        <span className="sr-only">있음</span>
        <span className="inline-flex">
          <Check accent={best} />
        </span>
      </td>
    );
  const text = typeof cell === "string" ? cell : cell.text;
  const strong = typeof cell !== "string" && cell.strong;
  const hint = typeof cell !== "string" ? cell.hint : undefined;
  return (
    <td className={base}>
      <span className={strong ? "font-medium" : ""}>{text}</span>
      {hint && <span className="mt-0.5 block text-xs text-faint">{hint}</span>}
    </td>
  );
}

export default function PricingPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6">
      {/* 맨 위 상단바 자리: 나중에 상단바(디자인1)를 합칠 때 이 위치에 둔다 */}

      {/* 제목 */}
      <div className="mt-10 text-center">
        <h1 className="text-6xl font-semibold tracking-tight">Pricing</h1>
        <p className="mt-3 text-base text-muted">대구의 빈 상가에 불이 켜질 때까지, 함께 찾아요.</p>
      </div>

      {/* 카드 3장 */}
      {/* 떨어진 카드 3장. 구독 카드만 강조색 테두리 + 위 "추천" 띠로 조금 더 높게 보인다 */}
      <div className="mt-12 grid gap-5 lg:grid-cols-3">
        {PLANS.map((plan) => (
          <section
            key={plan.name}
            aria-label={plan.name}
            className={`flex flex-col overflow-hidden rounded-2xl bg-panel ${
              plan.best ? "border-2 border-accent" : "border border-line lg:mt-8"
            }`}
          >
            {plan.best && (
              <p className="bg-accent py-1.5 text-center text-xs font-medium text-panel">추천</p>
            )}
            <div className="flex flex-col gap-5 p-7">
              <div>
                <h2 className={`text-lg font-medium ${plan.best ? "text-accent" : ""}`}>{plan.name}</h2>
                <p className="mt-1 text-sm text-muted">{plan.tagline}</p>
              </div>
              <p className="text-4xl font-medium tracking-tight">
                {plan.price}
                {plan.unit && <span className="ml-1 text-sm font-normal tracking-normal text-muted">{plan.unit}</span>}
              </p>
              <Link href={plan.cta.href} className={plan.best ? buttonAccent : buttonBase}>
                {plan.cta.label}
              </Link>
              <p className="text-xs text-faint">{plan.lead}</p>
              <ul className="flex flex-col gap-3 text-sm">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2.5">
                    <Check accent={plan.best} />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>

      <p className="mt-5 text-center text-xs text-faint">
        자동 결제 없어요 <span aria-hidden="true">·</span> 7일 안에 청약 철회 가능{" "}
        <span aria-hidden="true">·</span> 구독해도 추천 순위는 똑같아요
      </p>

      {/* 기능 자세히 비교하기 */}
      <section aria-labelledby="compare-title" className="mt-28">
        <h2 id="compare-title" className="text-center text-3xl font-medium tracking-tight">기능 자세히 비교하기</h2>
        <p className="mt-3 text-center text-base text-muted">요금제마다 쓸 수 있는 기능을 한눈에 비교해 보세요. 이용약관 제4조의 기준과 같아요.</p>
        <div className="mt-10 overflow-x-auto rounded-2xl border border-line bg-panel">
          <table className="w-full min-w-[640px] table-fixed border-collapse text-sm [&_tr>*:nth-child(2)]:border-l-0">
            <thead>
              <tr>
                <th className="w-[31%] px-6 py-5 text-left align-middle text-base font-medium">기능</th>
                {PLANS.map((plan) => (
                  <th
                    key={plan.name}
                    // 구독 칸 강조: 머리칸 위에 굵은 파란 띠, 아래 값은 파란 글자 (CompareCell)
                    className={`${colLine} relative px-4 py-5 text-center align-middle font-normal`}
                  >
                    {plan.best && (
                      // 띠를 칸 너비보다 조금 좁게 두어 상자의 둥근 모서리에 잘리지 않게 한다
                      <span aria-hidden="true" className="absolute inset-x-5 top-0 h-1 rounded-b-full bg-accent" />
                    )}
                    <span className={`block text-base font-medium ${plan.best ? "text-accent" : ""}`}>{plan.name}</span>
                    <span className="mb-2 block text-xs text-muted">
                      {plan.price}
                      {plan.unit ? ` ${plan.unit}` : ""}
                    </span>
                    <Link
                      href={plan.cta.href}
                      className={`${smallButton} ${
                        plan.best ? "border-accent bg-accent text-panel hover:opacity-90" : "border-line bg-panel hover:bg-soft"
                      }`}
                    >
                      {plan.best ? "구독하기" : plan.name === "비회원" ? "둘러보기" : "가입하기"}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((group) => [
                // 그룹 이름 줄: 옅은 회색 띠로 한 덩어리의 시작을 알린다. 그룹 안의 줄 사이에는 가로선을 두지 않는다
                <tr key={group.title} className="border-y border-line bg-soft">
                  <td colSpan={4} className="px-6 py-2.5 text-left text-[15px] font-medium">
                    {group.title}
                  </td>
                </tr>,
                ...group.rows.map((row) => (
                  <tr key={row.label}>
                    <td className="px-6 py-3 text-left align-middle text-muted">
                      {row.label}
                      {row.hint && <span className="block text-xs text-faint">{row.hint}</span>}
                    </td>
                    {row.cells.map((cell, index) => (
                      <CompareCell key={index} cell={cell} best={index === 2} />
                    ))}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      </section>

      {/* 요금제 질문 */}
      <section aria-labelledby="faq-title" className="mb-10 mt-28">
        <h2 id="faq-title" className="text-center text-3xl font-medium tracking-tight">요금제 질문</h2>
        <p className="mt-3 text-center text-base text-muted">결제·환불·해지에 대해 자주 묻는 질문이에요.</p>
        <div className="mt-10 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {FAQ.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 font-medium hover:bg-soft [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden="true" className="text-lg font-normal text-faint group-open:hidden">+</span>
                <span aria-hidden="true" className="hidden text-lg font-normal text-faint group-open:inline">−</span>
              </summary>
              <p className="px-6 pb-4 text-sm leading-7 text-muted">{item.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          더 궁금한 점은{" "}
          <Link href="/report" className="text-accent underline">
            고객센터
          </Link>
          에서 찾아보세요.
        </p>
      </section>
    </main>
  );
}
