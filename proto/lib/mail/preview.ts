// 메일 미리보기(iframe)용: 메일 안의 링크를 미리보기 칸 안이 아니라 새 탭에서 열리게 한다.
// 칸 안에서 열리면 로그인·입장 기록(쿠키)을 못 써서 입장 화면이나 로그아웃 화면이 뜬다.
export function previewHtml(html: string): string {
  return `<base target="_blank">${html}`;
}
