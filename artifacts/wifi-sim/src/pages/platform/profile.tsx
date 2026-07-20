import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { ProfileService } from "@/services/platform";
import { ErrorText, Panel, button, field, subtleButton } from "./shared";

const COUNTRY_CODES =
  "AD,AE,AF,AG,AI,AL,AM,AO,AQ,AR,AS,AT,AU,AW,AX,AZ,BA,BB,BD,BE,BF,BG,BH,BI,BJ,BL,BM,BN,BO,BQ,BR,BS,BT,BV,BW,BY,BZ,CA,CC,CD,CF,CG,CH,CI,CK,CL,CM,CN,CO,CR,CU,CV,CW,CX,CY,CZ,DE,DJ,DK,DM,DO,DZ,EC,EE,EG,EH,ER,ES,ET,FI,FJ,FK,FM,FO,FR,GA,GB,GD,GE,GF,GG,GH,GI,GL,GM,GN,GP,GQ,GR,GS,GT,GU,GW,GY,HK,HM,HN,HR,HT,HU,ID,IE,IL,IM,IN,IO,IQ,IR,IS,IT,JE,JM,JO,JP,KE,KG,KH,KI,KM,KN,KP,KR,KW,KY,KZ,LA,LB,LC,LI,LK,LR,LS,LT,LU,LV,LY,MA,MC,MD,ME,MF,MG,MH,MK,ML,MM,MN,MO,MP,MQ,MR,MS,MT,MU,MV,MW,MX,MY,MZ,NA,NC,NE,NF,NG,NI,NL,NO,NP,NR,NU,NZ,OM,PA,PE,PF,PG,PH,PK,PL,PM,PN,PR,PS,PT,PW,PY,QA,RE,RO,RS,RU,RW,SA,SB,SC,SD,SE,SG,SH,SI,SJ,SK,SL,SM,SN,SO,SR,SS,ST,SV,SX,SY,SZ,TC,TD,TF,TG,TH,TJ,TK,TL,TM,TN,TO,TR,TT,TV,TW,TZ,UA,UG,UM,US,UY,UZ,VA,VC,VE,VG,VI,VN,VU,WF,WS,YE,YT,ZA,ZM,ZW".split(
    ",",
  );

export function ProfileSetup({ standalone = false }: { standalone?: boolean }) {
  const { session, refresh } = useAuth();
  const [form, setForm] = useState({
    displayName: session?.user?.displayName ?? "",
    phone: "",
    countryCode: "EG",
    occupation: "student",
    organization: "",
  });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const names = useMemo(
    () => new Intl.DisplayNames([navigator.language], { type: "region" }),
    [],
  );
  useEffect(() => {
    if (standalone)
      void ProfileService.get().then((v) =>
        setForm({
          displayName: v.display_name ?? "",
          phone: v.phone ?? "",
          countryCode: v.country_code ?? "EG",
          occupation: v.occupation ?? "student",
          organization: v.organization ?? "",
        }),
      );
  }, [standalone]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await ProfileService.update(form);
      await refresh();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const content = (
    <Panel
      title={standalone ? "Profile settings" : "Complete your profile"}
      subtitle="Your country helps tailor engineering defaults. You can change these details later."
    >
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm text-muted-foreground">
          Display name
          <input
            className={`${field} mt-1`}
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            required
          />
        </label>
        <label className="block text-sm text-muted-foreground">
          Country
          <select
            className={`${field} mt-1`}
            value={form.countryCode}
            onChange={(e) => setForm({ ...form, countryCode: e.target.value })}
          >
            {COUNTRY_CODES.map((code) => (
              <option key={code} value={code}>
                {names.of(code) ?? code}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-muted-foreground">
          Occupation
          <select
            className={`${field} mt-1`}
            value={form.occupation}
            onChange={(e) => setForm({ ...form, occupation: e.target.value })}
          >
            {[
              "student",
              "engineer",
              "educator",
              "researcher",
              "developer",
              "designer",
              "professional",
              "hobbyist",
              "other",
            ].map((value) => (
              <option key={value} value={value}>
                {value[0].toUpperCase() + value.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-muted-foreground">
          Phone (optional)
          <input
            className={`${field} mt-1`}
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </label>
        <label className="block text-sm text-muted-foreground">
          Organization (optional)
          <input
            className={`${field} mt-1`}
            value={form.organization}
            onChange={(e) => setForm({ ...form, organization: e.target.value })}
          />
        </label>
        <ErrorText error={error} />
        <button className={button} disabled={busy}>
          {busy ? "Saving…" : "Save profile"}
        </button>
      </form>
    </Panel>
  );
  return standalone ? (
    content
  ) : (
    <div className="mx-auto mt-10 max-w-xl">{content}</div>
  );
}

export default function AccountPage() {
  const { session, logout } = useAuth();
  const [account, setAccount] = useState<any>();
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    void ProfileService.get().then(setAccount);
  }, []);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Identity, profile, and security.
        </p>
      </div>
      <Panel title="Account identity">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Email</dt>
            <dd>{session?.user?.email}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{session?.role}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Verified</dt>
            <dd>{session?.user?.emailVerified ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Country</dt>
            <dd>{account?.country_code ?? "Not set"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Occupation</dt>
            <dd className="capitalize">{account?.occupation ?? "Not set"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Organization</dt>
            <dd>{account?.organization ?? "Not set"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Saved simulations</dt>
            <dd>{account?.project_count ?? 0}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Activity entries</dt>
            <dd>{account?.activity_count ?? 0}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Member since</dt>
            <dd>
              {account?.created_at
                ? new Date(account.created_at).toLocaleDateString()
                : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Account ID</dt>
            <dd className="break-all font-mono text-xs">
              {session?.user?.uid}
            </dd>
          </div>
        </dl>
        <button
          className={`${subtleButton} mt-5`}
          onClick={() => void logout()}
        >
          Sign out
        </button>
      </Panel>
      <ProfileSetup standalone />
      <Panel
        title="Password security"
        subtitle="Replace your current or temporary password with a new one."
      >
        <form
          className="flex max-w-xl flex-col gap-3 sm:flex-row"
          onSubmit={async (event) => {
            event.preventDefault();
            setPasswordBusy(true);
            setError(undefined);
            setNotice("");
            try {
              await ProfileService.setPassword(newPassword);
              setNewPassword("");
              setNotice("Password updated successfully.");
            } catch (cause) {
              setError(cause);
            } finally {
              setPasswordBusy(false);
            }
          }}
        >
          <label className="flex-1 text-sm text-muted-foreground">
            New password
            <input
              className={`${field} mt-1`}
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          <button className={`${button} sm:self-end`} disabled={passwordBusy}>
            {passwordBusy ? "Updating…" : "Change password"}
          </button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          Use at least 10 characters with a letter and number.
        </p>
      </Panel>
      {notice && (
        <p className="rounded border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
      {session?.internalRole !== "owner" && (
        <Panel
          title="Delete account"
          subtitle="This permanently deletes your account and all owned data. This cannot be undone."
        >
          <button
            className="rounded border border-red-500/50 bg-red-500/10 px-4 py-2 text-sm text-red-300"
            onClick={async () => {
              const confirmation = prompt(
                `Type ${session?.user?.email} to permanently delete your account:`,
              );
              if (!confirmation) return;
              if (
                !confirm("Final confirmation: permanently delete this account?")
              )
                return;
              try {
                await ProfileService.deleteAccount(confirmation);
                await logout();
              } catch (e) {
                setError(e);
              }
            }}
          >
            Permanently delete account
          </button>
        </Panel>
      )}
    </div>
  );
}
