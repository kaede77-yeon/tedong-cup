import type { Match } from "./types";

export type ScoreValidation = { ok: true } | { ok: false; error: string };

/**
 * 경기 점수 검증.
 * - 일반: 1세트 6게임 선승제(5:5 타이브레이크). 한쪽이 정확히 6, 상대는 0~5 정수.
 * - 슈퍼타이: 10점 선취, 2점 차 승리 (예: 10:8, 14:12, 18:16).
 */
export function validateScore(a: unknown, b: unknown, { superTie = false }: { superTie?: boolean } = {}): ScoreValidation {
  if (!Number.isInteger(a) || !Number.isInteger(b)) {
    return { ok: false, error: "점수는 정수여야 합니다." };
  }
  const x = a as number;
  const y = b as number;
  if (superTie) {
    if (validSuperTie(x, y) || validSuperTie(y, x)) return { ok: true };
    return {
      ok: false,
      error: "슈퍼타이는 10점 선취(상대 0~8) 또는 듀스 후 2점 차 승리입니다. (예: 10:8, 14:12)",
    };
  }
  const valid = (w: number, l: number) => w === 6 && l >= 0 && l <= 5;
  if (valid(x, y) || valid(y, x)) return { ok: true };
  return { ok: false, error: "유효한 점수는 한쪽 6, 상대 0~5입니다. (예: 6:4)" };
}

/** 슈퍼타이 점수 상한 (오입력 방지) */
export const SUPER_TIE_MAX = 99;

/**
 * 슈퍼타이(10점 선취, 2점 차) 승리 점수인지.
 * 10:0~10:8 이거나, 9:9 이후 듀스가 되어 정확히 2점 차로 끝난 경우(11:9, 14:12 …).
 */
function validSuperTie(w: number, l: number): boolean {
  if (l < 0 || w > SUPER_TIE_MAX) return false;
  if (w === 10) return l <= 8;
  return w > 10 && w - l === 2;
}

export function isPlayed(m: Pick<Match, "scoreA" | "scoreB">): boolean {
  return m.scoreA !== null && m.scoreB !== null;
}
