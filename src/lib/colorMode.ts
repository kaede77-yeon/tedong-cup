/** 화면 밝기 모드 (다크/일반). <html data-mode>로 적용하고 이 기기의 localStorage에 기억한다 */
export type ColorMode = "light" | "dark";

export const COLOR_MODE_KEY = "color-mode";

/**
 * <head>에서 첫 화면을 그리기 전에 실행하는 스크립트.
 * 저장된 선택이 있으면 그것을, 없으면 기기 설정(prefers-color-scheme)을 따르고,
 * 선택이 없는 동안에는 기기 설정이 바뀔 때 함께 바뀐다.
 */
export const COLOR_MODE_SCRIPT = `(function(){try{var k=${JSON.stringify(COLOR_MODE_KEY)},d=document.documentElement,q=matchMedia("(prefers-color-scheme: dark)");function a(){var m=null;try{m=localStorage.getItem(k)}catch(e){}d.setAttribute("data-mode",m==="dark"||m==="light"?m:q.matches?"dark":"light")}a();q.addEventListener("change",a)}catch(e){}})()`;
