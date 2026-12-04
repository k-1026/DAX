// 예약 실행용: 매주 월요일 새벽 3시 주간 실행 (알림함 → 피드백 분석 → 품질 평가 → 개선 제안)
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { alertsStep } from "@/lib/alerts/weekly";
import { GEMINI_CHECK_MODEL, GEMINI_MODEL, getGemini } from "@/lib/ai/gemini";
import { buildWeeklyAiFailureMail, hasWeeklyAiFailures, type WeeklyAiFailures } from "@/lib/ai/weekly-alert";
import { fakeClassifier, feedbackSteps } from "@/lib/feedback/analysis";
import { geminiClassifier } from "@/lib/feedback/gemini-classifier";
import { fakeGrouper, improvementSteps } from "@/lib/improvement/candidates";
import { geminiGrouper } from "@/lib/improvement/gemini-grouper";
import { createMailDeps } from "@/lib/mail/runtime";
import { runSteps, type PipelineCall } from "@/lib/pipeline/orchestrator";
import { qualityStep } from "@/lib/quality/report";
import { createServiceClient } from "@/lib/supabase/service";

function isAuthorized(header: string | null, secret: string) {
  if (!header?.startsWith("Bearer ")) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header.slice(7)), digest(secret));
}

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !isAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "인증에 실패했습니다." }, { status: 401 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "설정이 완료되지 않았습니다." }, { status: 503 });
  }

  const call: PipelineCall = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };

  const { data: runId, error } = await supabase.rpc("weekly_start_run");
  if (error) {
    return error.code === "23505"
      ? NextResponse.json({ error: "이미 실행 중인 주간 작업이 있습니다." }, { status: 409 })
      : NextResponse.json({ error: "주간 작업을 시작하지 못했습니다." }, { status: 500 });
  }

  const { deliver } = createMailDeps();
  const alertTo = (process.env.MONITOR_ALERT_TO ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);

  // 리뷰 분류: GEMINI_API_KEY가 있으면 Gemini(1차 gemini-3.5-flash-lite, 2차 확인 gemini-3.6-flash).
  // 키가 없으면 가짜 분류기를 쓴다. 가짜 결과는 시험용으로 표시되어 통계에서 빠진다.
  // 개선 후보 묶기: 키가 있으면 Gemini(별로예요 리뷰를 6개 사유로, 좋아요·긴급 3종은 묶지 않음). 없으면 가짜 묶기(시험용).
  // Gemini는 30초 기다리고 1번 더 묻는다. 그래도 실패한 횟수를 세어 두었다가 끝에 관리자에게 메일로 알린다(11/30 함께 정함).
  const useGemini = getGemini() !== null;
  const failures: WeeklyAiFailures = { classify: 0, group: 0 };
  const onClassifyFail = () => {
    failures.classify += 1;
  };
  const onGroupFail = () => {
    failures.group += 1;
  };
  const primary = useGemini ? geminiClassifier(GEMINI_MODEL, "gemini", onClassifyFail) : fakeClassifier("a");
  const secondary = useGemini ? geminiClassifier(GEMINI_CHECK_MODEL, "gemini-check", onClassifyFail) : fakeClassifier("b");
  const result = await runSteps(
    call,
    runId as string,
    [
      alertsStep(),
      ...feedbackSteps({ primary, secondary, alertTo, deliver }),
      qualityStep(),
      ...improvementSteps(useGemini ? geminiGrouper(onGroupFail) : fakeGrouper()),
    ],
  );

  if (hasWeeklyAiFailures(failures)) {
    for (const to of alertTo) {
      try {
        await deliver(buildWeeklyAiFailureMail(to, failures));
      } catch (cause) {
        console.error("주간 AI 실패 알림 메일 발송 실패:", cause instanceof Error ? cause.message : cause);
      }
    }
  }

  return NextResponse.json(
    { runId, status: result.status, step: result.step },
    { status: result.status === "failed" ? 500 : 200 },
  );
}
