import type { MetadataRoute } from "next";

/** 홈 화면에 앱으로 설치(PWA)할 때 쓰는 웹 앱 매니페스트 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "테동회 대회관리",
    short_name: "테동회",
    description: "테동회 월례대회 대진표, 실시간 순위, 역대 기록",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#000b4b",
    theme_color: "#000b4b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
