import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyAiFailureMail, hasWeeklyAiFailures } from '../lib/ai/weekly-alert.ts';

test('실패가 하나라도 있을 때만 알린다', () => {
  assert.equal(hasWeeklyAiFailures({ classify: 0, group: 0 }), false);
  assert.equal(hasWeeklyAiFailures({ classify: 1, group: 0 }), true);
  assert.equal(hasWeeklyAiFailures({ classify: 0, group: 2 }), true);
});

test('알림 메일은 실패 횟수만 적고, 다음 주에 다시 처리된다고 안내한다', () => {
  const mail = buildWeeklyAiFailureMail('admin@example.com', { classify: 1, group: 0 });
  assert.equal(mail.to, 'admin@example.com');
  assert.equal(mail.subject, '[DːON 알림] 주간 AI 작업 일부 실패');
  assert.equal(
    mail.text,
    ['1. 리뷰 분류: 1번 실패', '2. 개선 후보 묶기: 실패 없음', '실패한 리뷰는 지워지지 않고 다음 주에 다시 처리됩니다.'].join('\n'),
  );
  assert.match(mail.html, /<li>리뷰 분류: 1번 실패<\/li>/);
  assert.match(mail.html, /<li>개선 후보 묶기: 실패 없음<\/li>/);
});
