import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { LogoIcon } from "@/components/LogoIcon";
import { ModeButton } from "@/components/ModeButton";
import { PushButton } from "@/components/PushButton";
import { COLOR_MODE_SCRIPT } from "@/lib/colorMode";
import { getCachedSiteTheme } from "@/server/theme";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "테동회 월례대회", template: "%s · 테동회" },
  description: "테동회 월례대회 대진표, 실시간 순위, 역대 기록",
  // iOS 홈 화면에 추가했을 때 앱 이름과 전체화면 실행
  appleWebApp: { capable: true, title: "테동회", statusBarStyle: "default" },
};

/** 브라우저 상단 색(themeColor)도 선택된 테마의 배경색에 맞춘다 */
const THEME_COLOR = {
  default: { light: "#f7f7fb", dark: "#0b0d14" },
  nike: { light: "#ffffff", dark: "#0d0d0d" },
} as const;

export async function generateViewport(): Promise<Viewport> {
  const c = THEME_COLOR[await getCachedSiteTheme()];
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: c.light },
      { media: "(prefers-color-scheme: dark)", color: c.dark },
    ],
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // 관리자가 선택한 사이트 테마 (캐시됨 → 정적 셸에 포함, 첫 화면부터 적용)
  const theme = await getCachedSiteTheme();
  return (
    // data-mode는 아래 인라인 스크립트가 그리기 전에 지정하므로 서버 결과와 다를 수 있다
    <html lang="ko" className="h-full" data-theme={theme} data-mode="light" suppressHydrationWarning>
      <head>
        {/* 다크/일반 모드: 저장된 선택 또는 기기 설정을 첫 화면 전에 적용 (깜빡임 방지) */}
        <script dangerouslySetInnerHTML={{ __html: COLOR_MODE_SCRIPT }} />
      </head>
      <body className="min-h-full antialiased">
        <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/80 px-4 backdrop-blur-md">
            <Link href="/" className="flex min-w-0 items-center gap-2 text-[20px] font-bold tracking-tight">
              <LogoIcon />
              <span className="truncate">테동회 대회관리</span>
            </Link>
            <div className="-mr-1.5 flex shrink-0 items-center">
              <ModeButton />
              <PushButton />
              <Link
                href="/admin"
                className="-my-1 ml-1 inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-3.5 text-sm whitespace-nowrap font-semibold text-ink shadow-xs transition hover:border-primary hover:text-primary-text active:scale-[0.97]"
              >
                관리자
              </Link>
            </div>
          </header>
          <main className="flex-1 pb-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
