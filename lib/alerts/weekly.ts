// 알림함 주간 단계: 매주 월요일 주간 실행의 첫 단계로 지난 7일 매물 소식을 회원 알림함에 쌓는다.
// 실제 처리는 DB 함수 notifications_build_weekly 가 맡는다(같은 주에 다시 실행해도 중복 없음).
import type { Step } from "@/lib/pipeline/orchestrator";

export function alertsStep(): Step {
  return {
    key: "alerts_weekly",
    run: (call) => call("notifications_build_weekly", {}),
  };
}
