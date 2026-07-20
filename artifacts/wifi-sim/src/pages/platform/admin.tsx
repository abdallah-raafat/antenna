import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/auth/AuthProvider";
import { AdminService } from "@/services/platform";
import { Empty, ErrorText, Panel, button, field, subtleButton } from "./shared";

function TableShell({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}

export default function AdminPage() {
  const { session } = useAuth();
  const owner = session?.internalRole === "owner";
  const canViewSensitive = owner || session?.internalRole === "admin";
  const authorized =
    session?.role === "Owner" || session?.role === "Administrator";
  const [overview, setOverview] = useState<any>();
  const [users, setUsers] = useState<any[]>([]);
  const [support, setSupport] = useState<any[]>([]);
  const [administrators, setAdministrators] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [network, setNetwork] = useState<any>({ events: [] });
  const [audit, setAudit] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminRole, setAdminRole] = useState<"admin" | "restricted_admin">(
    "admin",
  );
  const [adminBusy, setAdminBusy] = useState(false);

  const load = async () => {
    setError(undefined);
    try {
      const [nextOverview, nextUsers, nextSupport] = await Promise.all([
        AdminService.overview(),
        AdminService.users(search),
        AdminService.support(),
      ]);
      setOverview(nextOverview);
      setUsers(nextUsers);
      setSupport(nextSupport);
      if (canViewSensitive) {
        const [nextSessions, nextNetwork] = await Promise.all([
          AdminService.sessions(),
          AdminService.network(),
        ]);
        setSessions(nextSessions);
        setNetwork(nextNetwork);
      }
      if (owner) {
        const [nextAdministrators, nextAudit] = await Promise.all([
          AdminService.administrators(),
          AdminService.audit(),
        ]);
        setAdministrators(nextAdministrators);
        setAudit(nextAudit);
      }
    } catch (cause) {
      setError(cause);
    }
  };

  useEffect(() => {
    if (authorized) void load();
  }, [authorized]);

  if (!authorized)
    return (
      <Panel title="Administrator control room">
        <p>You do not have permission to view this page.</p>
      </Panel>
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">
          Administrator control room
        </h1>
        <p className="text-sm text-muted-foreground">
          Live platform data and server-authorized controls. Every privileged
          change is audit logged.
        </p>
      </div>
      {canViewSensitive && (
        <Link
          href="/admin/login-statistics"
          className={`${button} inline-flex`}
        >
          Login Statistics
        </Link>
      )}
      <ErrorText error={error} />
      {notice && (
        <p className="rounded border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">
          {notice}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Users", overview?.users],
          ["Saved records", overview?.saves],
          ["Simulations", overview?.simulations],
          ["Active now", overview?.activeSessions],
          ["Open support", overview?.supportOpen],
        ].map(([label, value]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-border bg-card/60 p-5"
          >
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {label}
            </p>
            <p className="mt-2 text-3xl font-bold text-primary">
              {value ?? "—"}
            </p>
          </div>
        ))}
      </div>

      <Panel
        title="User management"
        subtitle="Search real accounts, enforce access, or permanently remove data when authorized."
      >
        <div className="mb-4 flex gap-2">
          <input
            className={field}
            placeholder="Search email or name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className={button} onClick={() => void load()}>
            Search
          </button>
        </div>
        <TableShell>
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">User</th>
                <th>Role</th>
                <th>Usage</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.uid} className="border-t border-border align-top">
                  <td className="p-2">
                    <p>{user.display_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </td>
                  <td className="py-2">{user.role}</td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {user.project_count} saves · {user.activity_count} events
                  </td>
                  <td className="py-2">
                    {user.blocked ? (
                      <span className="text-red-300">Blocked</span>
                    ) : (
                      <span className="text-green-300">Active</span>
                    )}
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1 py-2">
                      {user.internal_role !== "owner" &&
                        (user.blocked ? (
                          <button
                            className={subtleButton}
                            onClick={async () => {
                              try {
                                await AdminService.unblock(user.uid);
                                await load();
                              } catch (cause) {
                                setError(cause);
                              }
                            }}
                          >
                            Unblock
                          </button>
                        ) : (
                          <button
                            className={subtleButton}
                            onClick={async () => {
                              const reason = prompt("Block reason:");
                              if (!reason) return;
                              try {
                                await AdminService.block(user.uid, reason);
                                await load();
                              } catch (cause) {
                                setError(cause);
                              }
                            }}
                          >
                            Block
                          </button>
                        ))}
                      {owner && user.internal_role !== "owner" && (
                        <button
                          className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
                          onClick={async () => {
                            if (
                              !confirm(
                                `Permanently delete ${user.email} and all owned data?`,
                              )
                            )
                              return;
                            const confirmation = prompt(
                              `Type ${user.email} to confirm:`,
                            );
                            if (!confirmation || confirmation !== user.email)
                              return;
                            try {
                              await AdminService.deleteUserConfirmed(
                                user.uid,
                                confirmation,
                              );
                              await load();
                            } catch (cause) {
                              setError(cause);
                            }
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      </Panel>

      {owner && (
        <Panel
          title="Administrator management"
          subtitle="Only the permanent owner can see internal administrator levels or change administrator authority."
        >
          <form
            className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
            onSubmit={async (event) => {
              event.preventDefault();
              setAdminBusy(true);
              setError(undefined);
              setNotice("");
              try {
                await AdminService.assignAdmin(adminEmail.trim(), adminRole);
                setAdminEmail("");
                setNotice("Administrator access assigned.");
                await load();
              } catch (cause) {
                setError(cause);
              } finally {
                setAdminBusy(false);
              }
            }}
          >
            <input
              className={field}
              type="email"
              placeholder="Existing account email"
              value={adminEmail}
              onChange={(event) => setAdminEmail(event.target.value)}
              required
            />
            <select
              className={field}
              value={adminRole}
              onChange={(event) =>
                setAdminRole(event.target.value as "admin" | "restricted_admin")
              }
            >
              <option value="admin">Full administrator</option>
              <option value="restricted_admin">Restricted administrator</option>
            </select>
            <button className={button} disabled={adminBusy}>
              {adminBusy ? "Assigning…" : "Assign administrator"}
            </button>
          </form>
          {!administrators.length ? (
            <Empty>No delegated administrators.</Empty>
          ) : (
            <div className="space-y-2">
              {administrators.map((item) => (
                <div
                  key={item.email}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-border p-3 text-sm"
                >
                  <div>
                    <p>{item.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.internal_role === "restricted_admin"
                        ? "Restricted administrator"
                        : "Full administrator"}{" "}
                      · {item.active ? "active" : "revoked"}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className={subtleButton}
                      onClick={async () => {
                        try {
                          await AdminService.assignAdmin(
                            item.email,
                            item.internal_role === "restricted_admin"
                              ? "admin"
                              : "restricted_admin",
                          );
                          await load();
                        } catch (cause) {
                          setError(cause);
                        }
                      }}
                    >
                      {item.internal_role === "restricted_admin"
                        ? "Make full"
                        : "Make restricted"}
                    </button>
                    {item.active ? (
                      <button
                        className={subtleButton}
                        onClick={async () => {
                          try {
                            await AdminService.removeAdministrator(item.email);
                            await load();
                          } catch (cause) {
                            setError(cause);
                          }
                        }}
                      >
                        Revoke
                      </button>
                    ) : (
                      <button
                        className={subtleButton}
                        onClick={async () => {
                          try {
                            await AdminService.assignAdmin(
                              item.email,
                              item.internal_role,
                            );
                            await load();
                          } catch (cause) {
                            setError(cause);
                          }
                        }}
                      >
                        Restore
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      <Panel title="Private support queue">
        {!support.length ? (
          <Empty>No support requests.</Empty>
        ) : (
          support.map((item) => (
            <div
              key={item.id}
              className="mb-3 rounded border border-border p-4"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <p>{item.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.display_name} · {item.email}
                  </p>
                </div>
                <select
                  className="rounded border border-border bg-background px-2 text-xs"
                  value={item.status}
                  onChange={async (event) => {
                    try {
                      await AdminService.updateSupport(item.id, {
                        status: event.target.value,
                        adminNotes: item.admin_notes,
                      });
                      await load();
                    } catch (cause) {
                      setError(cause);
                    }
                  }}
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In progress</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">
                {item.message}
              </p>
              <textarea
                className={`${field} mt-3 min-h-20`}
                placeholder="Private administrator notes"
                defaultValue={item.admin_notes ?? ""}
                onBlur={async (event) => {
                  try {
                    await AdminService.updateSupport(item.id, {
                      status: item.status,
                      adminNotes: event.target.value,
                    });
                    setNotice("Support notes saved.");
                  } catch (cause) {
                    setError(cause);
                  }
                }}
              />
            </div>
          ))
        )}
      </Panel>

      {canViewSensitive && (
        <Panel
          title="Login sessions"
          subtitle="Restricted administrators are blocked from this endpoint at the server."
        >
          {!sessions.length ? (
            <Empty>No sessions recorded.</Empty>
          ) : (
            <TableShell>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2">Account</th>
                    <th>Provider</th>
                    <th>IP / location</th>
                    <th>Started</th>
                    <th>Last seen</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((item) => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="p-2">{item.email}</td>
                      <td>{item.provider}</td>
                      <td className="text-xs">
                        {item.ip_address || "—"}
                        <br />
                        <span className="text-muted-foreground">
                          {[item.city, item.region, item.country_code]
                            .filter(Boolean)
                            .join(", ") || "Unknown"}
                        </span>
                      </td>
                      <td className="text-xs">
                        {new Date(item.started_at).toLocaleString()}
                      </td>
                      <td className="text-xs">
                        {new Date(item.last_seen_at).toLocaleString()}
                      </td>
                      <td>{item.ended_at ? "Ended" : "Active"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Panel>
      )}

      {canViewSensitive && (
        <Panel title="Network diagnostics" subtitle={network?.notice}>
          {!network?.events?.length ? (
            <Empty>No network events recorded.</Empty>
          ) : (
            <TableShell>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2">Time</th>
                    <th>Account</th>
                    <th>Event</th>
                    <th>IP</th>
                    <th>Approximate location</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {network.events.map((item: any) => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="p-2 text-xs">
                        {new Date(item.occurred_at).toLocaleString()}
                      </td>
                      <td>{item.email || "Unknown"}</td>
                      <td>{item.event_type}</td>
                      <td className="font-mono text-xs">
                        {item.ip_address || "—"}
                      </td>
                      <td>
                        {[item.city, item.region, item.country_code]
                          .filter(Boolean)
                          .join(", ") || "Unknown"}
                      </td>
                      <td
                        className={
                          item.success ? "text-green-300" : "text-red-300"
                        }
                      >
                        {item.success ? "Success" : "Failed"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Panel>
      )}

      {owner && (
        <Panel
          title="Privileged audit log"
          subtitle="Immutable before/after records for owner and administrator actions."
        >
          {!audit.length ? (
            <Empty>No privileged actions recorded.</Empty>
          ) : (
            <TableShell>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2">Time</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Actor</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((item) => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="p-2 text-xs">
                        {new Date(item.created_at).toLocaleString()}
                      </td>
                      <td>{item.action}</td>
                      <td>
                        {item.target_type} · {item.target_id}
                      </td>
                      <td className="font-mono text-xs">{item.actor_id}</td>
                      <td className="font-mono text-xs">
                        {item.ip_address || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Panel>
      )}

      {owner && (
        <Panel
          title="Retention cleanup"
          subtitle="Preview expired records first; deletion always requires a second confirmation."
        >
          <div className="flex flex-wrap gap-2">
            <button
              className={subtleButton}
              onClick={async () => {
                try {
                  const result = await AdminService.cleanup(true);
                  setNotice(
                    `Cleanup preview: ${Object.entries(result.counts)
                      .map(([key, value]) => `${key} ${value}`)
                      .join(", ")}`,
                  );
                } catch (cause) {
                  setError(cause);
                }
              }}
            >
              Preview cleanup
            </button>
            <button
              className="rounded border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300"
              onClick={async () => {
                if (
                  !confirm(
                    "Permanently delete all records beyond the retention windows?",
                  )
                )
                  return;
                try {
                  const result = await AdminService.cleanup(false);
                  setNotice(
                    `Cleanup complete: ${Object.values(result.counts).reduce((sum: number, value) => sum + Number(value), 0)} records removed.`,
                  );
                  await load();
                } catch (cause) {
                  setError(cause);
                }
              }}
            >
              Run cleanup
            </button>
          </div>
        </Panel>
      )}
    </div>
  );
}
