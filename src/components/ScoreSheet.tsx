"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { validateScore } from "@/lib/score";
import type { Match } from "@/lib/types";
import type { GroupView } from "@/server/repo";
import { Sheet, StepLabel } from "./Sheet";
import { Button } from "./ui";

/**
 * 점수 입력 바텀시트.
 * 1) 이긴 팀을 탭 → 6 자동 입력  2) 진 팀 점수 0~5 탭  3) 확인 문구 보고 저장
 * 슈퍼타이 그룹은 두 팀 점수를 직접 입력한다 (예: 10:8, 14:12).
 */
export function ScoreSheet({
  group,
  match,
  canClear = false,
  onClose,
  onSaved,
}: {
  group: GroupView;
  match: Match;
  /** 점수 지우기 버튼 표시 (관리자만) */
  canClear?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const names = new Map(group.participants.map((p) => [p.code, p.displayName]));
  const initWinner = match.scoreA === null ? null : match.scoreA! > match.scoreB! ? "A" : "B";
  const [winner, setWinner] = useState<"A" | "B" | null>(initWinner);
  const [loserScore, setLoserScore] = useState<number | null>(
    match.scoreA === null ? null : Math.min(match.scoreA!, match.scoreB!),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 슈퍼타이 수기 입력값
  const [textA, setTextA] = useState(match.scoreA === null ? "" : String(match.scoreA));
  const [textB, setTextB] = useState(match.scoreB === null ? "" : String(match.scoreB));

  const superTie = group.superTie === true;
  const teamName = (t: [string, string]) => t.map((c) => names.get(c)).join(" · ");
  const typedA = textA === "" ? null : Number(textA);
  const typedB = textB === "" ? null : Number(textB);
  const typedCheck = typedA !== null && typedB !== null ? validateScore(typedA, typedB, { superTie: true }) : null;
  const scoreA = superTie ? typedA : winner === "A" ? 6 : loserScore;
  const scoreB = superTie ? typedB : winner === "B" ? 6 : loserScore;
  const ready = superTie ? typedCheck?.ok === true : winner !== null && loserScore !== null;
  const shownWinner = superTie ? (ready ? (scoreA! > scoreB! ? "A" : "B") : null) : winner;

  async function save(body: { scoreA: number; scoreB: number } | null) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/groups/${group.id}/matches/${match.order}`, "PATCH", body);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장 실패");
      setBusy(false);
    }
  }

  const teamButton = (side: "A" | "B", team: [string, string]) => {
    const selected = winner === side;
    return (
      <button
        key={side}
        onClick={() => setWinner(side)}
        className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-card border px-4 text-left shadow-xs transition active:scale-[0.99] ${
          selected
            ? "border-primary bg-primary-soft ring-4 ring-primary/10"
            : "border-line-strong bg-surface hover:bg-subtle"
        }`}
        aria-pressed={selected}
      >
        <span className="text-base leading-snug font-semibold">{teamName(team)}</span>
        <span className={`tabular text-3xl font-bold ${selected ? "text-primary-text" : "text-faint"}`}>
          {winner === null ? "–" : selected ? 6 : (loserScore ?? "?")}
        </span>
      </button>
    );
  };

  return (
    <Sheet
      label={`게임 ${match.order} 점수 입력`}
      title={`게임 ${match.order}`}
      description={group.name}
      onClose={onClose}
      footer={
        <div className="grid grid-cols-[auto_1fr] gap-2">
          {canClear && match.scoreA !== null ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => confirm("이 경기의 점수를 지울까요?") && save(null)}
            >
              점수 지우기
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              취소
            </Button>
          )}
          <Button disabled={!ready || busy} onClick={() => save({ scoreA: scoreA!, scoreB: scoreB! })}>
            {busy ? "저장 중…" : ready ? `${scoreA} : ${scoreB} 저장` : "저장"}
          </Button>
        </div>
      }
    >
      {superTie ? (
        <>
          <StepLabel n={1}>두 팀 점수를 입력하세요 (슈퍼타이)</StepLabel>
          <div className="space-y-2">
            {(
              [
                ["A", match.teamA, textA, setTextA],
                ["B", match.teamB, textB, setTextB],
              ] as const
            ).map(([side, team, text, setText]) => (
              <label
                key={side}
                className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-card border px-4 shadow-xs transition ${
                  shownWinner === side
                    ? "border-primary bg-primary-soft ring-4 ring-primary/10"
                    : "border-line-strong bg-surface"
                }`}
              >
                <span className="text-base leading-snug font-semibold">{teamName(team)}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={2}
                  autoFocus={side === "A"}
                  value={text}
                  placeholder="0"
                  aria-label={`${teamName(team)} 점수`}
                  onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  onFocus={(e) => e.target.select()}
                  className="input tabular h-14 w-20 shrink-0 text-center text-3xl font-bold"
                />
              </label>
            ))}
          </div>
          <p className={`mt-3 text-sm ${typedCheck && !typedCheck.ok ? "text-danger" : "text-muted"}`}>
            {typedCheck && !typedCheck.ok
              ? typedCheck.error
              : "10점 선취 승리, 9:9부터는 2점 차가 나야 끝납니다. (예: 10:8, 14:12, 18:16)"}
          </p>
        </>
      ) : (
        <>
          <StepLabel n={1}>이긴 팀을 선택하세요 (6점)</StepLabel>
          <div className="space-y-2">
            {teamButton("A", match.teamA)}
            {teamButton("B", match.teamB)}
          </div>

          <div className="mt-5">
            <StepLabel n={2}>진 팀 점수</StepLabel>
            <div className="grid grid-cols-6 gap-2">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  disabled={winner === null}
                  onClick={() => setLoserScore(n)}
                  className={`tabular h-12 rounded-btn border text-xl font-semibold shadow-xs transition active:scale-95 disabled:opacity-30 ${
                    loserScore === n
                      ? "border-primary bg-primary text-primary-fg shadow-primary/25"
                      : "border-line-strong bg-surface hover:bg-subtle"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {ready && (
        <p className="mt-5 rounded-box bg-subtle px-3 py-2.5 text-center text-sm">
          <span className={shownWinner === "A" ? "font-semibold" : "text-muted"}>{teamName(match.teamA)}</span>
          <span className="tabular mx-2 text-base font-bold text-primary-text">
            {scoreA} : {scoreB}
          </span>
          <span className={shownWinner === "B" ? "font-semibold" : "text-muted"}>{teamName(match.teamB)}</span>
        </p>
      )}
      {error && <p className="mt-3 text-center text-sm font-medium text-danger">{error}</p>}
    </Sheet>
  );
}
