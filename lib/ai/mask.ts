// AI에게 보내기 전에 이메일·전화번호를 가린다(서버·브라우저 공용, 외부 연결 없음).
// 리뷰 글을 저장할 때 쓰는 규칙(supabase/migrations/20261119000600_listing_feedback.sql)과 같은 표시를 쓴다.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?<![0-9])(01[016789]|02|0[3-6][1-5]|070|050[0-9]?)[-. )]?[0-9]{3,4}[-. ]?[0-9]{4}(?![0-9])/g;

export function maskPersonalInfo(text: string): string {
  return text.replace(EMAIL, "(이메일)").replace(PHONE, "(전화번호)");
}
