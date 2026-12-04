// 한국 날짜 기준으로 며칠 전인지 센다. (24시간이 안 지났어도 날짜가 바뀌었으면 1일 전)
const DAY = 86_400_000;
const KST = 9 * 3_600_000;

/** 한국 시각 기준 날짜 번호 (하루에 1씩 커진다) */
const kstDayNumber = (ms: number) => Math.floor((ms + KST) / DAY);

/** date가 한국 날짜로 며칠 전인지. 같은 날이면 0, 어제면 1. */
export function kstDaysSince(date: Date, now = Date.now()) {
  return Math.max(0, kstDayNumber(now) - kstDayNumber(date.getTime()));
}

/** 한국 날짜 "12/3" */
export function kstMonthDay(date: Date) {
  const d = new Date(date.getTime() + KST);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}
