export type Role = "Owner" | "Administrator" | "User";

export interface SessionPayload {
  authenticated: boolean;
  user?: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    profileComplete: boolean;
  };
  role?: Role;
  internalRole?: "owner" | "admin" | "restricted_admin" | "user";
  features?: Record<string, boolean>;
  blocked?: boolean;
  blockReason?: string | null;
  provider?: string;
  hasPassword?: boolean;
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/platform${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const value: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = value?.error;
    throw new ApiError(
      error?.code ?? "REQUEST_FAILED",
      error?.message ?? "The request failed.",
      response.status,
    );
  }
  return value as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const AuthService = {
  session: () => request<SessionPayload>("/auth/session"),
  register: (body: unknown) =>
    request<{ ok: true; developmentToken?: string }>(
      "/auth/register",
      json("POST", body),
    ),
  login: (body: unknown) =>
    request<{ ok: true }>("/auth/login", json("POST", body)),
  google: (credential: string, turnstileToken?: string) =>
    request<{ ok: true }>(
      "/auth/google",
      json("POST", { credential, turnstileToken }),
    ),
  resendVerification: () =>
    request<{ ok: true; developmentToken?: string }>(
      "/auth/resend-verification",
      json("POST"),
    ),
  confirmVerification: (token: string) =>
    request<{ ok: true }>(
      "/auth/confirm-verification",
      json("POST", { token }),
    ),
  confirmPasswordChange: (token: string, password: string) =>
    request<{ ok: true }>(
      "/auth/password-change/confirm",
      json("POST", { token, password }),
    ),
  logout: () =>
    request<{ ok: true; redirect?: string }>("/auth/logout", json("POST")),
};

export const ProfileService = {
  get: () => request<any>("/account"),
  update: (body: unknown) =>
    request<{ ok: true }>("/account/profile", json("PATCH", body)),
  setInitialPassword: (password: string) =>
    request<{ ok: true }>(
      "/account/initial-password",
      json("POST", { password }),
    ),
  requestPasswordChange: () =>
    request<{ ok: true }>("/account/password-change/request", json("POST")),
  requestEmailChange: (newEmail: string, password: string) =>
    request<any>(
      "/account/email-change/request",
      json("POST", { newEmail, password }),
    ),
  confirmEmailChange: (token: string) =>
    request<{ ok: true }>(
      "/account/email-change/confirm",
      json("POST", { token }),
    ),
  deleteAccount: (confirmation: string) =>
    request<{ ok: true }>(
      "/account",
      json("DELETE", { password: confirmation, confirmation }),
    ),
};

export const WorkspaceService = {
  saves: () => request<any[]>("/saves"),
  save: (body: unknown) =>
    request<{ id: string }>("/saves", json("POST", body)),
  updateSave: (id: string, body: unknown) =>
    request(`/saves/${encodeURIComponent(id)}`, json("PATCH", body)),
  deleteSave: (id: string) =>
    request(`/saves/${encodeURIComponent(id)}`, json("DELETE")),
  history: () => request<any[]>("/activity"),
  shared: () => request<any[]>("/shared"),
  share: (id: string, email: string, permission: "view" | "copy") =>
    request(
      `/saves/${encodeURIComponent(id)}/share`,
      json("POST", { email, permission }),
    ),
};

export const CommunityService = {
  directory: (email: string) =>
    request<any>(`/directory?email=${encodeURIComponent(email)}`),
  friends: () => request<{ friends: any[]; requests: any[] }>("/friends"),
  requestFriend: (email: string) =>
    request<any>("/friends/requests", json("POST", { email })),
  respond: (id: string, accept: boolean) =>
    request<any>(`/friends/requests/${id}/respond`, json("POST", { accept })),
  conversations: () => request<any[]>("/conversations"),
  createGroup: (title: string, memberIds: string[]) =>
    request<any>("/conversations/groups", json("POST", { title, memberIds })),
  messages: (id: string) => request<any[]>(`/conversations/${id}/messages`),
  send: (id: string, body: string) =>
    request<any>(`/conversations/${id}/messages`, json("POST", { body })),
  notifications: () => request<any[]>("/notifications"),
  readNotification: (id: string) =>
    request(`/notifications/${id}/read`, json("POST")),
};

export const SupportService = {
  list: () => request<any[]>("/support"),
  create: (subject: string, message: string) =>
    request<any>("/support", json("POST", { subject, message })),
};

export const SessionService = {
  list: () => request<any>("/sessions"),
  heartbeat: () => request("/sessions/heartbeat", json("POST")),
  end: (id: string) =>
    request(`/sessions/${encodeURIComponent(id)}`, json("DELETE")),
};

export const AdminService = {
  overview: () => request<any>("/admin/overview"),
  users: (search = "") =>
    request<any[]>(`/admin/users?q=${encodeURIComponent(search)}`),
  block: (id: string, reason: string) =>
    request(`/admin/users/${id}/block`, json("POST", { reason })),
  unblock: (id: string) => request(`/admin/users/${id}/unblock`, json("POST")),
  deleteUser: (id: string) => request(`/admin/users/${id}`, json("DELETE")),
  deleteUserConfirmed: (id: string, confirmation: string) =>
    request(`/admin/users/${id}`, json("DELETE", { confirmation })),
  assignAdmin: (email: string, role: "admin" | "restricted_admin") =>
    request("/admin/administrators", json("POST", { email, role })),
  administrators: () => request<any[]>("/admin/administrators"),
  removeAdministrator: (email: string) =>
    request(
      `/admin/administrators/${encodeURIComponent(email)}`,
      json("DELETE"),
    ),
  sessions: () => request<any[]>("/admin/sessions"),
  network: () => request<any>("/admin/network"),
  support: () => request<any[]>("/admin/support"),
  updateSupport: (id: string, body: unknown) =>
    request(`/admin/support/${id}`, json("PATCH", body)),
  audit: () => request<any[]>("/admin/audit"),
  cleanup: (dryRun: boolean) =>
    request<any>("/admin/cleanup", json("POST", { dryRun })),
};

export const PublicService = { config: () => request<any>("/public/config") };
