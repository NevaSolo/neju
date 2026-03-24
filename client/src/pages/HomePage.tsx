import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Socket } from "socket.io-client";
import { useAuth } from "../context/AuthContext";
import Avatar from "../components/Avatar";
import NotificationsBell from "../components/NotificationsBell";
import ProfileModal from "../components/ProfileModal";
import EmojiPicker from "../components/EmojiPicker";
import GifPicker from "../components/GifPicker";
import {
  api,
  type FriendRequest,
  type Message,
  type UserLite,
} from "../lib/api";
import {
  type AppTheme,
  type ChatAccent,
  type ChatBubbleStyle,
  type ChatTextSize,
  type ChatSurfaceMode,
  analyzeImageBrightness,
  chatWallpaperOverlay,
  computeChatSurface,
  getAppTheme,
  getChatAccentForPeer,
  getChatBubbleStyleForPeer,
  getChatSurfaceModeForPeer,
  getChatTextSizeForPeer,
  getChatWallpaperForPeer,
  migrateLegacyWallpaperToPeerOnce,
  resizeImageFile,
  setAppTheme,
  setChatAccentForPeer,
  setChatBubbleStyleForPeer,
  setChatSurfaceModeForPeer,
  setChatTextSizeForPeer,
  setChatWallpaperForPeer,
} from "../lib/chatPrefs";
import { getSocket } from "../lib/socket";

function insertAtCursor(el: HTMLTextAreaElement, chunk: string) {
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const v = el.value;
  el.value = v.slice(0, start) + chunk + v.slice(end);
  const pos = start + chunk.length;
  el.selectionStart = el.selectionEnd = pos;
  el.focus();
}

export default function HomePage() {
  const { user, logout } = useAuth();
  const [friends, setFriends] = useState<UserLite[]>([]);
  const [pending, setPending] = useState<FriendRequest[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<UserLite[]>([]);
  const [peer, setPeer] = useState<UserLite | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [convId, setConvId] = useState<number | null>(null);
  const convIdRef = useRef<number | null>(null);
  const [text, setText] = useState("");
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [appTheme, setThemeState] = useState<AppTheme>(() => getAppTheme());
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  const [wallBrightness, setWallBrightness] = useState<number | null>(null);
  const [chatSurfaceMode, setChatSurfaceModeState] = useState<ChatSurfaceMode>("auto");
  const [isMobile, setIsMobile] = useState(false);
  const [showChatOpts, setShowChatOpts] = useState(false);
  const [flashIds, setFlashIds] = useState<number[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [chatTextSize, setChatTextSizeState] = useState<ChatTextSize>("normal");
  const [chatBubbleStyle, setChatBubbleStyleState] = useState<ChatBubbleStyle>("soft");
  const [chatAccent, setChatAccentState] = useState<ChatAccent>("mint");
  const [toast, setToast] = useState<{ id: number; text: string; kind: "error" | "success" } | null>(null);
  const [deletePromptId, setDeletePromptId] = useState<number | null>(null);
  const [presence, setPresence] = useState<Record<number, "online" | "offline" | "away">>({});
  const [typingByConv, setTypingByConv] = useState<Record<number, number[]>>({});
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [messageSearch, setMessageSearch] = useState("");

  const effectiveSurface = useMemo(
    () => computeChatSurface(chatSurfaceMode, wallBrightness),
    [chatSurfaceMode, wallBrightness]
  );
  const filteredMessages = useMemo(() => {
    const q = messageSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => (m.body || "").toLowerCase().includes(q));
  }, [messages, messageSearch]);
  const messageById = useMemo(
    () => new Map(messages.map((m) => [m.id, m] as const)),
    [messages]
  );
  const peerStatus = peer ? presence[peer.id] || "offline" : "offline";
  const typingText =
    peer && convId && (typingByConv[convId] || []).includes(peer.id)
      ? `${peer.display_name} est en train d'écrire...`
      : null;

  const refreshSidebar = useCallback(async () => {
    const [f, p] = await Promise.all([api.friends(), api.pendingRequests()]);
    setFriends(f.friends);
    setPending(p.requests);
  }, []);

  useEffect(() => {
    refreshSidebar().catch(() => {});
  }, [refreshSidebar]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 840px)");
    const apply = () => setIsMobile(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!peer) {
      setWallpaper(null);
      setWallBrightness(null);
      setChatSurfaceModeState("auto");
      return;
    }
    migrateLegacyWallpaperToPeerOnce(peer.id);
    setWallpaper(getChatWallpaperForPeer(peer.id));
    setChatSurfaceModeState(getChatSurfaceModeForPeer(peer.id));
    setChatTextSizeState(getChatTextSizeForPeer(peer.id));
    setChatBubbleStyleState(getChatBubbleStyleForPeer(peer.id));
    setChatAccentState(getChatAccentForPeer(peer.id));
  }, [peer]);

  useEffect(() => {
    if (!err) return;
    const id = Date.now();
    setToast({ id, text: err, kind: "error" });
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 3200);
    setErr(null);
    return () => window.clearTimeout(timer);
  }, [err]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!wallpaper) {
      setWallBrightness(null);
      return;
    }
    let cancelled = false;
    analyzeImageBrightness(wallpaper)
      .then((b) => {
        if (!cancelled) setWallBrightness(b);
      })
      .catch(() => {
        if (!cancelled) setWallBrightness(0.5);
      });
    return () => {
      cancelled = true;
    };
  }, [wallpaper]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchHits([]);
      return;
    }
    searchTimer.current = setTimeout(() => {
      api
        .searchUsers(q)
        .then((r) => setSearchHits(r.users))
        .catch(() => setSearchHits([]));
    }, 320);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [searchQ]);

  useEffect(() => {
    convIdRef.current = convId;
  }, [convId]);

  useEffect(() => {
    if (!user) return;
    try {
      const s = getSocket();
      socketRef.current = s;
      const onNew = (m: Message) => {
        const active = convIdRef.current;
        if (active === null || m.conversation_id !== active) return;
        setMessages((prev) => {
          if (prev.some((x) => x.id === m.id)) return prev;
          return [...prev, m];
        });
        if (m.sender_id !== user.id) {
          void api.markMessageRead(m.id).catch(() => {});
        }
      };
      const onDeleted = (payload: { id: number; conversation_id: number }) => {
        const active = convIdRef.current;
        if (active === null || payload.conversation_id !== active) return;
        setMessages((prev) => prev.filter((x) => x.id !== payload.id));
      };
      const onStatus = (payload: { id: number; conversation_id: number; delivered_at: string | null; read_at: string | null }) => {
        const active = convIdRef.current;
        if (active === null || payload.conversation_id !== active) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.id
              ? { ...m, delivered_at: payload.delivered_at, read_at: payload.read_at }
              : m
          )
        );
      };
      const onReactions = (payload: { id: number; conversation_id: number; reactions: { user_id: number; emoji: string }[] }) => {
        const active = convIdRef.current;
        if (active === null || payload.conversation_id !== active) return;
        setMessages((prev) =>
          prev.map((m) => (m.id === payload.id ? { ...m, reactions: payload.reactions } : m))
        );
      };
      const onPresenceSnapshot = (list: { userId: number; status: "online" | "away" }[]) => {
        setPresence((prev) => {
          const next: Record<number, "online" | "offline" | "away"> = { ...prev };
          for (const p of list) next[p.userId] = p.status;
          return next;
        });
      };
      const onPresenceUpdate = (p: { userId: number; status: "online" | "offline" | "away" }) => {
        setPresence((prev) => ({ ...prev, [p.userId]: p.status }));
      };
      const onTypingUpdate = (p: { conversation_id: number; user_id: number; typing: boolean }) => {
        setTypingByConv((prev) => {
          const current = prev[p.conversation_id] || [];
          const nextSet = new Set(current);
          if (p.typing) nextSet.add(p.user_id);
          else nextSet.delete(p.user_id);
          return { ...prev, [p.conversation_id]: Array.from(nextSet) };
        });
      };
      s.on("message:new", onNew);
      s.on("message:deleted", onDeleted);
      s.on("message:status", onStatus);
      s.on("message:reactions", onReactions);
      s.on("presence:snapshot", onPresenceSnapshot);
      s.on("presence:update", onPresenceUpdate);
      s.on("typing:update", onTypingUpdate);
      return () => {
        s.off("message:new", onNew);
        s.off("message:deleted", onDeleted);
        s.off("message:status", onStatus);
        s.off("message:reactions", onReactions);
        s.off("presence:snapshot", onPresenceSnapshot);
        s.off("presence:update", onPresenceUpdate);
        s.off("typing:update", onTypingUpdate);
      };
    } catch {
      return undefined;
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const markActive = () => socketRef.current?.emit("presence:active");
    let awayTimer = window.setTimeout(() => {
      socketRef.current?.emit("presence:away");
    }, 60000);
    const resetAway = () => {
      markActive();
      window.clearTimeout(awayTimer);
      awayTimer = window.setTimeout(() => {
        socketRef.current?.emit("presence:away");
      }, 60000);
    };
    window.addEventListener("mousemove", resetAway);
    window.addEventListener("keydown", resetAway);
    window.addEventListener("click", resetAway);
    return () => {
      window.removeEventListener("mousemove", resetAway);
      window.removeEventListener("keydown", resetAway);
      window.removeEventListener("click", resetAway);
      window.clearTimeout(awayTimer);
    };
  }, [user]);

  useEffect(() => {
    if (!peer || !user) return;
    setConvId(null);
    convIdRef.current = null;
    setMessages([]);
    let cancelled = false;
    (async () => {
      try {
        const { conversationId, messages: hist } = await api.messagesHistory(
          peer.id
        );
        if (cancelled) return;
        setConvId(conversationId);
        convIdRef.current = conversationId;
        setMessages(hist);
        try {
          const s = socketRef.current ?? getSocket();
          s.emit("join", { otherUserId: peer.id });
          s.emit("presence:active");
        } catch {
          /* ignore */
        }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Erreur");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [peer, user]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function pushFlash(id: number) {
    setFlashIds((f) => [...f, id]);
    window.setTimeout(() => {
      setFlashIds((f) => f.filter((x) => x !== id));
    }, 520);
  }

  async function sendChat() {
    if (!peer || !text.trim()) return;
    setErr(null);
    try {
      const { message } = await api.sendText(peer.id, text.trim(), replyTo?.id ?? null);
      setText("");
      setReplyTo(null);
      setMessages((prev) =>
        prev.some((x) => x.id === message.id) ? prev : [...prev, message]
      );
      if (message.sender_id === user?.id) pushFlash(message.id);
      socketRef.current?.emit("typing:stop", { otherUserId: peer.id });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Envoi impossible");
    }
  }

  async function sendFile(f: File) {
    if (!peer) return;
    setErr(null);
    try {
      const { message } = await api.sendMedia(peer.id, f, replyTo?.id ?? null);
      setReplyTo(null);
      setMessages((prev) =>
        prev.some((x) => x.id === message.id) ? prev : [...prev, message]
      );
      if (message.sender_id === user?.id) pushFlash(message.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Envoi impossible");
    }
  }

  async function startRecording() {
    if (!peer || recording) return;
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      recRef.current = mr;
      mr.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recRef.current = null;
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        if (blob.size < 16) return;
        await sendFile(new File([blob], "message.webm", { type: "audio/webm" }));
      };
      mr.start(200);
      setRecording(true);
    } catch {
      setErr("Microphone refusé ou indisponible");
    }
  }

  function stopRecording() {
    if (!recording) return;
    recRef.current?.stop();
  }

  async function addFriend(uid: number) {
    setErr(null);
    try {
      await api.friendRequest(uid);
      await refreshSidebar();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Demande impossible");
    }
  }

  async function accept(fid: number) {
    setErr(null);
    try {
      await api.acceptRequest(fid);
      await refreshSidebar();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Action impossible");
    }
  }

  function onThemeChange(t: AppTheme) {
    setThemeState(t);
    setAppTheme(t);
  }

  function onChatSurfaceChange(m: ChatSurfaceMode) {
    if (!peer) return;
    setChatSurfaceModeState(m);
    setChatSurfaceModeForPeer(peer.id, m);
  }

  async function onWallpaperPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || !peer) return;
    try {
      const dataUrl = await resizeImageFile(f);
      setChatWallpaperForPeer(peer.id, dataUrl);
      setWallpaper(dataUrl);
    } catch {
      setErr("Image invalide ou trop lourde");
    }
  }

  async function deleteMessage(messageId: number) {
    if (!peer) return;
    setErr(null);
    try {
      await api.deleteMessage(messageId);
      setMessages((prev) => prev.filter((x) => x.id !== messageId));
      setToast({ id: Date.now(), text: "Message supprimé", kind: "success" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Suppression impossible");
    }
  }

  function onChatTextSizeChange(size: ChatTextSize) {
    if (!peer) return;
    setChatTextSizeState(size);
    setChatTextSizeForPeer(peer.id, size);
  }

  function onChatBubbleStyleChange(style: ChatBubbleStyle) {
    if (!peer) return;
    setChatBubbleStyleState(style);
    setChatBubbleStyleForPeer(peer.id, style);
  }

  function onChatAccentChange(accent: ChatAccent) {
    if (!peer) return;
    setChatAccentState(accent);
    setChatAccentForPeer(peer.id, accent);
  }

  function onEmojiPick(emoji: string) {
    const el = textRef.current;
    if (el) {
      insertAtCursor(el, emoji);
      setText(el.value);
    } else {
      setText((t) => t + emoji);
    }
  }

  function onComposerInput(next: string) {
    setText(next);
    if (!peer) return;
    const s = socketRef.current;
    if (!s) return;
    if (next.trim().length > 0) s.emit("typing:start", { otherUserId: peer.id });
    else s.emit("typing:stop", { otherUserId: peer.id });
    s.emit("presence:active");
  }

  async function reactTo(messageId: number, emoji: string) {
    try {
      const r = await api.reactToMessage(messageId, emoji);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, reactions: r.reactions } : m))
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Réaction impossible");
    }
  }

  if (!user) return null;

  const overlay = chatWallpaperOverlay(effectiveSurface, appTheme);
  const chatStyle: CSSProperties =
    wallpaper && peer
      ? {
          backgroundImage: `linear-gradient(${overlay}, ${overlay}), url(${wallpaper})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : {};

  return (
    <div className="app-shell app-enter">
      <header className="app-header header-enter">
        <h1 className="app-title">Messages</h1>
        <div className="header-tools">
          <label className="theme-select-wrap">
            <span className="sr-only">Thème</span>
            <select
              className="theme-select"
              value={appTheme}
              onChange={(e) => onThemeChange(e.target.value as AppTheme)}
              aria-label="Thème de l'interface"
            >
              <option value="light">Clair</option>
              <option value="dark">Sombre</option>
              <option value="ocean">Océan</option>
            </select>
          </label>
          <NotificationsBell />
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setProfileOpen(true)}
          >
            Profil
          </button>
          <span className="header-user">
            {user.display_name}{" "}
            <span className="header-user-sub">(@{user.username})</span>
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => logout()}>
            Déconnexion
          </button>
        </div>
      </header>

      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
      {gifOpen && (
        <GifPicker
          onClose={() => setGifOpen(false)}
          onPickFile={(f) => void sendFile(f)}
          onError={(message) => setErr(message)}
        />
      )}
      {deletePromptId !== null && (
        <div className="modal-backdrop" onClick={() => setDeletePromptId(null)}>
          <div
            className="modal-card confirm-modal"
            role="dialog"
            aria-label="Confirmer la suppression"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Supprimer le message ?</h2>
            <p className="modal-hint">
              Cette action supprimera le message pour tout le monde.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeletePromptId(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const id = deletePromptId;
                  setDeletePromptId(null);
                  if (id !== null) void deleteMessage(id);
                }}
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div className={`toast-pop ${toast.kind}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}

      <div
        className={`app-main${isMobile && peer ? " mobile-chat-open" : ""}`}
      >
        <aside className="panel panel-enter">
          <div className="panel-scroll">
            <h2 className="panel-heading">Recherche</h2>
            <input
              type="search"
              className="search-input"
              placeholder="Pseudo ou nom (2+ caractères)"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            {searchHits.length > 0 && (
              <div className="card card-stagger" style={{ marginBottom: "1rem" }}>
                {searchHits.map((u) => (
                  <div key={u.id} className="search-hit">
                    <div className="search-hit-main">
                      <Avatar name={u.display_name} url={u.avatar_url} size={36} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{u.display_name}</div>
                        <div className="subtle">@{u.username}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      onClick={() => addFriend(u.id)}
                    >
                      Ajouter
                    </button>
                  </div>
                ))}
              </div>
            )}

            {pending.length > 0 && (
              <>
                <h2 className="panel-heading">Demandes reçues</h2>
                {pending.map((r) => (
                  <div key={r.friendship_id} className="card pending-card">
                    <div className="search-hit-main">
                      <Avatar name={r.display_name} url={r.avatar_url} size={36} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{r.display_name}</div>
                        <div className="subtle">@{r.username}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      onClick={() => accept(r.friendship_id)}
                    >
                      Accepter
                    </button>
                  </div>
                ))}
              </>
            )}

            <h2 className="panel-heading">Amis</h2>
            {friends.length === 0 ? (
              <p className="subtle">
                Ajoutez des amis via la recherche pour discuter.
              </p>
            ) : (
              friends.map((f) => (
                <div
                  key={f.id}
                  className={`friend-item ${peer?.id === f.id ? "active" : ""}`}
                  onClick={() => {
                    setPeer(f);
                    setErr(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPeer(f);
                      setErr(null);
                    }
                  }}
                >
                  <div className="search-hit-main">
                    <Avatar name={f.display_name} url={f.avatar_url} size={36} />
                    <div>
                      <div style={{ fontWeight: 600 }}>{f.display_name}</div>
                      <div className="subtle">@{f.username}</div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <section
          className="chat-area chat-enter"
          style={chatStyle}
          data-chat-surface={wallpaper && peer ? effectiveSurface : undefined}
        >
          {!peer ? (
            <div className="empty-state">
              <div>
                <p style={{ fontSize: "1.1rem", marginBottom: "0.5rem" }}>
                  Sélectionnez une conversation
                </p>
                <p style={{ fontSize: "0.95rem" }}>
                  Choisissez un ami dans la liste pour envoyer des messages texte,
                  emojis, GIF, photos, audio ou vidéo.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="chat-topbar">
                <div className="chat-topbar-start">
                  {isMobile && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small chat-back-btn"
                      onClick={() => {
                        setPeer(null);
                        setShowChatOpts(false);
                      }}
                      aria-label="Retour à la liste des conversations"
                    >
                      ←
                    </button>
                  )}
                  <Avatar name={peer.display_name} url={peer.avatar_url} size={40} />
                  <div className="chat-peer-meta">
                    <strong>{peer.display_name}</strong>
                    <span className="subtle">@{peer.username}</span>
                    <span className={`presence-chip ${peerStatus}`}>
                      {peerStatus === "online" ? "🟢 en ligne" : peerStatus === "away" ? "🟡 absent" : "⚫ hors ligne"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-small chat-customize-btn"
                  onClick={() => setShowChatOpts((v) => !v)}
                >
                  {isMobile ? "Fond" : "Personnaliser le chat"}
                </button>
              </div>
              {showChatOpts && (
                <div className="chat-opts">
                  <span className="subtle">Arrière-plan</span>
                  <label className="btn btn-ghost btn-small">
                    Choisir une image
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => void onWallpaperPick(e)}
                    />
                  </label>
                  {wallpaper && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => {
                        setChatWallpaperForPeer(peer.id, null);
                        setWallpaper(null);
                      }}
                    >
                      Retirer le fond
                    </button>
                  )}
                  <label className="subtle" style={{ marginLeft: "0.5rem" }}>
                    Contraste
                  </label>
                  <select
                    className="theme-select"
                    style={{ fontSize: "0.85rem", padding: "0.35rem 0.5rem" }}
                    value={chatSurfaceMode}
                    onChange={(e) => onChatSurfaceChange(e.target.value as ChatSurfaceMode)}
                    aria-label="Contraste du chat sur le fond"
                  >
                    <option value="auto">Auto (selon l&apos;image)</option>
                    <option value="dark">Dégradé sombre</option>
                    <option value="light">Dégradé clair</option>
                  </select>
                  <label className="subtle" style={{ marginLeft: "0.5rem" }}>
                    Texte
                  </label>
                  <select
                    className="theme-select"
                    style={{ fontSize: "0.85rem", padding: "0.35rem 0.5rem" }}
                    value={chatTextSize}
                    onChange={(e) => onChatTextSizeChange(e.target.value as ChatTextSize)}
                    aria-label="Taille du texte des messages"
                  >
                    <option value="small">Petit</option>
                    <option value="normal">Normal</option>
                    <option value="large">Grand</option>
                  </select>
                  <label className="subtle" style={{ marginLeft: "0.5rem" }}>
                    Bulles
                  </label>
                  <select
                    className="theme-select"
                    style={{ fontSize: "0.85rem", padding: "0.35rem 0.5rem" }}
                    value={chatBubbleStyle}
                    onChange={(e) =>
                      onChatBubbleStyleChange(e.target.value as ChatBubbleStyle)
                    }
                    aria-label="Style de bulle"
                  >
                    <option value="soft">Douces</option>
                    <option value="round">Très rondes</option>
                    <option value="square">Carrées</option>
                  </select>
                  <label className="subtle" style={{ marginLeft: "0.5rem" }}>
                    Couleur
                  </label>
                  <select
                    className="theme-select"
                    style={{ fontSize: "0.85rem", padding: "0.35rem 0.5rem" }}
                    value={chatAccent}
                    onChange={(e) => onChatAccentChange(e.target.value as ChatAccent)}
                    aria-label="Couleur des messages envoyés"
                  >
                    <option value="mint">Menthe</option>
                    <option value="ocean">Océan</option>
                    <option value="sunset">Sunset</option>
                  </select>
                </div>
              )}
              <div
                className="panel-scroll chat-messages"
                data-text-size={chatTextSize}
                data-bubble-style={chatBubbleStyle}
                data-accent={chatAccent}
              >
                <div className="chat-search-row">
                  <input
                    type="search"
                    className="search-input chat-search-input"
                    placeholder="Rechercher dans la discussion..."
                    value={messageSearch}
                    onChange={(e) => setMessageSearch(e.target.value)}
                  />
                </div>
                {filteredMessages.map((m) => {
                  const mine = m.sender_id === user.id;
                  const anim = mine && flashIds.includes(m.id);
                  const replyTarget = m.reply_to_message_id
                    ? messageById.get(m.reply_to_message_id)
                    : null;
                  const reactionSummary = m.reactions.reduce<Record<string, number>>((acc, r) => {
                    acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                    return acc;
                  }, {});
                  const ticks = mine
                    ? m.read_at
                      ? "✔✔ bleu = lu"
                      : m.delivered_at
                        ? "✔✔ reçu"
                        : "✔ envoyé"
                    : "";
                  return (
                    <div key={m.id} className={`msg-row ${mine ? "me" : ""}`}>
                      <div className={`msg-bubble ${anim ? "msg-sent-animate" : ""}`}>
                        <div className="msg-bubble-inner">
                          <div className="msg-bubble-content">
                            {replyTarget && (
                              <div className="msg-reply-quote">
                                ↪ {replyTarget.body || "Média"}
                              </div>
                            )}
                            {m.type === "text" && (
                              <div className="msg-text-body">{m.body}</div>
                            )}
                            {m.type === "image" && m.media_url && (
                              <img
                                src={m.media_url}
                                alt=""
                                className="msg-media"
                              />
                            )}
                            {m.type === "audio" && m.media_url && (
                              <audio controls src={m.media_url} className="msg-audio" />
                            )}
                            {m.type === "video" && m.media_url && (
                              <video controls src={m.media_url} className="msg-media" />
                            )}
                            <div className="msg-reactions-line">
                              {Object.entries(reactionSummary).map(([emoji, count]) => (
                                <span key={`${m.id}-${emoji}`} className="msg-reaction-pill">
                                  {emoji} {count}
                                </span>
                              ))}
                            </div>
                            <div className="msg-actions-line">
                              <button type="button" className="link-btn" onClick={() => setReplyTo(m)}>
                                Répondre
                              </button>
                              <button type="button" className="link-btn" onClick={() => void reactTo(m.id, "👍")}>
                                👍
                              </button>
                              <button type="button" className="link-btn" onClick={() => void reactTo(m.id, "❤️")}>
                                ❤️
                              </button>
                              <button type="button" className="link-btn" onClick={() => void reactTo(m.id, "😂")}>
                                😂
                              </button>
                            </div>
                          </div>
                          {mine && (
                            <button
                              type="button"
                              className="msg-delete-btn"
                              title="Supprimer ce message"
                              aria-label="Supprimer ce message"
                              onClick={() => setDeletePromptId(m.id)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <div className="msg-meta">
                          {new Date(m.created_at).toLocaleString()} {mine ? `• ${ticks}` : ""}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={listEndRef} />
              </div>
              <div className="chat-input-bar">
                {typingText && <div className="typing-indicator">{typingText}</div>}
                {replyTo && (
                  <div className="replying-banner">
                    Réponse à : {replyTo.body || "Média"}
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => setReplyTo(null)}
                    >
                      Annuler
                    </button>
                  </div>
                )}
                <div className="chat-input-toolbar">
                  <div className="emoji-wrap">
                    <button
                      type="button"
                      className="icon-btn"
                      title="Emoji"
                      onClick={() => setEmojiOpen((o) => !o)}
                    >
                      😀
                    </button>
                    {emojiOpen && (
                      <EmojiPicker
                        onPick={onEmojiPick}
                        onClose={() => setEmojiOpen(false)}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    title="GIF"
                    onClick={() => setGifOpen(true)}
                  >
                    GIF
                  </button>
                  <label className="icon-btn" title="Photo ou GIF fichier">
                    📷
                    <input
                      type="file"
                      accept="image/*,image/gif"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void sendFile(f);
                      }}
                    />
                  </label>
                  <label className="icon-btn" title="Vidéo">
                    🎬
                    <input
                      type="file"
                      accept="video/*"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void sendFile(f);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className={`icon-btn ${recording ? "recording" : ""}`}
                    title={recording ? "Arrêter" : "Message vocal"}
                    onClick={() => (recording ? stopRecording() : void startRecording())}
                  >
                    🎤
                  </button>
                </div>
                <div className="chat-input-compose">
                  <textarea
                    ref={textRef}
                    className="chat-textarea"
                    placeholder={
                      isMobile
                        ? "Message…"
                        : "Écrire un message… (Entrée pour envoyer)"
                    }
                    rows={isMobile ? 2 : 1}
                    value={text}
                    onChange={(e) => onComposerInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendChat();
                      }
                    }}
                    onBlur={() => {
                      if (peer) socketRef.current?.emit("typing:stop", { otherUserId: peer.id });
                    }}
                    enterKeyHint="send"
                    inputMode="text"
                  />
                  <button
                    type="button"
                    className="btn btn-primary chat-send-btn"
                    onClick={() => void sendChat()}
                    aria-label="Envoyer le message"
                    title="Envoyer"
                  >
                    <svg
                      className="chat-send-icon"
                      viewBox="0 0 24 24"
                      width={22}
                      height={22}
                      aria-hidden
                    >
                      <path
                        fill="currentColor"
                        d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
