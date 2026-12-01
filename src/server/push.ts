import "server-only";
import { after } from "next/server";
import { sendNotification, WebPushError } from "web-push";
import type { Group, NoticeItem, Tournament } from "@/lib/types";
import { getDb } from "./db";
import { env } from "./env";

// ───────────────────────── 구독 저장소 ─────────────────────────

interface PushSubscriptionDoc {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
  updatedAt: Date;
}

const subs = async () => (await getDb()).collection<PushSubscriptionDoc>("push_subscriptions");

/** 기기 구독 등록 (같은 기기가 다시 구독하면 키만 갱신) */
export async function saveSubscription(input: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  const now = new Date();
  await (
    await subs()
  ).updateOne(
    { endpoint: input.endpoint },
    { $set: { keys: input.keys, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
}

export async function removeSubscription(endpoint: string): Promise<void> {
  await (await subs()).deleteOne({ endpoint });
}

// ───────────────────────── 알림 내용 ─────────────────────────

export interface PushPayload {
  title: string;
  body: string;
  /** 알림을 누르면 열 주소 */
  url: string;
  /** 같은 tag의 알림은 기기에서 하나로 합쳐진다 */
  tag: string;
}

export const noticePayload = (n: NoticeItem): PushPayload => ({
  title: "테동회 새 공지사항",
  body: n.title,
  url: "/",
  tag: `notice-${n.id}`,
});

export const tournamentPayload = (t: Tournament): PushPayload => {
  const [, m, d] = t.date.split("-").map(Number);
  return {
    title: "테동회 새 대회가 열렸습니다",
    body: `${t.title} (${m}월 ${d}일)`,
    url: `/tournaments/${t.id}`,
    tag: `tournament-${t.id}`,
  };
};

/** 대회 종료: 그룹별 우승자 이름을 함께 알린다 */
export const tournamentCompletedPayload = (
  t: Tournament,
  groups: Pick<Group, "name" | "participants" | "awards">[],
): PushPayload => {
  const nameOf = (g: (typeof groups)[number], code: string) => g.participants.find((p) => p.code === code)?.displayName ?? code;
  const winners = groups
    .filter((g) => g.awards)
    .map((g) => {
      const names = g.awards!.winners.map((c) => nameOf(g, c)).join("·");
      return groups.length > 1 ? `${g.name} 우승 ${names}` : `우승 ${names}`;
    });
  return {
    title: "테동회 대회 결과가 확정되었습니다",
    body: [t.title, ...winners].join(" · "),
    url: `/tournaments/${t.id}`,
    tag: `tournament-done-${t.id}`,
  };
};

// ───────────────────────── 발송 ─────────────────────────

/**
 * 구독한 모든 기기로 알림을 보낸다. 만료된 구독(404/410)은 정리한다.
 * VAPID 키가 설정되지 않았으면 아무것도 하지 않는다.
 */
export async function notifyAll(payload: PushPayload): Promise<{ sent: number; removed: number }> {
  const vapid = env.push;
  if (!vapid) return { sent: 0, removed: 0 };

  const col = await subs();
  const list = await col.find({}, { projection: { endpoint: 1, keys: 1 } }).toArray();
  const body = JSON.stringify(payload);
  const expired: string[] = [];
  let sent = 0;

  await Promise.all(
    list.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, {
          vapidDetails: vapid,
          TTL: 60 * 60 * 24, // 기기가 꺼져 있어도 하루 동안은 전달 시도
          urgency: "normal",
        });
        sent++;
      } catch (e) {
        if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) {
          expired.push(s.endpoint);
        } else {
          console.error("[push] 발송 실패", e instanceof WebPushError ? e.statusCode : e);
        }
      }
    }),
  );

  if (expired.length > 0) await col.deleteMany({ endpoint: { $in: expired } });
  return { sent, removed: expired.length };
}

/**
 * 응답을 먼저 돌려준 뒤 알림을 보낸다 (관리자 저장 속도에 영향 없음).
 * 내용을 만드는 데 DB 조회가 필요하면 함수로 넘긴다.
 */
export function queuePush(payload: PushPayload | (() => Promise<PushPayload>)): void {
  after(() =>
    (typeof payload === "function" ? payload() : Promise.resolve(payload)).then(notifyAll).catch((e) => {
      console.error("[push] 알림 발송 중 오류", e);
    }),
  );
}
