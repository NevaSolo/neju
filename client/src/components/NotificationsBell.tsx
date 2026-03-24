import { useCallback, useEffect, useState } from "react";
import { api, type NotificationItem } from "../lib/api";
import { getSocket } from "../lib/socket";

export default function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const { notifications, unreadCount } = await api.notifications();
      setItems(notifications);
      setUnread(unreadCount);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    try {
      const s = getSocket();
      const onNew = (n: NotificationItem) => {
        setItems((prev) => [n, ...prev].slice(0, 80));
        setUnread((u) => u + (n.read ? 0 : 1));
      };
      s.on("notification:new", onNew);
      return () => {
        s.off("notification:new", onNew);
      };
    } catch {
      return undefined;
    }
  }, []);

  async function openPanel() {
    setOpen((o) => !o);
    await load();
  }

  async function readOne(id: number) {
    await api.markNotificationRead(id);
    setItems((prev) =>
      prev.map((x) => (x.id === id ? { ...x, read: true } : x))
    );
    setUnread((u) => Math.max(0, u - 1));
  }

  async function readAll() {
    await api.markAllNotificationsRead();
    setItems((prev) => prev.map((x) => ({ ...x, read: true })));
    setUnread(0);
  }

  return (
    <div className="notif-wrap">
      <button
        type="button"
        className="notif-bell"
        aria-label="Notifications"
        onClick={() => void openPanel()}
      >
        🔔
        {unread > 0 && <span className="notif-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <>
          <div className="notif-backdrop" onClick={() => setOpen(false)} aria-hidden />
          <div className="notif-panel">
            <div className="notif-panel-head">
              <strong>Notifications</strong>
              {items.some((x) => !x.read) && (
                <button type="button" className="link-btn" onClick={() => void readAll()}>
                  Tout lu
                </button>
              )}
            </div>
            <div className="notif-list">
              {items.length === 0 ? (
                <p className="notif-empty">Aucune notification</p>
              ) : (
                items.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`notif-item ${n.read ? "" : "unread"}`}
                    onClick={() => {
                      if (!n.read) void readOne(n.id);
                    }}
                  >
                    <div className="notif-title">{n.title}</div>
                    {n.body && <div className="notif-body">{n.body}</div>}
                    <div className="notif-time">
                      {new Date(n.created_at).toLocaleString()}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
