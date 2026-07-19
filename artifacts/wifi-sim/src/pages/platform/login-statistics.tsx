import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/auth/AuthProvider";
import { AdminService } from "@/services/platform";
import { Empty, ErrorText, Panel, subtleButton } from "./shared";

function dateValue(value: string | null | undefined) {
  const timestamp = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export default function LoginStatisticsPage() {
  const { session } = useAuth();
  const authorized = session?.internalRole === "owner" || session?.internalRole === "admin";
  const [sessions, setSessions] = useState<any[]>([]);
  const [network, setNetwork] = useState<any>({ events: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    void Promise.all([AdminService.sessions(), AdminService.network()])
      .then(([nextSessions, nextNetwork]) => {
        setSessions(nextSessions);
        setNetwork(nextNetwork);
      })
      .catch(setError)
      .finally(() => setLoading(false));
  }, [authorized]);

  const metrics = useMemo(() => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    return {
      total: sessions.length,
      active: sessions.filter((item) => !item.ended_at).length,
      last24Hours: sessions.filter((item) => dateValue(item.started_at) >= now - day).length,
      last7Days: sessions.filter((item) => dateValue(item.started_at) >= now - 7 * day).length,
      failed: (network.events ?? []).filter((item: any) => item.event_type === "login_failed" || !item.success).length,
    };
  }, [network.events, sessions]);

  if (!authorized) {
    return <Panel title="Login Statistics"><p>You do not have permission to view login analytics.</p></Panel>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Login Statistics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Authenticated sessions and network login events recorded by the backend.</p>
        </div>
        <Link href="/admin" className={subtleButton}>Back to Admin Control</Link>
      </div>
      <ErrorText error={error} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Recorded sessions", metrics.total],
          ["Currently active", metrics.active],
          ["Last 24 hours", metrics.last24Hours],
          ["Last 7 days", metrics.last7Days],
          ["Failed events", metrics.failed],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-border bg-card/70 p-5 backdrop-blur-sm">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
            <p className="mt-2 text-3xl font-bold text-primary">{value}</p>
          </div>
        ))}
      </div>
      <Panel title="Recent login sessions" subtitle="IP-derived locations are approximate and are shown only to the owner and full administrators.">
        {loading ? <p className="text-sm text-muted-foreground">Loading statistics…</p> : !sessions.length ? <Empty>No sessions recorded yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className="p-2">Account</th><th>Provider</th><th>IP / location</th><th>Started</th><th>Last seen</th><th>Status</th></tr></thead>
              <tbody>{sessions.map((item) => <tr key={item.id} className="border-t border-border"><td className="p-2">{item.email}</td><td>{item.provider}</td><td className="text-xs">{item.ip_address || "—"}<br/><span className="text-muted-foreground">{[item.city, item.region, item.country_code].filter(Boolean).join(", ") || "Unknown"}</span></td><td className="text-xs">{new Date(item.started_at).toLocaleString()}</td><td className="text-xs">{new Date(item.last_seen_at).toLocaleString()}</td><td>{item.ended_at ? "Ended" : "Active"}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
