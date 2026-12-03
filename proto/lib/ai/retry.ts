// AI 호출을 다시 할지, 얼마나 기다릴지 정하는 규칙(외부 연결 없음, 테스트용으로 따로 둔다).

/** 다시 물어볼 만한 오류인가: 시간 초과(408), 요청이 너무 많음(429), 제공사 서버 오류(5xx), 응답 없음(시간 초과·연결 끊김). */
export function isRetryableStatus(status: number | undefined): boolean {
  if (status === undefined) return true;
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/** n번째 다시 묻기 전에 기다리는 시간: 1초, 2초, 4초…(최대 8초) */
export function retryDelayMs(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 8000);
}
