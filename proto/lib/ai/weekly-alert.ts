// 주 1회 AI 작업(리뷰 분류·개선 후보 묶기)이 다시 시도해도 실패했을 때 관리자에게 보내는 알림 메일 (11/30 함께 정함).
// 리뷰 글은 넣지 않고 실패 횟수만 적는다.
// 시험(tests/weekly-alert.test.mjs)에서 바로 불러 쓰도록 값 import 없이 만든다.
import type { MailMessage } from "../mail/batch";

export type WeeklyAiFailures = {
  /** 리뷰 분류(1차·2차 확인 포함)에서 끝내 실패한 횟수 */
  classify: number;
  /** 개선 후보 묶기에서 끝내 실패한 횟수 */
  group: number;
};

export function hasWeeklyAiFailures(failures: WeeklyAiFailures): boolean {
  return failures.classify > 0 || failures.group > 0;
}

export function buildWeeklyAiFailureMail(to: string, failures: WeeklyAiFailures): MailMessage {
  const count = (n: number) => (n > 0 ? `${n}번 실패` : "실패 없음");
  const lines = [
    `1. 리뷰 분류: ${count(failures.classify)}`,
    `2. 개선 후보 묶기: ${count(failures.group)}`,
    "실패한 리뷰는 지워지지 않고 다음 주에 다시 처리됩니다.",
  ];
  return {
    to,
    subject: "[DːON 알림] 주간 AI 작업 일부 실패",
    text: lines.join("\n"),
    html: `<ol>${lines
      .slice(0, 2)
      .map((text) => `<li>${text.replace(/^\d\. /, "")}</li>`)
      .join("")}</ol><p>${lines[2]}</p>`,
  };
}
