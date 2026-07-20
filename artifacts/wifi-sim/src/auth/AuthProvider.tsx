import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AuthService,
  CommunityService,
  type SessionPayload,
} from "@/services/platform";

type AuthContextValue = {
  session: SessionPayload | null;
  loading: boolean;
  refresh: () => Promise<SessionPayload>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const seenNotifications = useRef<Set<string> | null>(null);
  const refresh = useCallback(async () => {
    const next = await AuthService.session();
    setSession(next);
    setLoading(false);
    return next;
  }, []);
  const logout = useCallback(async () => {
    const result = await AuthService.logout();
    setSession({ authenticated: false });
    if (result.redirect) window.location.assign(result.redirect);
  }, []);
  useEffect(() => {
    let active = true;
    const loadingLimit = window.setTimeout(() => {
      if (!active) return;
      setSession((current) => current ?? { authenticated: false });
      setLoading(false);
    }, 2500);

    void refresh()
      .catch(() => {
        if (!active) return;
        setSession({ authenticated: false });
        setLoading(false);
      })
      .finally(() => window.clearTimeout(loadingLimit));

    return () => {
      active = false;
      window.clearTimeout(loadingLimit);
    };
  }, [refresh]);
  useEffect(() => {
    if (!session?.authenticated) return;
    const timer = window.setInterval(
      () =>
        void fetch("/api/platform/sessions/heartbeat", {
          method: "POST",
          credentials: "include",
        }),
      5 * 60_000,
    );
    return () => window.clearInterval(timer);
  }, [session?.authenticated]);
  useEffect(() => {
    if (!session?.authenticated) return;
    if ("Notification" in window && Notification.permission === "default")
      void Notification.requestPermission();
    const poll = () =>
      void CommunityService.notifications()
        .then((notifications) => {
          const ids = new Set<string>(
            notifications.map((item: any) => item.id),
          );
          if (
            seenNotifications.current &&
            Notification.permission === "granted"
          ) {
            for (const item of notifications) {
              if (!seenNotifications.current.has(item.id) && !item.read_at)
                new Notification(item.title ?? "Spark Squad", {
                  body: item.body ?? "You have a new update.",
                });
            }
          }
          seenNotifications.current = ids;
          window.dispatchEvent(
            new CustomEvent("spark-platform-event", {
              detail: { type: "notifications", notifications },
            }),
          );
        })
        .catch(() => undefined);
    poll();
    const timer = window.setInterval(poll, 30_000);
    return () => {
      window.clearInterval(timer);
      seenNotifications.current = null;
    };
  }, [session?.authenticated]);
  const value = useMemo(
    () => ({ session, loading, refresh, logout }),
    [session, loading, refresh, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
