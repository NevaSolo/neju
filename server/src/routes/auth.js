import { Router } from "express";
import bcrypt from "bcryptjs";
import db from "../db.js";
import { signToken } from "../auth.js";
import { uploadPublicUrl } from "../util/urls.js";

const router = Router();

router.post("/register", (req, res) => {
  const { email, password, username, displayName } = req.body || {};
  if (!email || !password || !username || !displayName) {
    return res.status(400).json({ error: "Champs requis : email, password, username, displayName" });
  }
  const emailNorm = String(email).trim().toLowerCase();
  const userNorm = String(username).trim().toLowerCase().replace(/\s+/g, "_");
  if (password.length < 6) {
    return res.status(400).json({ error: "Le mot de passe doit faire au moins 6 caractères" });
  }
  const hash = bcrypt.hashSync(password, 10);
  try {
    const info = db
      .prepare(
        `INSERT INTO users (email, password_hash, username, display_name) VALUES (?, ?, ?, ?)`
      )
      .run(emailNorm, hash, userNorm, String(displayName).trim());
    const user = db
      .prepare(`SELECT id, email, username, display_name, avatar_url, bio FROM users WHERE id = ?`)
      .get(info.lastInsertRowid);
    const token = signToken(user.id);
    return res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        display_name: user.display_name,
        avatar_url: uploadPublicUrl(user.avatar_url),
        bio: user.bio ?? null,
      },
      token,
    });
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "Email ou nom d'utilisateur déjà utilisé" });
    }
    throw e;
  }
});

router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email et mot de passe requis" });
  }
  const emailNorm = String(email).trim().toLowerCase();
  const row = db.prepare(`SELECT * FROM users WHERE email = ?`).get(emailNorm);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: "Identifiants incorrects" });
  }
  const user = {
    id: row.id,
    email: row.email,
    username: row.username,
    display_name: row.display_name,
    avatar_url: uploadPublicUrl(row.avatar_url),
    bio: row.bio ?? null,
  };
  const token = signToken(user.id);
  res.json({ user, token });
});

export default router;
