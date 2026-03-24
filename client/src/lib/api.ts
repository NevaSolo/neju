/**
 * En dev, appel direct vers l’API sur :4000 (évite 404 du proxy Vite et assure les mêmes routes).
 * Pour une autre URL, définir `VITE_API_URL`.
 */
export function apiBaseUrl(): string {
  const env = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/$/, "");
  if (env) return env;
  if (import.meta.env.DEV) return "http://localhost:4000";
  return "";
}

/** URL absolue vers l’API (évite doubles slash et erreurs de concaténation). */
export function apiUrl(path: string): string {
  const base = apiBaseUrl().replace(/\/$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  if (!base) return p;
  return `${base}${p}`;
}

export function getToken(): string | null {
  return localStorage.getItem("token");
}

export function setToken(t: string | null) {
  if (t) localStorage.setItem("token", t);
  else localStorage.removeItem("token");
}

function logApiError(
  label: string,
  info: Record<string, unknown>
): void {
  console.error(`[API] ${label}`, info);
}

function parseJsonBody(text: string, url: string, method: string, status: number): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const html = /^\s*</.test(text);
    logApiError("Réponse non-JSON", {
      method,
      url,
      status,
      probableHtml: html,
      extrait: text.slice(0, 400),
    });
    throw new Error(
      html
        ? "Le serveur a renvoyé une page HTML (souvent proxy ou API arrêtée). Vérifiez que l’API tourne sur le port 4000."
        : "Réponse invalide du serveur"
    );
  }
}

async function req<T>(
  path: string,
  opts: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const headers: HeadersInit = { ...(opts.headers || {}) };
  const token = getToken();
  if (token) (headers as Record<string, string>).Authorization = `Bearer ${token}`;
  let body = opts.body;
  if (opts.json !== undefined) {
    (headers as Record<string, string>)["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  }
  const method = opts.method || "GET";
  const url = apiUrl(path);
  let r: Response;
  try {
    r = await fetch(url, { ...opts, headers, body });
  } catch (e) {
    logApiError("Échec réseau (fetch)", {
      method,
      url,
      erreur: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }
  const text = await r.text();
  const data = parseJsonBody(text, url, method, r.status) as Record<string, unknown>;
  if (!r.ok) {
    const err = (data.error as string) || r.statusText;
    logApiError("Erreur HTTP", {
      method,
      url,
      status: r.status,
      message: err,
      corps: text.slice(0, 400),
    });
    throw new Error(err);
  }
  return data as T;
}

async function fetchMultipartJson<T>(
  path: string,
  formData: FormData
): Promise<T> {
  const method = "POST";
  const url = apiUrl(path);
  const token = getToken()?.trim();
  if (!token) {
    logApiError("Pas de jeton (multipart)", { url });
    throw new Error("Session expirée — reconnectez-vous.");
  }
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${token}`);
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      headers,
      body: formData,
    });
  } catch (e) {
    logApiError("Échec réseau (fetch multipart)", {
      method,
      url,
      erreur: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }
  const text = await r.text();
  const data = parseJsonBody(text, url, method, r.status) as Record<string, unknown>;
  if (!r.ok) {
    const err = (data.error as string) || r.statusText;
    logApiError("Erreur HTTP (multipart)", {
      method,
      url,
      status: r.status,
      message: err,
      corps: text.slice(0, 400),
    });
    throw new Error(err);
  }
  return data as T;
}

export type User = {
  id: number;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
};

export type NotificationItem = {
  id: number;
  user_id: number;
  type: string;
  title: string;
  body: string | null;
  read: boolean;
  ref_id: number | null;
  created_at: string;
};

export const api = {
  register(body: {
    email: string;
    password: string;
    username: string;
    displayName: string;
  }) {
    return req<{ user: User; token: string }>("/api/auth/register", {
      method: "POST",
      json: body,
    });
  },
  login(body: { email: string; password: string }) {
    return req<{ user: User; token: string }>("/api/auth/login", {
      method: "POST",
      json: body,
    });
  },
  me() {
    return req<User>("/api/users/me");
  },
  updateProfile(body: { displayName?: string; username?: string; bio?: string }) {
    return req<User>("/api/users/me", { method: "PATCH", json: body });
  },
  async uploadAvatar(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    return fetchMultipartJson<User>("/api/users/me/avatar", fd);
  },
  searchUsers(q: string) {
    return req<{ users: UserLite[] }>(
      `/api/users/search?q=${encodeURIComponent(q)}`
    );
  },
  friendRequest(userId: number) {
    return req<{ ok: boolean }>("/api/friends/request", {
      method: "POST",
      json: { userId },
    });
  },
  pendingRequests() {
    return req<{ requests: FriendRequest[] }>("/api/friends/pending");
  },
  acceptRequest(friendshipId: number) {
    return req<{ ok: boolean }>("/api/friends/accept", {
      method: "POST",
      json: { friendshipId },
    });
  },
  friends() {
    return req<{ friends: UserLite[] }>("/api/friends/list");
  },
  notifications() {
    return req<{ notifications: NotificationItem[]; unreadCount: number }>(
      "/api/notifications"
    );
  },
  markNotificationRead(id: number) {
    return req<{ ok: boolean }>(`/api/notifications/${id}/read`, {
      method: "PATCH",
    });
  },
  markAllNotificationsRead() {
    return req<{ ok: boolean }>("/api/notifications/read-all", {
      method: "POST",
    });
  },
  messagesHistory(otherUserId: number) {
    return req<{ conversationId: number; messages: Message[] }>(
      `/api/messages/history/${otherUserId}`
    );
  },
  sendText(otherUserId: number, text: string, replyToMessageId?: number | null) {
    return req<{ message: Message }>(`/api/messages/text/${otherUserId}`, {
      method: "POST",
      json: { text, replyToMessageId: replyToMessageId ?? null },
    });
  },
  async sendMedia(otherUserId: number, file: File, replyToMessageId?: number | null) {
    const fd = new FormData();
    fd.append("file", file);
    if (replyToMessageId) fd.append("replyToMessageId", String(replyToMessageId));
    return fetchMultipartJson<{ message: Message }>(
      `/api/messages/media/${otherUserId}`,
      fd
    );
  },
  deleteMessage(messageId: number) {
    return req<{ ok: boolean }>(`/api/messages/${messageId}`, {
      method: "DELETE",
    });
  },
  markMessageRead(messageId: number) {
    return req<{ ok: boolean }>(`/api/messages/${messageId}/read`, {
      method: "PATCH",
    });
  },
  reactToMessage(messageId: number, emoji: string) {
    return req<{ ok: boolean; reactions: { user_id: number; emoji: string }[] }>(
      `/api/messages/${messageId}/reaction`,
      {
        method: "POST",
        json: { emoji },
      }
    );
  },
};

export type UserLite = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio?: string | null;
};

export type FriendRequest = {
  friendship_id: number;
  requester_id: number;
  id: number;
  username: string;
  display_name: string;
  avatar_url: string | null;
};

export type Message = {
  id: number;
  conversation_id: number;
  sender_id: number;
  type: "text" | "image" | "audio" | "video";
  body: string | null;
  media_url: string | null;
  reply_to_message_id: number | null;
  delivered_at: string | null;
  read_at: string | null;
  reactions: { user_id: number; emoji: string }[];
  created_at: string;
};
