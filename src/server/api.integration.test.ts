// Route Handler + repo 통합 테스트 (메모리 MongoDB)
import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Next 캐시 무효화는 테스트 환경에 런타임이 없으므로 호출 여부만 검사
const { revalidateTag } = vi.hoisted(() => ({ revalidateTag: vi.fn() }));
vi.mock("next/cache", () => ({ revalidateTag }));

// after()는 요청 컨텍스트 밖(테스트)에서 동작하지 않으므로 즉시 실행하고 완료를 기다릴 수 있게 모아 둔다.
// web-push 발송은 실제 네트워크 대신 호출 기록으로 검사한다.
const { afterTasks, sendNotification } = vi.hoisted(() => ({
  afterTasks: [] as Promise<unknown>[],
  sendNotification: vi.fn(),
}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => afterTasks.push(fn()),
}));
vi.mock("web-push", async (orig) => ({ ...(await orig<typeof import("web-push")>()), sendNotification }));
const flushAfter = () => Promise.all(afterTasks.splice(0));

process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "test-public";
process.env.VAPID_PRIVATE_KEY = "test-private";
process.env.ADMIN_PASSWORD = "test-pw";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGODB_URI = "mongodb://unused";

const { __setClientForTest, getDb } = await import("./db");
const { createSessionToken, SESSION_COOKIE } = await import("./auth");
const session = await import("@/app/api/auth/session/route");
const membersRoute = await import("@/app/api/members/route");
const memberRoute = await import("@/app/api/members/[id]/route");
const tournamentsRoute = await import("@/app/api/tournaments/route");
const tournamentRoute = await import("@/app/api/tournaments/[id]/route");
const groupsRoute = await import("@/app/api/tournaments/[id]/groups/route");
const completeRoute = await import("@/app/api/tournaments/[id]/complete/route");
const reopenRoute = await import("@/app/api/tournaments/[id]/reopen/route");
const matchRoute = await import("@/app/api/groups/[id]/matches/[order]/route");
const statsRoute = await import("@/app/api/stats/members/route");
const hofRoute = await import("@/app/api/hall-of-fame/route");
const noticesRoute = await import("@/app/api/notices/route");
const noticeRoute = await import("@/app/api/notices/[id]/route");
const settingsRoute = await import("@/app/api/settings/route");
const pushRoute = await import("@/app/api/push/subscriptions/route");
const { proxy } = await import("@/proxy");
const { WebPushError } = await import("web-push");

let mongod: MongoMemoryServer;
let client: MongoClient;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  client = await new MongoClient(mongod.getUri("test")).connect();
  __setClientForTest(client);
}, 120_000);

afterAll(async () => {
  await client?.close();
  await mongod?.stop();
});

beforeEach(async () => {
  const db = await getDb();
  await Promise.all(
    ["members", "tournaments", "groups", "notices", "settings", "push_subscriptions"].map((c) => db.collection(c).deleteMany({})),
  );
  await flushAfter();
  sendNotification.mockReset();
});

const admin = `${SESSION_COOKIE}=${createSessionToken()}`;

function req(method: string, url: string, body?: unknown, auth = true): NextRequest {
  return new NextRequest(new URL(url, "http://localhost"), {
    method,
    headers: { "content-type": "application/json", ...(auth ? { cookie: admin } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
// RouteContext 흉내
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) }) as never;
const json = (r: Response) => r.json();

async function seedMembers(n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) {
    const r = await membersRoute.POST(req("POST", "/api/members", { name: `회원${i}` }));
    ids.push((await json(r)).id);
  }
  return ids;
}

async function newTournament(date = "2026-11-28") {
  return json(await tournamentsRoute.POST(req("POST", "/api/tournaments", { date })));
}

describe("인증", () => {
  it("잘못된 비밀번호는 401, 올바르면 쿠키 발급", async () => {
    const bad = await session.POST(req("POST", "/api/auth/session", { password: "x" }, false));
    expect(bad.status).toBe(401);
    const ok = await session.POST(req("POST", "/api/auth/session", { password: "test-pw" }, false));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain(`${SESSION_COOKIE}=`);
    expect(ok.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  });

  it("인증 없는 쓰기 요청은 모두 401", async () => {
    const results = await Promise.all([
      membersRoute.POST(req("POST", "/api/members", { name: "a" }, false)),
      memberRoute.PATCH(req("PATCH", "/x", { isActive: false }, false), ctx({ id: "x" })),
      memberRoute.DELETE(req("DELETE", "/x", undefined, false), ctx({ id: "x" })),
      tournamentsRoute.POST(req("POST", "/x", { date: "2026-11-28" }, false)),
      tournamentRoute.PATCH(req("PATCH", "/x", {}, false), ctx({ id: "x" })),
      tournamentRoute.DELETE(req("DELETE", "/x", undefined, false), ctx({ id: "x" })),
      groupsRoute.POST(req("POST", "/x", {}, false), ctx({ id: "x" })),
      completeRoute.POST(req("POST", "/x", {}, false), ctx({ id: "x" })),
      reopenRoute.POST(req("POST", "/x", undefined, false), ctx({ id: "x" })),
    ]);
    expect(results.map((r) => r.status)).toEqual(Array(9).fill(401));
  });

  it("일반 회원: 진행 중 대회의 점수 입력·수정만 가능 (지우기·종료 대회·다른 쓰기는 불가)", async () => {
    const t = await newTournament();
    const entries = Array.from({ length: 5 }, (_, i) => ({ memberId: null, displayName: `u${i}` }));
    const g = await json(await groupsRoute.POST(req("POST", "/", { name: "A", method: "HANUL_AA", size: 5, entries }), ctx({ id: t.id })));
    const score = (body: unknown, order = "1") =>
      matchRoute.PATCH(req("PATCH", "/", body, false), ctx({ id: g.id, order }));

    // proxy 통과: 경기 점수 PATCH만 공개, 같은 경로의 다른 메서드·다른 그룹 API는 401
    expect(proxy(req("PATCH", `/api/groups/${g.id}/matches/1`, { scoreA: 6, scoreB: 1 }, false)).status).toBe(200);
    expect(proxy(req("DELETE", `/api/groups/${g.id}/matches/1`, undefined, false)).status).toBe(401);
    expect(proxy(req("DELETE", `/api/groups/${g.id}`, undefined, false)).status).toBe(401);
    expect(proxy(req("PATCH", `/api/groups/${g.id}/matches/1/x`, {}, false)).status).toBe(401);

    // 입력·수정 가능, 잘못된 점수는 400
    expect((await score({ scoreA: 6, scoreB: 1 })).status).toBe(200);
    expect(await json(await score({ scoreA: 3, scoreB: 6 }))).toMatchObject({ scoreA: 3, scoreB: 6 });
    expect((await score({ scoreA: 6, scoreB: 6 })).status).toBe(400);
    // 점수 지우기는 관리자만
    expect((await score(null)).status).toBe(401);
    expect((await matchRoute.PATCH(req("PATCH", "/", null), ctx({ id: g.id, order: "1" }))).status).toBe(200);

    // 종료된 대회는 입력 불가
    const award = { winners: ["1", "2"], runnersUp: ["3", "4"] };
    expect((await completeRoute.POST(req("POST", "/", { awards: { [g.id]: award } }), ctx({ id: t.id }))).status).toBe(200);
    const locked = await score({ scoreA: 6, scoreB: 2 }, "2");
    expect(locked.status).toBe(409);
    expect((await json(locked)).error).toContain("종료된 대회");
  });

  it("위조된 쿠키는 거부", async () => {
    const r = new NextRequest("http://localhost/api/members", {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=admin.9999999999.forged` },
      body: JSON.stringify({ name: "a" }),
    });
    expect((await membersRoute.POST(r)).status).toBe(401);
  });
});

describe("회원", () => {
  it("동명이인은 닉네임으로 구분, 완전 중복은 409", async () => {
    expect((await membersRoute.POST(req("POST", "/", { name: "김철수" }))).status).toBe(201);
    expect((await membersRoute.POST(req("POST", "/", { name: "김철수", nickname: "B" }))).status).toBe(201);
    expect((await membersRoute.POST(req("POST", "/", { name: "김철수" }))).status).toBe(409);
  });
});

describe("대회 전체 흐름", () => {
  it("생성 → 그룹(AA 5명, 게스트 포함) → 점수 → 순위 → 종료 → 잠금 → 통계/명예의 전당 → 잠금 해제", async () => {
    const ids = await seedMembers(4);
    const t = await newTournament();
    expect(t.title).toBe("2026년 11월 월례대회");

    const entries = [
      ...ids.map((id) => ({ memberId: id, displayName: "무시됨" })),
      { memberId: null, displayName: "게스트김" },
    ];
    const gRes = await groupsRoute.POST(
      req("POST", "/", { name: "금배조", method: "HANUL_AA", size: 5, entries }),
      ctx({ id: t.id }),
    );
    expect(gRes.status).toBe(201);
    const g = await json(gRes);
    expect(g.matches).toHaveLength(5);
    expect(g.participants.map((p: { code: string }) => p.code).sort().join("")).toBe("12345");
    // 회원 이름은 명부 기준으로 스냅샷
    expect(g.participants.some((p: { displayName: string }) => p.displayName === "무시됨")).toBe(false);

    // 잘못된 점수 400, 없는 경기 404
    expect((await matchRoute.PATCH(req("PATCH", "/", { scoreA: 7, scoreB: 5 }), ctx({ id: g.id, order: "1" }))).status).toBe(400);
    expect((await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 5 }), ctx({ id: g.id, order: "99" }))).status).toBe(404);

    const scores: [number, number][] = [[6, 4], [6, 2], [3, 6], [6, 5], [6, 0]];
    for (let i = 0; i < 5; i++) {
      const r = await matchRoute.PATCH(
        req("PATCH", "/", { scoreA: scores[i][0], scoreB: scores[i][1] }),
        ctx({ id: g.id, order: String(i + 1) }),
      );
      expect(r.status).toBe(200);
    }
    // 입력 취소 후 재입력
    await matchRoute.PATCH(req("PATCH", "/", null), ctx({ id: g.id, order: "5" }));
    let detail = await json(await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: t.id })));
    expect(detail.groups[0].playedCount).toBe(4);
    await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 0 }), ctx({ id: g.id, order: "5" }));

    detail = await json(await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: t.id })));
    const standings = detail.groups[0].standings[0].rows;
    expect(standings).toHaveLength(5);
    expect(standings.every((r: { played: number }) => r.played === 4)).toBe(true);

    // 수상자 검증 실패 (중복 코드) → 400
    const badAwards = { [g.id]: { winners: ["1", "2"], runnersUp: ["2", "3"] } };
    expect((await completeRoute.POST(req("POST", "/", { awards: badAwards }), ctx({ id: t.id }))).status).toBe(400);

    // 3위는 1명만 입력 불가(2명 또는 생략), 다른 수상자와 중복 불가
    const third1 = { [g.id]: { winners: ["1", "2"], runnersUp: ["3", "4"], third: ["5"] } };
    expect((await completeRoute.POST(req("POST", "/", { awards: third1 }), ctx({ id: t.id }))).status).toBe(400);
    const thirdDup = { [g.id]: { winners: ["1", "2"], runnersUp: ["3", "4"], third: ["4", "5"] } };
    expect((await completeRoute.POST(req("POST", "/", { awards: thirdDup }), ctx({ id: t.id }))).status).toBe(400);

    // 결정전 결과로 수상자 지정 (리그 순위와 무관). 5명 그룹이라 3위는 생략
    const top = standings.map((r: { code: string }) => r.code);
    const awards = { [g.id]: { winners: [top[3], top[4]], runnersUp: [top[0], top[1]] } };
    const done = await completeRoute.POST(req("POST", "/", { awards }), ctx({ id: t.id }));
    expect(done.status).toBe(200);
    expect((await json(done)).status).toBe("COMPLETED");

    // 잠긴 대회 수정 → 409
    expect((await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 1 }), ctx({ id: g.id, order: "1" }))).status).toBe(409);
    expect((await tournamentRoute.PATCH(req("PATCH", "/", { title: "x" }), ctx({ id: t.id }))).status).toBe(409);
    expect((await groupsRoute.POST(req("POST", "/", { name: "x", method: "HANUL_AA", size: 5, entries }), ctx({ id: t.id }))).status).toBe(409);

    // 통계: 게스트 제외 4명, 모두 4경기
    const stats = await json(await statsRoute.GET());
    expect(stats).toHaveLength(4);
    expect(stats.every((s: { played: number; tournaments: number }) => s.played === 4 && s.tournaments === 1)).toBe(true);
    expect(stats.reduce((n: number, s: { titles: number }) => n + s.titles, 0)).toBeLessThanOrEqual(2);

    // 명예의 전당
    const hof = await json(await hofRoute.GET(req("GET", "/api/hall-of-fame", undefined, false)));
    expect(hof).toHaveLength(1);
    expect(hof[0].groups[0].winners).toHaveLength(2);

    // 기록 있는 회원 삭제 → 409, 비활성화는 가능
    expect((await memberRoute.DELETE(req("DELETE", "/"), ctx({ id: ids[0] }))).status).toBe(409);
    expect((await memberRoute.PATCH(req("PATCH", "/", { isActive: false }), ctx({ id: ids[0] }))).status).toBe(200);

    // 잠금 해제 후 수정 가능
    expect((await reopenRoute.POST(req("POST", "/"), ctx({ id: t.id }))).status).toBe(200);
    expect((await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 1 }), ctx({ id: g.id, order: "1" }))).status).toBe(200);
    // 진행 중이 되면 통계에서 빠진다
    expect(await json(await statsRoute.GET())).toHaveLength(0);
  });

  it("AB 방식: 조 인원 불균형 400, 같은 대회 다른 그룹 중복 참가 409, 게스트 명부 등록", async () => {
    const ids = await seedMembers(8);
    const t = await newTournament();
    const unbalanced = ids.map((id, i) => ({ memberId: id, displayName: "", side: i < 5 ? "A" : "B" }));
    const bad = await groupsRoute.POST(
      req("POST", "/", { name: "AB조", method: "HANUL_AB", size: 8, entries: unbalanced.map((e) => ({ ...e, displayName: "x" })) }),
      ctx({ id: t.id }),
    );
    expect(bad.status).toBe(400);

    const ok = await groupsRoute.POST(
      req("POST", "/", {
        name: "AB조",
        method: "HANUL_AB",
        size: 8,
        entries: ids.map((id, i) => ({ memberId: id, displayName: "x", side: i < 4 ? "A" : "B" })),
      }),
      ctx({ id: t.id }),
    );
    expect(ok.status).toBe(201);
    const g = await json(ok);
    for (const p of g.participants) {
      expect(p.side === "A" ? "1234" : "ABCD").toContain(p.code);
    }
    // AB 그룹 상세: A그룹·B그룹 순위표가 따로 내려온다
    const abDetail = await json(await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: t.id })));
    const tables = abDetail.groups[0].standings;
    expect(tables.map((x: { side: string }) => x.side)).toEqual(["A", "B"]);
    expect(tables.map((x: { rows: unknown[] }) => x.rows.length)).toEqual([4, 4]);

    const dup = await groupsRoute.POST(
      req("POST", "/", {
        name: "은배조",
        method: "HANUL_AA",
        size: 5,
        entries: [ids[0], null, null, null, null].map((id, i) => ({ memberId: id, displayName: `게스트${i}` })),
      }),
      ctx({ id: t.id }),
    );
    expect(dup.status).toBe(409);

    const withReg = await groupsRoute.POST(
      req("POST", "/", {
        name: "은배조",
        method: "HANUL_AA",
        size: 5,
        entries: [1, 2, 3, 4, 5].map((i) => ({ memberId: null, displayName: `신규${i}`, register: i === 1 })),
      }),
      ctx({ id: t.id }),
    );
    expect(withReg.status).toBe(201);
    const g2 = await json(withReg);
    expect(g2.order).toBe(2);
    expect(g2.participants.find((p: { displayName: string }) => p.displayName === "신규1").memberId).toBeTruthy();
    const all = await json(await membersRoute.GET(req("GET", "/api/members", undefined, false)));
    expect(all.map((m: { name: string }) => m.name)).toContain("신규1");
  });

  it("3위 포함 종료: 저장 후 명예의 전당·통계에 반영", async () => {
    const ids = await seedMembers(6);
    const t = await newTournament();
    const g = await json(
      await groupsRoute.POST(
        req("POST", "/", { name: "금배조", method: "HANUL_AA", size: 6, entries: ids.map((id) => ({ memberId: id, displayName: "x" })) }),
        ctx({ id: t.id }),
      ),
    );
    const done = await completeRoute.POST(
      req("POST", "/", { awards: { [g.id]: { winners: ["1", "2"], runnersUp: ["3", "4"], third: ["5", "6"] } } }),
      ctx({ id: t.id }),
    );
    expect(done.status).toBe(200);
    const detail = await json(await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: t.id })));
    expect(detail.groups[0].awards.third).toEqual(["5", "6"]);
    const hof = await json(await hofRoute.GET(req("GET", "/api/hall-of-fame", undefined, false)));
    expect(hof[0].groups[0].third).toHaveLength(2);
    const stats = await json(await statsRoute.GET());
    expect(stats.reduce((n: number, s: { thirds: number }) => n + s.thirds, 0)).toBe(2);
  });

  it("AA 시드 배정: 지정 선수는 번호 고정, 규칙에 없는 번호는 400", async () => {
    const t = await newTournament();
    const entries = Array.from({ length: 9 }, (_, i) => ({ memberId: null, displayName: `s${i}` }));
    const post = (es: object[]) =>
      groupsRoute.POST(req("POST", "/", { name: "A", method: "HANUL_AA", size: 9, entries: es }), ctx({ id: t.id }));
    const bad = entries.map((e, i) => (i === 0 ? { ...e, seedCode: "2" } : e));
    expect((await post(bad)).status).toBe(400);

    const seededEntries = entries.map((e, i) => (i < 3 ? { ...e, seedCode: ["1", "4", "8"][i] } : e));
    const r = await post(seededEntries);
    expect(r.status).toBe(201);
    const g = await json(r);
    const codeOf = (n: string) => g.participants.find((p: { displayName: string }) => p.displayName === n).code;
    expect([codeOf("s0"), codeOf("s1"), codeOf("s2")]).toEqual(["1", "4", "8"]);
    expect(g.participants[0].seedCode).toBeUndefined(); // 시드 정보는 저장하지 않는다
  });

  it("슈퍼타이 그룹: 10점 선취·2점 차 점수만 허용, 일반 그룹은 기존 6게임 규칙", async () => {
    const t = await newTournament();
    const entries = (p: string) => Array.from({ length: 5 }, (_, i) => ({ memberId: null, displayName: `${p}${i}` }));
    const st = await json(
      await groupsRoute.POST(
        req("POST", "/", { name: "S", method: "HANUL_AA", size: 5, superTie: true, entries: entries("s") }),
        ctx({ id: t.id }),
      ),
    );
    expect(st.superTie).toBe(true);
    const score = (id: string, scoreA: number, scoreB: number) =>
      matchRoute.PATCH(req("PATCH", "/", { scoreA, scoreB }), ctx({ id, order: "1" }));
    expect((await score(st.id, 6, 4)).status).toBe(400);
    expect((await score(st.id, 10, 9)).status).toBe(400);
    expect(await json(await score(st.id, 14, 12))).toMatchObject({ scoreA: 14, scoreB: 12 });
    expect((await score(st.id, 8, 10)).status).toBe(200);
    const detail = await json(await tournamentRoute.GET(req("GET", "/"), ctx({ id: t.id })));
    expect(detail.groups[0]).toMatchObject({ superTie: true });

    const normal = await json(
      await groupsRoute.POST(req("POST", "/", { name: "N", method: "HANUL_AA", size: 5, entries: entries("n") }), ctx({ id: t.id })),
    );
    expect(normal.superTie).toBeUndefined();
    expect((await score(normal.id, 10, 8)).status).toBe(400);
    expect((await score(normal.id, 6, 4)).status).toBe(200);
  });

  it("AA 12명은 2코트용 대진, variant 필드는 무시", async () => {
    const t = await newTournament();
    const entries = Array.from({ length: 12 }, (_, i) => ({ memberId: null, displayName: `g${i}` }));
    const g = await json(
      await groupsRoute.POST(req("POST", "/", { name: "A", method: "HANUL_AA", size: 12, variant: "2C", entries }), ctx({ id: t.id })),
    );
    expect(g.variant).toBeUndefined();
    expect(g.matches[3]).toMatchObject({ teamA: ["1", "5"], teamB: ["2", "6"] });
  });

  it("점수가 없는 대회만 삭제 가능", async () => {
    const t = await newTournament();
    const entries = Array.from({ length: 5 }, (_, i) => ({ memberId: null, displayName: `g${i}` }));
    const g = await json(await groupsRoute.POST(req("POST", "/", { name: "A", method: "HANUL_AA", size: 5, entries }), ctx({ id: t.id })));
    await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 1 }), ctx({ id: g.id, order: "1" }));
    expect((await tournamentRoute.DELETE(req("DELETE", "/"), ctx({ id: t.id }))).status).toBe(409);
    await matchRoute.PATCH(req("PATCH", "/", null), ctx({ id: g.id, order: "1" }));
    expect((await tournamentRoute.DELETE(req("DELETE", "/"), ctx({ id: t.id }))).status).toBe(204);
  });

  it("종료된 대회는 점수·수상 기록이 있어도 삭제 가능, 통계에서도 제외", async () => {
    const ids = await seedMembers(6);
    const t = await newTournament();
    const g = await json(
      await groupsRoute.POST(
        req("POST", "/", { name: "금배조", method: "HANUL_AA", size: 6, entries: ids.map((id) => ({ memberId: id, displayName: "x" })) }),
        ctx({ id: t.id }),
      ),
    );
    await matchRoute.PATCH(req("PATCH", "/", { scoreA: 6, scoreB: 2 }), ctx({ id: g.id, order: "1" }));
    await completeRoute.POST(
      req("POST", "/", { awards: { [g.id]: { winners: ["1", "2"], runnersUp: ["3", "4"] } } }),
      ctx({ id: t.id }),
    );
    expect((await tournamentRoute.DELETE(req("DELETE", "/", undefined, false), ctx({ id: t.id }))).status).toBe(401);
    expect((await tournamentRoute.DELETE(req("DELETE", "/"), ctx({ id: t.id }))).status).toBe(204);
    expect((await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: t.id }))).status).toBe(404);
    const hof = await json(await hofRoute.GET(req("GET", "/api/hall-of-fame", undefined, false)));
    expect(hof).toHaveLength(0);
  });

  it("공지사항: 관리자만 쓰기·수정·삭제, 목록은 최신순 공개", async () => {
    expect((await noticesRoute.POST(req("POST", "/", { title: "x" }, false))).status).toBe(401);
    expect((await noticesRoute.POST(req("POST", "/", { title: "  " }))).status).toBe(400);
    const a = await json(await noticesRoute.POST(req("POST", "/", { title: "첫 공지", content: "본문" })));
    const b = await json(await noticesRoute.POST(req("POST", "/", { title: "둘째 공지" })));
    expect(b.content).toBe("");
    const list = await json(await noticesRoute.GET());
    expect(list.map((n: { title: string }) => n.title)).toEqual(["둘째 공지", "첫 공지"]);

    expect((await noticeRoute.PATCH(req("PATCH", "/", { title: "y" }, false), ctx({ id: a.id }))).status).toBe(401);
    const edited = await json(await noticeRoute.PATCH(req("PATCH", "/", { content: "수정 본문" }), ctx({ id: a.id })));
    expect(edited).toMatchObject({ title: "첫 공지", content: "수정 본문" });

    expect((await noticeRoute.DELETE(req("DELETE", "/", undefined, false), ctx({ id: b.id }))).status).toBe(401);
    expect((await noticeRoute.DELETE(req("DELETE", "/"), ctx({ id: b.id }))).status).toBe(204);
    expect((await noticeRoute.DELETE(req("DELETE", "/"), ctx({ id: b.id }))).status).toBe(404);
    expect(await json(await noticesRoute.GET())).toHaveLength(1);
  });

  it("사이트 테마: 기본값 default, 관리자만 변경 가능, 변경 시 캐시 무효화", async () => {
    expect(await json(await settingsRoute.GET())).toEqual({ theme: "default" });
    expect((await settingsRoute.PATCH(req("PATCH", "/", { theme: "nike" }, false))).status).toBe(401);
    expect((await settingsRoute.PATCH(req("PATCH", "/", { theme: "rainbow" }))).status).toBe(400);
    revalidateTag.mockClear();
    expect(await json(await settingsRoute.PATCH(req("PATCH", "/", { theme: "nike" })))).toEqual({ theme: "nike" });
    expect(revalidateTag).toHaveBeenCalledWith("site-theme", { expire: 0 });
    expect(await json(await settingsRoute.GET())).toEqual({ theme: "nike" });
    await settingsRoute.PATCH(req("PATCH", "/", { theme: "default" }));
    expect(await json(await settingsRoute.GET())).toEqual({ theme: "default" });
  });

  it("잘못된 ObjectId는 404", async () => {
    expect((await tournamentRoute.GET(req("GET", "/", undefined, false), ctx({ id: "nope" }))).status).toBe(404);
  });
});

describe("푸시 알림", () => {
  const sub = (n: number) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: `p${n}`, auth: `a${n}` } });
  const subCount = async () => (await getDb()).collection("push_subscriptions").countDocuments();

  it("구독 등록/해제는 로그인 없이 가능하고, 같은 기기는 한 번만 저장", async () => {
    // proxy도 이 경로의 비로그인 쓰기를 막지 않는다
    const viaProxy = proxy(req("POST", "/api/push/subscriptions", sub(1), false));
    expect(viaProxy.status).not.toBe(401);

    expect((await pushRoute.POST(req("POST", "/", sub(1), false))).status).toBe(201);
    expect((await pushRoute.POST(req("POST", "/", sub(1), false))).status).toBe(201);
    expect(await subCount()).toBe(1);

    expect((await pushRoute.DELETE(req("DELETE", "/", { endpoint: sub(1).endpoint }, false))).status).toBe(204);
    expect(await subCount()).toBe(0);
  });

  it("잘못된 구독 정보는 400 (https가 아닌 주소, 키 누락)", async () => {
    expect((await pushRoute.POST(req("POST", "/", { ...sub(1), endpoint: "http://evil" }, false))).status).toBe(400);
    expect((await pushRoute.POST(req("POST", "/", { endpoint: sub(1).endpoint }, false))).status).toBe(400);
  });

  it("다른 쓰기 API는 여전히 proxy에서 401", () => {
    expect(proxy(req("POST", "/api/notices", { title: "x" }, false)).status).toBe(401);
  });

  it("새 공지 등록 시 모든 구독 기기로 알림, 만료된 구독(410)은 삭제", async () => {
    await pushRoute.POST(req("POST", "/", sub(1), false));
    await pushRoute.POST(req("POST", "/", sub(2), false));
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/2")) throw new WebPushError("gone", 410, {}, "", s.endpoint);
    });

    const notice = await json(await noticesRoute.POST(req("POST", "/", { title: "우천 시 일정 안내" })));
    await flushAfter();

    expect(sendNotification).toHaveBeenCalledTimes(2);
    const [, body, opts] = sendNotification.mock.calls[0];
    expect(JSON.parse(body)).toEqual({ title: "테동회 새 공지사항", body: "우천 시 일정 안내", url: "/", tag: `notice-${notice.id}` });
    expect(opts.vapidDetails).toMatchObject({ publicKey: "test-public", privateKey: "test-private" });
    expect(await subCount()).toBe(1); // 410 받은 기기만 정리
  });

  it("새 대회 생성 시 대회 화면으로 이동하는 알림", async () => {
    await pushRoute.POST(req("POST", "/", sub(1), false));
    const t = await newTournament("2026-12-20");
    await flushAfter();

    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sendNotification.mock.calls[0][1])).toEqual({
      title: "테동회 새 대회가 열렸습니다",
      body: `${t.title} (12월 20일)`,
      url: `/tournaments/${t.id}`,
      tag: `tournament-${t.id}`,
    });
  });

  it("대회 종료 시에는 알림을 보내지 않는다", async () => {
    await pushRoute.POST(req("POST", "/", sub(1), false));
    const ids = await seedMembers(6);
    const t = await newTournament();
    const g = await json(
      await groupsRoute.POST(
        req("POST", "/", { name: "1부", method: "HANUL_AA", size: 6, entries: ids.map((id) => ({ memberId: id, displayName: "x" })) }),
        ctx({ id: t.id }),
      ),
    );
    await flushAfter();
    sendNotification.mockReset(); // 대회 생성 알림은 제외

    const award = { winners: ["1", "2"], runnersUp: ["3", "4"] };
    expect((await completeRoute.POST(req("POST", "/", { awards: { [g.id]: award } }), ctx({ id: t.id }))).status).toBe(200);
    await flushAfter();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("발송 실패(일시 오류)는 구독을 지우지 않고 공지 등록도 성공", async () => {
    await pushRoute.POST(req("POST", "/", sub(1), false));
    sendNotification.mockRejectedValue(new WebPushError("server", 500, {}, "", sub(1).endpoint));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const r = await noticesRoute.POST(req("POST", "/", { title: "공지" }));
    await flushAfter();

    expect(r.status).toBe(201);
    expect(await subCount()).toBe(1);
    err.mockRestore();
  });
});
