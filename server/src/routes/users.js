import { Router } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import multer from "multer";
import db from "../db.js";
import { authMiddleware } from "../auth.js";
import { uploadPublicUrl } from "../util/urls.js";

const _routesDir = path.dirname(fileURLToPath(import.meta.url));
const AVATAR_DIR = path.join(_routesDir, "..", "..", "uploads", "avatars");
fs.mkdirSync(AVATAR_DIR, { recursive: true });

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, AVATAR_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || ".jpg";
      cb(null, `avatar-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const m = (file.mimetype || "").toLowerCase();
    const ok =
      /^image\/(jpeg|jpg|pjpeg|png|gif|webp|x-png)$/.test(m) ||
      m === "image/x-png";
    cb(ok ? null : new Error("Image requise (JPEG, PNG, GIF, WebP)"), ok);
  },
});

const router = Router();
router.use(authMiddleware);

function rowToUser(row) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    display_name: row.display_name,
    avatar_url: uploadPublicUrl(row.avatar_url),
    bio: row.bio ?? null,
    created_at: row.created_at,
  };
}

router.get("/me", (req, res) => {
  const user = db
    .prepare(
      `SELECT id, email, username, display_name, avatar_url, bio, created_at FROM users WHERE id = ?`
    )
    .get(req.userId);
  if (!user) return res.status(404).json({ error: "Utilisateur introuvable" });
  res.json(rowToUser(user));
});

export function avatarMulterStep(req, res, next) {
  avatarUpload.single("file")(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || "Envoi impossible" });
    }
    next();
  });
}

export function handleAvatarPost(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: "Fichier requis" });
  }
  const rel = path.join("avatars", req.file.filename).replace(/\\/g, "/");
  const row = db.prepare(`SELECT avatar_url FROM users WHERE id = ?`).get(req.userId);
  if (row?.avatar_url) {
    const uploadsRoot = path.join(_routesDir, "..", "..", "uploads");
    const oldPath = path.join(uploadsRoot, row.avatar_url);
    fs.unlink(oldPath, () => {});
  }
  db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`).run(rel, req.userId);
  const user = db
    .prepare(
      `SELECT id, email, username, display_name, avatar_url, bio, created_at FROM users WHERE id = ?`
    )
    .get(req.userId);
  res.json(rowToUser(user));
}

router.patch("/me", (req, res) => {
  const { displayName, username, bio } = req.body || {};
  const row = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.userId);
  if (!row) return res.status(404).json({ error: "Utilisateur introuvable" });

  let nextName = row.display_name;
  let nextUser = row.username;
  let nextBio = row.bio ?? null;

  if (displayName !== undefined) {
    const d = String(displayName).trim();
    if (d.length < 1 || d.length > 80) {
      return res.status(400).json({ error: "Nom affiché : 1 à 80 caractères" });
    }
    nextName = d;
  }
  if (username !== undefined) {
    const u = String(username).trim().toLowerCase().replace(/\s+/g, "_");
    if (u.length < 2 || u.length > 32) {
      return res.status(400).json({ error: "Pseudo : 2 à 32 caractères" });
    }
    if (u !== row.username) {
      const taken = db.prepare(`SELECT id FROM users WHERE username = ? AND id != ?`).get(u, req.userId);
      if (taken) return res.status(409).json({ error: "Ce pseudo est déjà pris" });
    }
    nextUser = u;
  }
  if (bio !== undefined) {
    const b = String(bio).trim();
    if (b.length > 500) {
      return res.status(400).json({ error: "Bio : 500 caractères maximum" });
    }
    nextBio = b || null;
  }

  db.prepare(
    `UPDATE users SET display_name = ?, username = ?, bio = ? WHERE id = ?`
  ).run(nextName, nextUser, nextBio, req.userId);

  const user = db
    .prepare(
      `SELECT id, email, username, display_name, avatar_url, bio, created_at FROM users WHERE id = ?`
    )
    .get(req.userId);
  res.json(rowToUser(user));
});

/** Recherche d'utilisateurs par pseudo ou nom affiché */
router.get("/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) {
    return res.json({ users: [] });
  }
  const like = `%${q}%`;
  const users = db
    .prepare(
      `SELECT id, username, display_name, avatar_url, bio FROM users
       WHERE id != ? AND (username LIKE ? OR display_name LIKE ?)
       ORDER BY username LIMIT 30`
    )
    .all(req.userId, like, like);
  res.json({
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      display_name: u.display_name,
      avatar_url: uploadPublicUrl(u.avatar_url),
      bio: u.bio ?? null,
    })),
  });
});

export default router;
