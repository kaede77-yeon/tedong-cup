import type { NextRequest } from "next/server";
import { handle, parseBody } from "@/server/api";
import { removeSubscription, saveSubscription } from "@/server/push";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "@/server/schemas";

/**
 * 기기 알림 구독 등록/해제.
 * 회원은 로그인 없이 알림을 받으므로 관리자 인증 없이 허용하는 유일한 쓰기 API다 (proxy.ts 예외).
 * 저장하는 것은 브라우저가 발급한 구독 정보뿐이며, 입력은 스키마로 검증한다.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    await saveSubscription(await parseBody(req, pushSubscribeSchema));
    return { ok: true };
  }, 201);
}

export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const { endpoint } = await parseBody(req, pushUnsubscribeSchema);
    await removeSubscription(endpoint);
  });
}
