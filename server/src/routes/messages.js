import { Router } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import multer from "multer";
import db from "../db.js";
import { authMiddleware } from "../auth.js";
import { emitToConversation } from "../realtime.js";

const _dir = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS = path.join(_dir, "..", "..", "uploads");
fs.mkdirSync(UPLOADS, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || ".bin";
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^image\/|^audio\/|^video\//.test(file.mimetype);
    cb(ok ? null : new Error("Type de fichier non autorisé (image, audio ou vidéo)"), ok);
  },
});

const router = Router();
router.use(authMiddleware);

function orderedPair(a, b) {
  return a < b ? [a, b] : [b, a];
}

function getOrCreateConversation(userId, otherId) {
  const [low, high] = orderedPair(userId, otherId);
  let conv = db.prepare(`SELECT id FROM conversations WHERE user_low = ? AND user_high = ?`).get(low, high);
  if (!conv) {
    const info = db.prepare(`INSERT INTO conversations (user_low, user_high) VALUES (?, ?)`).run(low, high);
    conv = { id: info.lastInsertRowid };
  }
  return conv.id;
}

/** Vérifie que les deux users sont amis */
function areFriends(a, b) {
  const f = db
    .prepare(
      `SELECT id FROM friendships WHERE status = 'accepted' AND
       ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
    )
    .get(a, b, b, a);
  return !!f;
}

function publicBase() {
  return process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`;
}

function mimeToType(mime) {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "image";
}

function enrichMessagesWithReactions(rows) {
  if (!rows.length) return rows.map((r) => ({ ...r, reactions: [] }));
  const ids = rows.map((r) => Number(r.id)).filter((id) => Number.isFinite(id));
  if (!ids.length) return rows.map((r) => ({ ...r, reactions: [] }));
  const placeholders = ids.map(() => "?").join(", ");
  const rr = db
    .prepare(
      `SELECT message_id, user_id, emoji
       FROM message_reactions
       WHERE message_id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...ids);
  const reactionsByMsg = new Map();
  for (const r of rr) {
    const list = reactionsByMsg.get(r.message_id) || [];
    list.push({ user_id: r.user_id, emoji: r.emoji });
    reactionsByMsg.set(r.message_id, list);
  }
  return rows.map((m) => ({ ...m, reactions: reactionsByMsg.get(m.id) || [] }));
}

export function formatMessage(row, base = publicBase()) {
  const fn = row.media_path ? path.basename(String(row.media_path)) : null;
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    sender_id: row.sender_id,
    type: row.type,
    body: row.body,
    media_url: fn ? `${base}/uploads/${fn}` : null,
    reply_to_message_id: row.reply_to_message_id ?? null,
    delivered_at: row.delivered_at ?? null,
    read_at: row.read_at ?? null,
    reactions: row.reactions || [],
    created_at: row.created_at,
  };
}

router.get("/history/:otherUserId", (req, res) => {
  const otherId = Number(req.params.otherUserId);
  if (!otherId || otherId === req.userId) {
    return res.status(400).json({ error: "Utilisateur invalide" });
  }
  if (!areFriends(req.userId, otherId)) {
    return res.status(403).json({ error: "Vous devez être amis pour discuter" });
  }
  const convId = getOrCreateConversation(req.userId, otherId);
  const toAck = db
    .prepare(
      `SELECT id
       FROM messages
       WHERE conversation_id = ? AND sender_id != ? AND deleted_at IS NULL
         AND (delivered_at IS NULL OR read_at IS NULL)`
    )
    .all(convId, req.userId);
  db.prepare(
    `UPDATE messages
     SET delivered_at = COALESCE(delivered_at, datetime('now')),
         read_at = datetime('now')
     WHERE conversation_id = ? AND sender_id != ? AND deleted_at IS NULL`
  ).run(convId, req.userId);
  for (const m of toAck) {
    const updated = db
      .prepare(`SELECT id, conversation_id, delivered_at, read_at FROM messages WHERE id = ?`)
      .get(m.id);
    if (updated) emitToConversation(convId, "message:status", updated);
  }
  const rows = db
    .prepare(
      `SELECT m.id, m.conversation_id, m.sender_id, m.type, m.body, m.media_path,
              m.reply_to_message_id, m.delivered_at, m.read_at, m.created_at
       FROM messages m
       WHERE m.conversation_id = ? AND (m.deleted_at IS NULL)
       ORDER BY m.id ASC LIMIT 500`
    )
    .all(convId);
  const base = publicBase();
  const messages = enrichMessagesWithReactions(rows).map((m) => formatMessage(m, base));
  res.json({ conversationId: convId, messages });
});

router.post("/text/:otherUserId", (req, res) => {
  const otherId = Number(req.params.otherUserId);
  const text = String(req.body?.text ?? "").trim();
  if (!otherId || otherId === req.userId) {
    return res.status(400).json({ error: "Utilisateur invalide" });
  }
  if (!text) {
    return res.status(400).json({ error: "Message vide" });
  }
  if (!areFriends(req.userId, otherId)) {
    return res.status(403).json({ error: "Vous devez être amis pour discuter" });
  }
  const convId = getOrCreateConversation(req.userId, otherId);
  const replyToMessageId = Number(req.body?.replyToMessageId);
  const row = appendMessage(
    convId,
    req.userId,
    "text",
    text,
    null,
    Number.isFinite(replyToMessageId) && replyToMessageId > 0 ? replyToMessageId : null
  );
  const payload = formatMessage(row);
  emitToConversation(convId, "message:new", payload);
  res.json({ message: payload });
});

router.post("/media/:otherUserId", (req, res, next) => {
  upload.single("file")(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || "Envoi du fichier impossible" });
    }
    next();
  });
}, (req, res) => {
  const otherId = Number(req.params.otherUserId);
  if (!otherId || otherId === req.userId) {
    return res.status(400).json({ error: "Utilisateur invalide" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Fichier requis" });
  }
  if (!areFriends(req.userId, otherId)) {
    return res.status(403).json({ error: "Vous devez être amis pour discuter" });
  }
  const convId = getOrCreateConversation(req.userId, otherId);
  const type = mimeToType(req.file.mimetype);
  const replyToMessageId = Number(req.body?.replyToMessageId);
  const row = appendMessage(
    convId,
    req.userId,
    type,
    null,
    req.file.filename,
    Number.isFinite(replyToMessageId) && replyToMessageId > 0 ? replyToMessageId : null
  );
  const payload = formatMessage(row);
  emitToConversation(convId, "message:new", payload);
  res.json({ message: payload });
});

router.delete("/:messageId", (req, res) => {
  const messageId = Number(req.params.messageId);
  if (!Number.isFinite(messageId) || messageId < 1) {
    return res.status(400).json({ error: "Message invalide" });
  }
  const row = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(messageId);
  if (!row) {
    return res.status(404).json({ error: "Message introuvable" });
  }
  if (row.deleted_at) {
    return res.json({ ok: true });
  }
  if (row.sender_id !== req.userId) {
    return res
      .status(403)
      .json({ error: "Vous ne pouvez supprimer que vos propres messages" });
  }
  const conv = db
    .prepare(`SELECT id, user_low, user_high FROM conversations WHERE id = ?`)
    .get(row.conversation_id);
  if (!conv) {
    return res.status(404).json({ error: "Conversation introuvable" });
  }
  const uid = req.userId;
  if (conv.user_low !== uid && conv.user_high !== uid) {
    return res.status(403).json({ error: "Accès refusé" });
  }
  const other = conv.user_low === uid ? conv.user_high : conv.user_low;
  if (!areFriends(uid, other)) {
    return res.status(403).json({ error: "Vous devez être amis pour discuter" });
  }
  db.prepare(`UPDATE messages SET deleted_at = datetime('now') WHERE id = ?`).run(messageId);
  emitToConversation(row.conversation_id, "message:deleted", {
    id: messageId,
    conversation_id: row.conversation_id,
  });
  res.json({ ok: true });
});

router.patch("/:messageId/read", (req, res) => {
  const messageId = Number(req.params.messageId);
  if (!Number.isFinite(messageId) || messageId < 1) {
    return res.status(400).json({ error: "Message invalide" });
  }
  const msg = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(messageId);
  if (!msg || msg.deleted_at) {
    return res.status(404).json({ error: "Message introuvable" });
  }
  const conv = db
    .prepare(`SELECT id, user_low, user_high FROM conversations WHERE id = ?`)
    .get(msg.conversation_id);
  if (!conv) return res.status(404).json({ error: "Conversation introuvable" });
  if (conv.user_low !== req.userId && conv.user_high !== req.userId) {
    return res.status(403).json({ error: "Accès refusé" });
  }
  if (msg.sender_id === req.userId) return res.json({ ok: true });
  db.prepare(
    `UPDATE messages
     SET delivered_at = COALESCE(delivered_at, datetime('now')),
         read_at = datetime('now')
     WHERE id = ?`
  ).run(messageId);
  const updated = db.prepare(`SELECT id, conversation_id, delivered_at, read_at FROM messages WHERE id = ?`).get(messageId);
  emitToConversation(msg.conversation_id, "message:status", updated);
  res.json({ ok: true });
});

router.post("/:messageId/reaction", (req, res) => {
  const messageId = Number(req.params.messageId);
  const emoji = String(req.body?.emoji ?? "").trim();
  if (!Number.isFinite(messageId) || messageId < 1) {
    return res.status(400).json({ error: "Message invalide" });
  }
  if (!emoji || emoji.length > 8) {
    return res.status(400).json({ error: "Emoji invalide" });
  }
  const msg = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(messageId);
  if (!msg || msg.deleted_at) {
    return res.status(404).json({ error: "Message introuvable" });
  }
  const conv = db
    .prepare(`SELECT id, user_low, user_high FROM conversations WHERE id = ?`)
    .get(msg.conversation_id);
  if (!conv) return res.status(404).json({ error: "Conversation introuvable" });
  if (conv.user_low !== req.userId && conv.user_high !== req.userId) {
    return res.status(403).json({ error: "Accès refusé" });
  }
  db.prepare(
    `INSERT INTO message_reactions (message_id, user_id, emoji)
     VALUES (?, ?, ?)
     ON CONFLICT(message_id, user_id)
     DO UPDATE SET emoji = excluded.emoji, created_at = datetime('now')`
  ).run(messageId, req.userId, emoji);
  const reactions = db
    .prepare(`SELECT user_id, emoji FROM message_reactions WHERE message_id = ? ORDER BY id ASC`)
    .all(messageId);
  emitToConversation(msg.conversation_id, "message:reactions", {
    id: messageId,
    conversation_id: msg.conversation_id,
    reactions,
  });
  res.json({ ok: true, reactions });
});

export function appendMessage(conversationId, senderId, type, body, mediaPath, replyToMessageId = null) {
  const info = db
    .prepare(
      `INSERT INTO messages (conversation_id, sender_id, type, body, media_path, reply_to_message_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      conversationId,
      senderId,
      type,
      body || null,
      mediaPath || null,
      replyToMessageId || null
    );
  return db.prepare(`SELECT * FROM messages WHERE id = ?`).get(info.lastInsertRowid);
}

export { getOrCreateConversation, areFriends };

export default router;
