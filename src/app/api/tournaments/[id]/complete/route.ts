import type { NextRequest } from "next/server";
import { handle, parseBody, requireAdmin } from "@/server/api";
import { queuePush, tournamentCompletedPayload } from "@/server/push";
import { completeTournament, getTournamentDetail } from "@/server/repo";
import { completeSchema } from "@/server/schemas";

/** 대회 종료: 그룹별 우승/준우승 확정 후 잠금 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/tournaments/[id]/complete">) {
  return handle(async () => {
    requireAdmin(req);
    const { id } = await ctx.params;
    const { awards } = await parseBody(req, completeSchema);
    const tournament = await completeTournament(id, awards);
    // 구독 기기로 결과 확정 알림 (그룹별 우승자 이름 포함)
    queuePush(async () => {
      const { groups } = await getTournamentDetail(id);
      return tournamentCompletedPayload(tournament, groups);
    });
    return tournament;
  });
}
