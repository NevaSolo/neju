import { Router } from "express";
import db from "../db.js";
import { authMiddleware } from "../auth.js";
import { formatNotification } from "../notificationService.js";

export function listNotifications(req, res) {
  const rows = db
    .prepare(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 80`
    )
    .all(req.userId);
  const unread = db
    .prepare(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0`)
    .get(req.userId).n;
  res.json({
    notifications: rows.map(formatNotification),
    unreadCount: unread,
  });
}

const router = Router();
router.use(authMiddleware);

router.patch("/:id/read", (req, res) => {
  const id = Number(req.params.id);
  const r = db
    .prepare(`UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?`)
    .run(id, req.userId);
  if (r.changes === 0) {
    return res.status(404).json({ error: "Notification introuvable" });
  }
  res.json({ ok: true });
});

router.post("/read-all", (req, res) => {
  db.prepare(`UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0`).run(
    req.userId
  );
  res.json({ ok: true });
});

export default router;
