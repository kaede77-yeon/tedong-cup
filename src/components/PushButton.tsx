"use client";

import { Bell, BellOff, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { Sheet } from "./Sheet";
import { Button, Notice } from "./ui";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

type Status =
  | "loading"
  | "unsupported" // 브라우저가 웹 푸시를 지원하지 않음
  | "ios-install" // iPhone/iPad: 홈 화면에 추가한 앱에서만 알림 가능
  | "denied" // 사용자가 알림 권한을 거부함
  | "off"
  | "on";

/** VAPID 공개키(base64url) → applicationServerKey */
function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

async function detectStatus(): Promise<Status> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    // 서버 기록이 지워졌을 수 있으므로 열 때마다 다시 등록 (같은 기기는 덮어쓰기)
    api("/api/push/subscriptions", "POST", sub.toJSON()).catch(() => {});
    return "on";
  }
  return Notification.permission === "denied" ? "denied" : "off";
}

/**
 * 상단 헤더의 알림 버튼. 새 공지사항·새 대회가 등록되면 이 기기로 알림을 받는다.
 * VAPID 공개키가 설정되지 않은 환경에서는 표시하지 않는다.
 */
export function PushButton() {
  const [status, setStatus] = useState<Status>("loading");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!VAPID_PUBLIC_KEY) return;
    let alive = true;
    detectStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  if (!VAPID_PUBLIC_KEY || status === "loading") return null;

  async function subscribe() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY!),
      });
      await api("/api/push/subscriptions", "POST", sub.toJSON());
      setStatus("on");
    } catch (e) {
      setError(e instanceof Error ? e.message : "알림을 켜지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribe() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api("/api/push/subscriptions", "DELETE", { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      setStatus("off");
    } catch (e) {
      setError(e instanceof Error ? e.message : "알림을 끄지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const on = status === "on";
  const Icon = on ? BellRing : status === "off" ? Bell : BellOff;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`-my-1 grid size-11 place-items-center rounded-full transition active:scale-[0.95] ${
          on ? "text-primary-text" : "text-muted hover:text-ink"
        }`}
        aria-label={on ? "알림 켜짐 (설정 열기)" : "알림 설정"}
      >
        <Icon className="size-[22px]" aria-hidden />
      </button>

      {/* 헤더의 backdrop-blur가 fixed 기준을 가두므로 body로 포털 */}
      {open &&
        createPortal(
          <Sheet
            label="알림 설정"
            title="새 소식 알림"
            description="새 공지사항이 올라오거나 새 대회가 만들어지면 이 기기로 알려 드립니다."
            onClose={() => setOpen(false)}
            footer={
              status === "on" ? (
                <Button variant="secondary" className="w-full" disabled={busy} onClick={unsubscribe}>
                  <BellOff className="size-4" />
                  알림 끄기
                </Button>
              ) : status === "off" ? (
                <Button className="w-full" disabled={busy} onClick={subscribe}>
                  <Bell className="size-4" />
                  {busy ? "설정 중…" : "알림 받기"}
                </Button>
              ) : (
                <Button variant="secondary" className="w-full" onClick={() => setOpen(false)}>
                  닫기
                </Button>
              )
            }
          >
            <div className="space-y-3">
              {status === "on" && <Notice>이 기기에서 알림을 받고 있습니다.</Notice>}
              {status === "off" && (
                <Notice tone="muted">버튼을 누른 뒤 브라우저가 묻는 알림 권한을 &lsquo;허용&rsquo;해 주세요.</Notice>
              )}
              {status === "ios-install" && (
                <Notice tone="warning">
                  iPhone·iPad는 앱으로 설치해야 알림을 받을 수 있습니다. Safari 하단의 공유 버튼 → &lsquo;홈 화면에 추가&rsquo;를
                  누른 뒤, 홈 화면의 테동회 앱에서 다시 알림을 켜 주세요. (iOS 16.4 이상)
                </Notice>
              )}
              {status === "denied" && (
                <Notice tone="warning">
                  알림 권한이 차단되어 있습니다. 브라우저(또는 휴대폰 설정)의 사이트 설정에서 알림을 &lsquo;허용&rsquo;으로 바꾼
                  뒤 다시 열어 주세요.
                </Notice>
              )}
              {status === "unsupported" && (
                <Notice tone="muted">이 브라우저는 알림을 지원하지 않습니다. 크롬이나 Safari 최신 버전을 사용해 주세요.</Notice>
              )}
              {error && <Notice tone="danger">{error}</Notice>}
            </div>
          </Sheet>,
          document.body,
        )}
    </>
  );
}
