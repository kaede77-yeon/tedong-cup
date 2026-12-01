"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { COLOR_MODE_KEY, type ColorMode } from "@/lib/colorMode";

/** <html data-mode> 변화를 구독 (첫 화면 스크립트·기기 설정 변경·버튼 모두 반영) */
function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
  return () => obs.disconnect();
}
const getMode = (): ColorMode => (document.documentElement.dataset.mode === "dark" ? "dark" : "light");
const getServerMode = (): ColorMode | null => null; // 서버에서는 알 수 없음 → 하이드레이션 후 표시

/** 상단 헤더의 다크/일반 모드 전환 버튼 (이 기기에만 저장) */
export function ModeButton() {
  const mode = useSyncExternalStore(subscribe, getMode, getServerMode);

  function toggle() {
    const next: ColorMode = mode === "dark" ? "light" : "dark";
    document.documentElement.dataset.mode = next;
    try {
      localStorage.setItem(COLOR_MODE_KEY, next);
    } catch {
      // 저장이 막힌 브라우저에서는 이번 방문에만 적용
    }
  }

  const dark = mode === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={mode === null}
      className="-my-1 grid size-10 place-items-center rounded-full text-muted transition hover:text-ink active:scale-[0.95]"
      aria-label={dark ? "일반 모드로 전환" : "다크 모드로 전환"}
      title={dark ? "일반 모드" : "다크 모드"}
    >
      {mode === null ? (
        <span className="size-[22px]" />
      ) : dark ? (
        <Sun className="size-[22px]" aria-hidden />
      ) : (
        <Moon className="size-[22px]" aria-hidden />
      )}
    </button>
  );
}
