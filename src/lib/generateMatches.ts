import { codeLabel, codesFor, getSchedule, isSupported, seedCodesFor } from "./hanulRules";
import type { Match, MatchMethod, Participant, Side } from "./types";

export type Rng = () => number;

/** Fisher–Yates 셔플 (원본 불변). rng 주입으로 테스트 결정성 확보 */
export function shuffle<T>(arr: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface EntryInput {
  memberId: string | null;
  displayName: string;
  /** AB 방식에서 필수 */
  side?: Side;
  /** 한울AA 시드 배정: 이 번호로 고정 (규칙표의 시드 번호만 허용) */
  seedCode?: string;
}

/**
 * 참가자에게 한울 코드(순번)를 무작위 배정한다.
 * AB 방식은 A조/B조 각각의 코드 범위 안에서 따로 섞는다.
 * AA 방식에서 seedCode를 지정한 참가자는 그 번호로 고정하고, 나머지만 남은 번호에 무작위 배정한다.
 */
export function assignCodes(
  method: MatchMethod,
  size: number,
  entries: EntryInput[],
  rng: Rng = Math.random,
): Participant[] {
  if (!isSupported(method, size)) {
    throw new Error(`${method === "HANUL_AA" ? "한울AA" : "한울AB"} 방식은 ${size}명을 지원하지 않습니다.`);
  }
  if (entries.length !== size) {
    throw new Error(`참가자가 ${entries.length}명입니다. ${size}명이 필요합니다.`);
  }
  const keys = entries.map((e) => e.memberId ?? `guest:${e.displayName.trim()}`);
  if (new Set(keys).size !== keys.length) {
    throw new Error("중복된 참가자가 있습니다.");
  }

  const codes = codesFor(method, size);
  const seeded = entries.filter((e) => e.seedCode);
  if (seeded.length > 0) {
    if (method !== "HANUL_AA") throw new Error("시드 배정은 한울AA 방식에서만 사용할 수 있습니다.");
    const allowed = seedCodesFor(method, size);
    if (allowed.length === 0) throw new Error(`${size}명은 시드 배정을 지원하지 않습니다.`);
    const bad = seeded.find((e) => !allowed.includes(e.seedCode!));
    if (bad) throw new Error(`${size}명의 시드 번호는 ${allowed.map(codeLabel).join(", ")}번입니다. (${bad.seedCode} 불가)`);
    if (new Set(seeded.map((e) => e.seedCode)).size !== seeded.length) throw new Error("같은 시드 번호에 두 명을 배정할 수 없습니다.");
  }

  if (method === "HANUL_AA") {
    const fixed = new Map(seeded.map((e) => [e.seedCode!, e]));
    const rest = shuffle(
      entries.filter((e) => !e.seedCode),
      rng,
    );
    let i = 0;
    return codes.map(({ code }) => toParticipant(code, undefined, fixed.get(code) ?? rest[i++]));
  }

  const result: Participant[] = [];
  for (const side of ["A", "B"] as const) {
    const sideEntries = entries.filter((e) => e.side === side);
    const sideCodes = codes.filter((c) => c.side === side);
    if (sideEntries.length !== sideCodes.length) {
      throw new Error(`${side}그룹은 ${sideCodes.length}명이어야 합니다. (현재 ${sideEntries.length}명)`);
    }
    const shuffled = shuffle(sideEntries, rng);
    sideCodes.forEach(({ code }, i) => result.push(toParticipant(code, side, shuffled[i])));
  }
  return result;
}

function toParticipant(code: string, side: Side | undefined, e: EntryInput): Participant {
  const p: Participant = { code, memberId: e.memberId, displayName: e.displayName.trim() };
  if (side) p.side = side;
  return p;
}

/** 규칙표에 따라 전체 경기 목록(점수 미입력)을 만든다 */
export function generateMatches(method: MatchMethod, size: number): Match[] {
  return getSchedule(method, size).map((s) => ({
    order: s.order,
    teamA: s.teamA,
    teamB: s.teamB,
    scoreA: null,
    scoreB: null,
  }));
}
