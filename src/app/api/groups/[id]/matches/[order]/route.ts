import type { NextRequest } from "next/server";
import { handle, isAdmin, parseBody } from "@/server/api";
import { notFound } from "@/server/errors";
import { setMatchScore } from "@/server/repo";
import { scoreSchema } from "@/server/schemas";

/**
 * 점수 입력/수정. body가 null이면 입력 취소.
 * 일반 회원도 로그인 없이 진행 중 대회의 점수를 입력·수정할 수 있다 (점수 지우기는 관리자만).
 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/groups/[id]/matches/[order]">) {
  return handle(async () => {
    const { id, order } = await ctx.params;
    const n = Number(order);
    if (!Number.isInteger(n)) throw notFound("경기");
    return setMatchScore(id, n, await parseBody(req, scoreSchema), { admin: isAdmin(req) });
  });
}
