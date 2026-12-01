import type { NextRequest } from "next/server";
import { handle, parseBody, requireAdmin } from "@/server/api";
import { noticePayload, queuePush } from "@/server/push";
import { createNotice, listNotices } from "@/server/repo";
import { noticeCreateSchema } from "@/server/schemas";

/** 공지사항 목록 (최신순, 공개) */
export async function GET() {
  return handle(() => listNotices());
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    requireAdmin(req);
    const notice = await createNotice(await parseBody(req, noticeCreateSchema));
    queuePush(noticePayload(notice)); // 구독 기기로 새 공지 알림
    return notice;
  }, 201);
}
