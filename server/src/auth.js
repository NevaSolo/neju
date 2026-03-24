import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-in-production";

export function signToken(userId) {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function authMiddleware(req, res, next) {
  const h =
    req.headers.authorization ??
    req.headers.Authorization ??
    (typeof req.get === "function" ? req.get("authorization") : null);
  const token = h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: "Non authentifié" });
  }
  try {
    const payload = verifyToken(token);
    req.userId = Number(payload.sub);
    next();
  } catch {
    return res.status(401).json({ error: "Session invalide" });
  }
}
