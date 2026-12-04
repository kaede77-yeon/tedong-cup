import { z } from "zod";

const name = z.string().trim().min(1, "이름을 입력해 주세요.").max(30);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "날짜 형식은 YYYY-MM-DD 입니다.");
const code = z.string().regex(/^[1-9A-H]$/);

export const loginSchema = z.object({ password: z.string().min(1) });

/** 브라우저 PushSubscription.toJSON() 형태. 푸시 서비스 주소는 https만 허용 */
const pushEndpoint = z
  .string()
  .max(1000)
  .refine((v) => v.startsWith("https://"), "알림 구독 주소가 올바르지 않습니다.");

export const pushSubscribeSchema = z.object({
  endpoint: pushEndpoint,
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});

export const pushUnsubscribeSchema = z.object({ endpoint: pushEndpoint });

export const memberCreateSchema = z.object({
  name,
  nickname: z.string().trim().max(30).optional(),
});

export const memberPatchSchema = z.object({
  name: name.optional(),
  nickname: z.string().trim().max(30).optional(),
  isActive: z.boolean().optional(),
});

export const tournamentCreateSchema = z.object({
  date: dateStr,
  title: z.string().trim().max(50).optional(),
});

export const tournamentPatchSchema = z.object({
  date: dateStr.optional(),
  title: z.string().trim().min(1).max(50).optional(),
});

export const groupCreateSchema = z.object({
  name: z.string().trim().min(1, "그룹명을 입력해 주세요.").max(20),
  method: z.enum(["HANUL_AA", "HANUL_AB"]),
  size: z.number().int().min(5).max(16),
  superTie: z.boolean().optional(),
  entries: z
    .array(
      z.object({
        memberId: z.string().nullable(),
        displayName: z.string().trim().min(1).max(30),
        side: z.enum(["A", "B"]).optional(),
        seedCode: z.string().length(1).optional(),
        register: z.boolean().optional(),
      }),
    )
    .min(5)
    .max(16),
});

export const scoreSchema = z.union([
  z.object({ scoreA: z.number().int(), scoreB: z.number().int() }),
  z.null(),
]);

export const completeSchema = z.object({
  awards: z.record(
    z.string(),
    z.object({
      winners: z.tuple([code, code]),
      runnersUp: z.tuple([code, code]),
      third: z.tuple([code, code]).optional(),
    }),
  ),
});

const noticeTitle = z.string().trim().min(1, "제목을 입력해 주세요.").max(60, "제목은 60자 이내로 입력해 주세요.");
const noticeContent = z.string().trim().max(2000, "내용은 2000자 이내로 입력해 주세요.");

export const noticeCreateSchema = z.object({ title: noticeTitle, content: noticeContent.default("") });

export const noticePatchSchema = z.object({ title: noticeTitle.optional(), content: noticeContent.optional() });

export const settingsPatchSchema = z.object({
  theme: z.enum(["default", "nike"], { message: "지원하지 않는 테마입니다." }),
});
