import { useEffect, useState } from "react";
import { SessionService } from "@/services/platform";
import { Empty, ErrorText, Panel, subtleButton } from "./shared";

export default function SessionsPage() {
  const [value, setValue] = useState<any>();
  const [error, setError] = useState<unknown>();
  const load = () => SessionService.list().then(setValue).catch(setError);

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Sessions & network access</h1>
        <p className="text-sm text-muted-foreground">Review recent access to your account and end sessions you no longer recognize.</p>
      </div>
      <ErrorText error={error} />
      <Panel title="Recent sessions" subtitle={value?.approximateLocationNotice}>
        {!value?.sessions?.length ? (
          <Empty>No recorded sessions.</Empty>
        ) : (
          value.sessions.map((session: any) => (
            <div key={session.id} className="mb-3 rounded border border-border p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{session.user_agent || "Unknown browser"}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    IP {session.ip_address || "unavailable"} · {[session.city, session.region, session.country_code].filter(Boolean).join(", ") || "location unavailable"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Started {new Date(session.started_at).toLocaleString()} · Last seen {new Date(session.last_seen_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={session.ended_at ? "text-muted-foreground" : "text-green-300"}>{session.ended_at ? "Ended" : "Active"}</span>
                  {!session.ended_at && !session.is_current && (
                    <button
                      className={subtleButton}
                      onClick={async () => {
                        try {
                          await SessionService.end(session.id);
                          await load();
                        } catch (cause) {
                          setError(cause);
                        }
                      }}
                    >
                      End session
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </Panel>
    </div>
  );
}
