// 관리자 개요: 읽기만 한다(숫자·상태 요약). 개인정보는 보여 주지 않는다.
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { kstDaysSince, kstMonthDay } from "@/lib/admin/kst-days";
import { collectAttention } from "@/lib/admin/screen-advice";
import { AttentionBox } from "./_components/attention-box";
import { AdminBreakdownChart } from "./_components/breakdown-chart";

// 지금 시각을 쓰는 계산은 화면 함수 밖에 둔다. "오늘/며칠 전"은 한국 날짜 기준.
const daysSince = (date: Date) => kstDaysSince(date, Date.now());

type Tone = "ok" | "warn" | "bad" | "";
const toneText: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", "": "text-muted" };

function Tile({ label, value, hint, tone = "" }: { label: string; value: string; hint?: string; tone?: Tone }) {
  return (
    <div className="admin-metric">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5">
        <span className="text-xl font-medium">{value}</span>
        {hint && <span className={`ml-1.5 text-xs ${toneText[tone]}`}>{hint}</span>}
      </p>
    </div>
  );
}

function kstMonthStart() {
  const kst = new Date(Date.now() + 9 * 3_600_000);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1) - 9 * 3_600_000).toISOString();
}

async function AdminOverviewContent() {
  await connection();
  const supabase = await createClient();
  const monthStart = kstMonthStart();

  const [attention, health, refresh, running, mailAll, mailSent, mailFailed, candidates, urgent] = await Promise.all([
    collectAttention(supabase),
    supabase.from("health_checks").select("check_key, ok, detail, checked_at").order("id", { ascending: false }).limit(60),
    supabase.from("agent_runs").select("status, started_at, finished_at").eq("run_type", "refresh").order("started_at", { ascending: false }).limit(1),
    supabase.from("agent_runs").select("id", { count: "exact", head: true }).eq("status", "running"),
    supabase.from("email_sends").select("id", { count: "exact", head: true }).gte("created_at", monthStart),
    supabase.from("email_sends").select("id", { count: "exact", head: true }).gte("created_at", monthStart).eq("status", "sent"),
    supabase.from("email_sends").select("id", { count: "exact", head: true }).gte("created_at", monthStart).eq("status", "failed"),
    supabase.from("improvement_candidates").select("id", { count: "exact", head: true }).eq("status", "candidate").eq("is_test", false),
    supabase.from("improvement_candidates").select("id", { count: "exact", head: true }).eq("status", "candidate").eq("is_test", false).eq("urgent", true),
  ]);

  // 점검 항목별 가장 최근 결과
  const latest = new Map<string, { ok: boolean; detail: string }>();
  for (const row of health.data ?? []) if (!latest.has(row.check_key)) latest.set(row.check_key, { ok: row.ok, detail: row.detail });
  const failing = [...latest.entries()].filter(([, v]) => !v.ok);

  // 마지막 매물 갱신(성공한 것 기준이 아니라 가장 최근 실행)
  const last = refresh.data?.[0];
  const lastAt = last ? new Date(last.finished_at ?? last.started_at) : null;
  const days = lastAt ? daysSince(lastAt) : null;
  const lastText = lastAt ? kstMonthDay(lastAt) : "기록 없음";
  const refreshTone: Tone = last?.status === "failed" ? "bad" : days !== null && days > 3 ? "bad" : days !== null ? "ok" : "warn";

  const sent = mailSent.count ?? 0;
  const total = mailAll.count ?? 0;
  const failed = mailFailed.count ?? 0;
  const rate = total > 0 ? `성공 ${Math.round((sent / total) * 100)}%` : "";

  return (
    <>
      <section className="admin-metric-panel card p-4">
        <h2 className="mb-2.5 text-[0.9375rem] font-medium">오늘 한눈에</h2>
        <div data-admin-metrics className="grid gap-3">
          <Tile label="시스템 상태" value={latest.size === 0 ? "기록 없음" : failing.length === 0 ? "정상" : `${failing.length}곳 이상`} tone={failing.length ? "bad" : latest.size ? "ok" : "warn"} hint={latest.size ? `${latest.size}개 점검` : ""} />
          <Tile label="마지막 매물 갱신" value={lastText} hint={days === null ? "" : days === 0 ? "오늘" : `${days}일 전`} tone={refreshTone} />
          <Tile label="실행 중 에이전트" value={`${running.count ?? 0}개`} tone={(running.count ?? 0) > 0 ? "ok" : ""} hint={(running.count ?? 0) > 0 ? "가동 중" : "모두 대기"} />
          <Tile label="이번 달 메일" value={`${total}건`} hint={failed > 0 ? `실패 ${failed}건` : rate} tone={failed > 0 ? "warn" : "ok"} />
          <Tile label="새 개선 제안" value={`${candidates.count ?? 0}건`} hint={(urgent.count ?? 0) > 0 ? `긴급 ${urgent.count}건` : ""} tone={(urgent.count ?? 0) > 0 ? "bad" : ""} />
        </div>
      </section>

      <section data-admin-width="half" className="admin-spotlight card p-4">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[0.9375rem] font-medium">시스템 점검 현황</h2>
          <Link href="/admin/agents" className="rounded-full border border-line px-3 py-1 text-xs text-accent">실행 기록 보기</Link>
        </div>
        {latest.size === 0 ? <p className="text-sm text-muted">아직 시스템 점검 기록이 없어요.</p> : <>
          <div className="admin-overview-health">
            <div className="admin-overview-ratio"><strong>{latest.size - failing.length}</strong><span>/ {latest.size}</span></div>
            <div><p className="font-medium">{failing.length ? "확인이 필요한 점검이 있어요" : "모든 점검 항목이 정상이에요"}</p><p className="text-muted">정상 {latest.size - failing.length}개 · 확인 필요 {failing.length}개</p></div>
          </div>
          <div className="admin-overview-progress" role="img" aria-label={`시스템 점검 ${latest.size}개 중 정상 ${latest.size - failing.length}개, 확인 필요 ${failing.length}개`}>
            <div className="bg-ok" style={{ width: `${(latest.size - failing.length) / latest.size * 100}%` }} />
            <div className="bg-bad" style={{ width: `${failing.length / latest.size * 100}%` }} />
          </div>
        </>}
      </section>

      <section data-admin-width="half" className="card p-4">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[0.9375rem] font-medium">이번 달 메일 결과</h2>
          <Link href="/admin/mail" className="rounded-full border border-line px-3 py-1 text-xs text-accent">자세히 보기</Link>
        </div>
        {total === 0 ? <p className="text-sm text-muted">이번 달 메일 발송 기록이 없어요.</p> : <AdminBreakdownChart items={[
          { label: "발송 성공", value: sent, tone: "ok" },
          { label: "발송 실패", value: failed, tone: "bad" },
          { label: "그 외 상태", value: Math.max(0, total - sent - failed), tone: "muted" },
        ]} />}
      </section>

      <AttentionBox groups={attention} />
      <div className="admin-overview-links">
        <Link href="/admin/listings">매물 갱신 확인 <span aria-hidden="true">→</span></Link>
        <Link href="/admin/quality">개선 후보 검토 <span aria-hidden="true">→</span></Link>
        <Link href="/admin/users">사용자 현황 보기 <span aria-hidden="true">→</span></Link>
      </div>
    </>
  );
}

export default function AdminOverview() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">불러오는 중…</p>}>
      <AdminOverviewContent />
    </Suspense>
  );
}
