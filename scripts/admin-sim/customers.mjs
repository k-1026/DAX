// 시뮬레이션 고객 유형. 유형마다 하는 행동이 다르다. 숫자(weight)가 클수록 자주 나온다.
export const CUSTOMER_TYPES = {
  // 기본 4유형
  비회원: { weight: 10, guest: true },
  무료회원: { weight: 10 },
  구독회원: { weight: 6, pay: 'success' },
  탈퇴회원: { weight: 4, withdraw: true },
  // 행동 유형
  AI많이씀_회원: { weight: 4, aiHeavy: true },
  AI많이씀_구독: { weight: 3, pay: 'success', aiHeavy: true },
  담기많이_회원: { weight: 4, saver: true },
  담기많이_구독: { weight: 3, pay: 'success', saver: true },
  리뷰남김: { weight: 5, reviewer: true },
  메일수신거부: { weight: 3, mailOptOut: true },
  구독후탈퇴: { weight: 2, pay: 'success', withdraw: true },
  // 결제 유형
  결제실패: { weight: 4, pay: 'fail' },
  구독만료: { weight: 3, pay: 'expired' },
  재결제연장: { weight: 3, pay: 'renew' },
  해지예약: { weight: 3, pay: 'canceled' },
  환불: { weight: 2, pay: 'refund' },
  // 이상 데이터
  이름이메일없음_긴이름: { weight: 3, oddProfile: true },
  개인정보_긴리뷰: { weight: 4, oddReview: true },
};

/** 같은 번호(seed)면 매번 같은 고객이 나오게 하는 난수(결과를 다시 확인할 수 있게). */
export function makeRandom(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 모든 유형이 적어도 1명씩 나오게 한 뒤, 나머지는 비중대로 뽑는다. */
export function pickTypes(rand, count) {
  const names = Object.keys(CUSTOMER_TYPES);
  const picked = [...names];
  const total = names.reduce((sum, name) => sum + CUSTOMER_TYPES[name].weight, 0);
  while (picked.length < count) {
    let r = rand() * total;
    for (const name of names) {
      r -= CUSTOMER_TYPES[name].weight;
      if (r <= 0) { picked.push(name); break; }
    }
  }
  return picked.sort(() => rand() - 0.5);
}
