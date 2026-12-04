// 시험 사이트 입장 확인 → 로그인 상태 갱신 → 첫 방문 소개 화면 연결.
import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateExempt, gatePassword, gateToken } from "@/lib/gate";
import { updateSession } from "@/lib/supabase/proxy";

const INTRO_COOKIE = "don_intro_seen";

export async function proxy(request: NextRequest) {
  // 시험 사이트 입장 비밀번호(SITE_GATE_PASSWORD가 있을 때만)
  const password = gatePassword();
  const { pathname, search } = request.nextUrl;
  if (password && !gateExempt(pathname)) {
    const cookie = request.cookies.get(GATE_COOKIE)?.value;
    if (cookie !== (await gateToken(password))) {
      const url = request.nextUrl.clone();
      url.pathname = "/gate";
      url.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(url);
    }
  }
  const response = await updateSession(request);
  // 입장/필수 동의 이동과 서버 액션은 기존 흐름을 유지한다.
  if (response.headers.has("location") || (request.method !== "GET" && request.method !== "HEAD")) return response;
  if (request.headers.has("next-router-prefetch") || request.headers.get("purpose") === "prefetch") return response;

  // 소개 화면을 실제로 열면 브라우저 세션 동안 기억한다.
  // 스위치(/)와 업종 카드(/?category_id=...)가 소개 화면으로 되돌아가지 않는다.
  if (pathname === "/intro" && request.method === "GET") {
    response.cookies.set(INTRO_COOKIE, "1", {
      path: "/", httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:",
    });
    return response;
  }

  const conditions = new URLSearchParams(request.nextUrl.searchParams);
  conditions.delete("_rsc");
  if (pathname === "/" && conditions.size === 0 && request.cookies.get(INTRO_COOKIE)?.value !== "1") {
    const url = request.nextUrl.clone();
    url.pathname = "/intro";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }
  return response;
}

export const config = {
  matcher: [
    // 이미지·CSS 같은 정적 파일은 제외
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
