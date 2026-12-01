/** 필수 환경 변수를 읽는다. 누락 시 어떤 키가 없는지 명확히 알린다. */
function required(key: "MONGODB_URI" | "ADMIN_PASSWORD" | "SESSION_SECRET"): string {
  const v = process.env[key];
  if (!v) throw new Error(`환경 변수 ${key}가 설정되지 않았습니다. (.env.local 또는 Vercel Env 확인)`);
  return v;
}

export const env = {
  get mongoUri() {
    return required("MONGODB_URI");
  },
  get adminPassword() {
    return required("ADMIN_PASSWORD");
  },
  get sessionSecret() {
    return required("SESSION_SECRET");
  },
  /** 웹 푸시(VAPID) 설정. 키가 없으면 null → 알림 발송을 건너뛴다 (선택 기능) */
  get push() {
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) return null;
    const subject = process.env.VAPID_SUBJECT || "https://github.com/kaede77-yeon/tedong-cup";
    return { subject, publicKey, privateKey };
  },
};
