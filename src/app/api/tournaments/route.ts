import type { NextRequest } from "next/server";
import { handle, parseBody, requireAdmin } from "@/server/api";
import { queuePush, tournamentPayload } from "@/server/push";
import { createTournament, listTournaments } from "@/server/repo";
import { tournamentCreateSchema } from "@/server/schemas";

export async function GET(req: NextRequest) {
  const year = Number(req.nextUrl.searchParams.get("year")) || undefined;
  return handle(() => listTournaments({ year }));
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    requireAdmin(req);
    const tournament = await createTournament(await parseBody(req, tournamentCreateSchema));
    queuePush(tournamentPayload(tournament)); // 구독 기기로 새 대회 알림
    return tournament;
  }, 201);
}
