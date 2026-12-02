import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/server/auth";

/** 인증 없이 허용하는 쓰기 API: 로그인, 회원 기기의 알림 구독 등록/해제 */
const PUBLIC_WRITE_APIS = new Set(["/api/auth/session", "/api/push/subscriptions"]);
/** 인증 없이 허용하는 쓰기 API (경로 패턴): 진행 중 대회의 경기 점수 입력. 세부 제한은 Route Handler에서 검증 */
const PUBLIC_WRITE_PATTERNS: { method: string; path: RegExp }[] = [
  { method: "PATCH", path: /^\/api\/groups\/[^/]+\/matches\/[^/]+$/ },
];

const isPublicWrite = (method: string, pathname: string) =>
  PUBLIC_WRITE_APIS.has(pathname) || PUBLIC_WRITE_PATTERNS.some((p) => p.method === method && p.path.test(pathname));

/**
 * 관리자 보호 (1차 방어). 각 쓰기 Route Handler도 requireAdmin()으로 다시 검증한다.
 * - /api/** 의 쓰기(POST/PATCH/PUT/DELETE): PUBLIC_WRITE_APIS·PUBLIC_WRITE_PATTERNS를 제외하고 401
 * - /admin/** 페이지: 로그인 페이지를 제외하고 /admin/login 으로 리다이렉트
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const authed = verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname.startsWith("/api/")) {
    const isWrite = req.method !== "GET" && req.method !== "HEAD";
    if (isWrite && !isPublicWrite(req.method, pathname) && !authed) {
      return Response.json({ error: "관리자 인증이 필요합니다." }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !authed) {
    const url = new URL("/admin/login", req.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/admin/:path*"],
};
