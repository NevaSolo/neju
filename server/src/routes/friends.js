import { Router } from "express";
import db from "../db.js";
import { authMiddleware } from "../auth.js";
import { createNotification } from "../notificationService.js";
import { uploadPublicUrl } from "../util/urls.js";

const router = Router();
router.use(authMiddleware);

router.post("/request", (req, res) => {
  const { userId: targetId } = req.body || {};
  const tid = Number(targetId);
  if (!tid || tid === req.userId) {
    return res.status(400).json({ error: "Utilisateur invalide" });
  }
  const other = db.prepare(`SELECT id FROM users WHERE id = ?`).get(tid);
  if (!other) return res.status(404).json({ error: "Utilisateur introuvable" });

  const existing = db
    .prepare(
      `SELECT id, status, requester_id, addressee_id FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
    )
    .get(req.userId, tid, tid, req.userId);

  if (existing) {
    if (existing.status === "accepted") {
      return res.status(409).json({ error: "Vous êtes déjà amis" });
    }
    return res.status(409).json({ error: "Demande déjà en cours" });
  }

  const ins = db
    .prepare(
      `INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')`
    )
    .run(req.userId, tid);
  const requester = db
    .prepare(`SELECT display_name, username FROM users WHERE id = ?`)
    .get(req.userId);
  createNotification({
    userId: tid,
    type: "friend_request",
    title: "Nouvelle demande d'ami",
    body: `${requester.display_name} (@${requester.username}) souhaite vous ajouter.`,
    refId: ins.lastInsertRowid,
  });
  res.status(201).json({ ok: true });
});

router.post("/accept", (req, res) => {
  const { friendshipId } = req.body || {};
  const fid = Number(friendshipId);
  const row = db.prepare(`SELECT * FROM friendships WHERE id = ?`).get(fid);
  if (!row || row.addressee_id !== req.userId || row.status !== "pending") {
    return res.status(400).json({ error: "Demande introuvable" });
  }
  db.prepare(`UPDATE friendships SET status = 'accepted' WHERE id = ?`).run(fid);
  const accepter = db
    .prepare(`SELECT display_name, username FROM users WHERE id = ?`)
    .get(req.userId);
  createNotification({
    userId: row.requester_id,
    type: "friend_accepted",
    title: "Demande acceptée",
    body: `${accepter.display_name} (@${accepter.username}) a accepté votre demande.`,
    refId: fid,
  });
  res.json({ ok: true });
});

router.get("/pending", (req, res) => {
  const rows = db
    .prepare(
      `SELECT f.id AS friendship_id, f.requester_id, u.id, u.username, u.display_name, u.avatar_url
       FROM friendships f
       JOIN users u ON u.id = f.requester_id
       WHERE f.addressee_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`
    )
    .all(req.userId);
  res.json({
    requests: rows.map((r) => ({
      ...r,
      avatar_url: uploadPublicUrl(r.avatar_url),
    })),
  });
});

router.get("/list", (req, res) => {
  const rows = db
    .prepare(
      `SELECT DISTINCT u.id, u.username, u.display_name, u.avatar_url
       FROM friendships f
       JOIN users u ON (
         (f.requester_id = ? AND u.id = f.addressee_id) OR
         (f.addressee_id = ? AND u.id = f.requester_id)
       )
       WHERE f.status = 'accepted' AND u.id != ?
       ORDER BY u.username`
    )
    .all(req.userId, req.userId, req.userId);
  res.json({
    friends: rows.map((f) => ({
      ...f,
      avatar_url: uploadPublicUrl(f.avatar_url),
    })),
  });
});

export default router;
