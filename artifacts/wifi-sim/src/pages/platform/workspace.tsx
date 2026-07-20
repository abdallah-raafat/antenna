import { useEffect, useState } from "react";
import { WorkspaceService } from "@/services/platform";
import { Empty, ErrorText, Panel, button, field, subtleButton } from "./shared";

export default function WorkspacePage() {
  const [saves, setSaves] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [shared, setShared] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<unknown>();
  const load = async () => {
    try {
      const [s, h, sh] = await Promise.all([
        WorkspaceService.saves(),
        WorkspaceService.history(),
        WorkspaceService.shared(),
      ]);
      setSaves(s);
      setHistory(h);
      setShared(sh);
    } catch (e) {
      setError(e);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const create = async () => {
    try {
      await WorkspaceService.save({
        name,
        notes,
        inputSnapshot: {
          lastStage: localStorage.getItem("spark_squad_last_stage"),
        },
        outputSnapshot: {},
        tags: ["workspace"],
      });
      setName("");
      setNotes("");
      await load();
    } catch (e) {
      setError(e);
    }
  };
  const share = async (id: string) => {
    const email = prompt("Exact verified recipient email:");
    if (!email) return;
    try {
      await WorkspaceService.share(id, email, "view");
      alert("Shared successfully.");
    } catch (e) {
      setError(e);
    }
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Cloud workspace</h1>
        <p className="text-sm text-muted-foreground">
          Private records are owner-scoped by default. Sharing is explicit and
          revocable.
        </p>
      </div>
      <Panel title="Save current workspace">
        <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto]">
          <input
            className={field}
            placeholder="Record name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className={field}
            placeholder="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button className={button} disabled={!name.trim()} onClick={create}>
            Save
          </button>
        </div>
        <div className="mt-3">
          <ErrorText error={error} />
        </div>
      </Panel>
      <Panel title="Saved records">
        {!saves.length ? (
          <Empty>No saved records yet.</Empty>
        ) : (
          <div className="grid gap-3">
            {saves.map((save) => (
              <div
                key={save.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/35 p-4"
              >
                <div>
                  <p className="font-medium text-white">{save.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(save.updated_at).toLocaleString()} ·{" "}
                    {save.notes || "No notes"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    className={subtleButton}
                    onClick={() => void share(save.id)}
                  >
                    Share
                  </button>
                  <button
                    className={subtleButton}
                    onClick={async () => {
                      if (confirm("Delete this saved record?")) {
                        await WorkspaceService.deleteSave(save.id);
                        await load();
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Panel title="Shared with me">
        {!shared.length ? (
          <Empty>No records have been shared with you.</Empty>
        ) : (
          shared.map((item) => (
            <div
              key={item.id}
              className="mb-2 rounded border border-border p-3"
            >
              <p>{item.name}</p>
              <p className="text-xs text-muted-foreground">
                From {item.owner_name} · {item.permission}
              </p>
            </div>
          ))
        )}
      </Panel>
      <Panel title="Activity history">
        {!history.length ? (
          <Empty>No activity recorded yet.</Empty>
        ) : (
          <div className="space-y-2">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex justify-between gap-4 border-b border-border/60 py-2 text-sm"
              >
                <span>{item.summary || item.action}</span>
                <time className="shrink-0 text-xs text-muted-foreground">
                  {new Date(item.created_at).toLocaleString()}
                </time>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
