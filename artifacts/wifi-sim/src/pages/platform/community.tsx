import { useEffect, useState } from "react";
import { CommunityService } from "@/services/platform";
import { useAuth } from "@/auth/AuthProvider";
import { Empty, ErrorText, Panel, button, field, subtleButton } from "./shared";

export default function CommunityPage() {
  const { session } = useAuth();
  const [data, setData] = useState<{ friends: any[]; requests: any[] }>({
    friends: [],
    requests: [],
  });
  const [conversations, setConversations] = useState<any[]>([]);
  const [selected, setSelected] = useState<string>();
  const [messages, setMessages] = useState<any[]>([]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<unknown>();
  const load = async () => {
    try {
      const [f, c] = await Promise.all([
        CommunityService.friends(),
        CommunityService.conversations(),
      ]);
      setData(f);
      setConversations(c);
    } catch (e) {
      setError(e);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!selected) return;
    const fetchMessages = () =>
      void CommunityService.messages(selected)
        .then(setMessages)
        .catch(setError);
    fetchMessages();
    const timer = setInterval(fetchMessages, 4000);
    const live = () => fetchMessages();
    window.addEventListener("spark-platform-event", live);
    return () => {
      clearInterval(timer);
      window.removeEventListener("spark-platform-event", live);
    };
  }, [selected]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Community</h1>
        <p className="text-sm text-muted-foreground">
          Discovery uses exact verified email only—there is no public user
          listing.
        </p>
      </div>
      <ErrorText error={error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Friends">
          <div className="flex gap-2">
            <input
              className={field}
              type="email"
              placeholder="Exact verified email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button
              className={button}
              onClick={async () => {
                try {
                  await CommunityService.requestFriend(email);
                  setEmail("");
                  await load();
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Add
            </button>
          </div>
          {data.requests.length > 0 && (
            <div className="mt-5">
              <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">
                Requests
              </p>
              {data.requests.map((r) => (
                <div
                  key={r.id}
                  className="mb-2 rounded border border-border p-3 text-sm"
                >
                  <p>{r.display_name}</p>
                  <p className="text-xs text-muted-foreground">{r.email}</p>
                  <div className="mt-2 flex gap-2">
                    <button
                      className={subtleButton}
                      onClick={async () => {
                        await CommunityService.respond(r.id, true);
                        await load();
                      }}
                    >
                      Accept
                    </button>
                    <button
                      className={subtleButton}
                      onClick={async () => {
                        await CommunityService.respond(r.id, false);
                        await load();
                      }}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-5 space-y-2">
            {!data.friends.length ? (
              <Empty>No friends yet.</Empty>
            ) : (
              data.friends.map((f) => (
                <div
                  key={f.uid}
                  className="rounded border border-border p-3 text-sm"
                >
                  <p>{f.display_name}</p>
                  <p className="text-xs text-muted-foreground">{f.email}</p>
                </div>
              ))
            )}
          </div>
        </Panel>
        <Panel title="Conversations">
          <div className="space-y-2">
            {!conversations.length ? (
              <Empty>
                No conversations yet. Accept a friend request to create a direct
                chat.
              </Empty>
            ) : (
              conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelected(c.id)}
                  className={`block w-full rounded border p-3 text-left text-sm ${selected === c.id ? "border-primary bg-primary/5" : "border-border"}`}
                >
                  <p>{c.title || "Direct conversation"}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.last_message || "No messages yet"}
                  </p>
                </button>
              ))
            )}
          </div>
          {data.friends.length > 0 && (
            <button
              className={`${subtleButton} mt-4`}
              onClick={async () => {
                const title = prompt("Group name:");
                if (!title) return;
                const ids = data.friends.slice(0, 49).map((f) => f.uid);
                try {
                  const c = await CommunityService.createGroup(title, ids);
                  await load();
                  setSelected(c.id);
                } catch (e) {
                  setError(e);
                }
              }}
            >
              Create group with friends
            </button>
          )}
        </Panel>
        <Panel title="Messages">
          {!selected ? (
            <Empty>Select a conversation.</Empty>
          ) : (
            <>
              <div className="mb-3 h-80 space-y-2 overflow-y-auto rounded border border-border bg-background/30 p-3">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg p-2 text-sm ${m.sender_id === session?.user?.uid ? "ml-8 bg-primary/15" : "mr-8 bg-secondary"}`}
                  >
                    <p className="text-xs text-muted-foreground">
                      {m.display_name}
                    </p>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!message.trim()) return;
                  try {
                    await CommunityService.send(selected, message);
                    setMessage("");
                    setMessages(await CommunityService.messages(selected));
                  } catch (e) {
                    setError(e);
                  }
                }}
              >
                <input
                  className={field}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write a message…"
                />
                <button className={button}>Send</button>
              </form>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
