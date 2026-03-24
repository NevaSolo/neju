import http from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import "./db.js";
import { verifyToken, authMiddleware } from "./auth.js";
import { setIo, emitToConversation } from "./realtime.js";
import authRoutes from "./routes/auth.js";
import userRoutes, {
  avatarMulterStep,
  handleAvatarPost,
} from "./routes/users.js";
import friendsRoutes from "./routes/friends.js";
import notificationsRoutes, {
  listNotifications,
} from "./routes/notifications.js";
import messagesRoutes, {
  appendMessage,
  getOrCreateConversation,
  areFriends,
  formatMessage,
} from "./routes/messages.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;

const app = express();
app.use(
  cors({
    /** Reflète l’origine du client (dev : localhost, 127.0.0.1, réseau local). */
    origin: true,
    credentials: true,
    allowedHeaders: ["Authorization", "Content-Type"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })
);
app.use(express.json({ limit: "2mb" }));

const uploadsDir = path.join(__dirname, "..", "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });
app.use("/uploads", express.static(uploadsDir));

app.use("/api/auth", authRoutes);
app.get("/api/notifications", authMiddleware, listNotifications);
app.use("/api/notifications", notificationsRoutes);
app.post(
  "/api/users/me/avatar",
  authMiddleware,
  avatarMulterStep,
  handleAvatarPost
);
app.use("/api/users", userRoutes);
app.use("/api/friends", friendsRoutes);
app.use("/api/messages", messagesRoutes);

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.use((req, res) => {
  console.warn("[serveur] Route introuvable", req.method, req.originalUrl);
  res.status(404).json({
    error: `Route introuvable : ${req.method} ${req.originalUrl}`,
  });
});

app.use((err, req, res, next) => {
  console.error("[serveur] Erreur non gérée", {
    method: req.method,
    url: req.originalUrl,
    message: err?.message,
    stack: err?.stack,
  });
  if (res.headersSent) return next(err);
  res.status(500).json({ error: err?.message || "Erreur serveur" });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ["GET", "POST", "DELETE", "PATCH", "PUT"] },
});
setIo(io);

const presenceByUser = new Map();

function setPresence(userId, status) {
  const next = status === "away" ? "away" : "online";
  presenceByUser.set(userId, next);
  io.emit("presence:update", { userId, status: next });
}

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) {
    return next(new Error("auth"));
  }
  try {
    const payload = verifyToken(token);
    socket.userId = Number(payload.sub);
    next();
  } catch {
    next(new Error("auth"));
  }
});

io.on("connection", (socket) => {
  socket.join(`user:${socket.userId}`);
  setPresence(socket.userId, "online");
  socket.emit(
    "presence:snapshot",
    Array.from(presenceByUser.entries()).map(([userId, status]) => ({ userId, status }))
  );

  socket.on("join", ({ otherUserId }) => {
    const oid = Number(otherUserId);
    const uid = socket.userId;
    if (!oid || !uid || oid === uid) return;
    if (!areFriends(uid, oid)) return;
    const convId = getOrCreateConversation(uid, oid);
    socket.join(`conv:${convId}`);
  });

  socket.on("presence:away", () => {
    setPresence(socket.userId, "away");
  });

  socket.on("presence:active", () => {
    setPresence(socket.userId, "online");
  });

  socket.on("typing:start", ({ otherUserId }) => {
    const oid = Number(otherUserId);
    const uid = socket.userId;
    if (!oid || !uid || oid === uid) return;
    if (!areFriends(uid, oid)) return;
    const convId = getOrCreateConversation(uid, oid);
    socket.to(`conv:${convId}`).emit("typing:update", { conversation_id: convId, user_id: uid, typing: true });
  });

  socket.on("typing:stop", ({ otherUserId }) => {
    const oid = Number(otherUserId);
    const uid = socket.userId;
    if (!oid || !uid || oid === uid) return;
    if (!areFriends(uid, oid)) return;
    const convId = getOrCreateConversation(uid, oid);
    socket.to(`conv:${convId}`).emit("typing:update", { conversation_id: convId, user_id: uid, typing: false });
  });

  socket.on("message:text", ({ otherUserId, text }) => {
    const oid = Number(otherUserId);
    const uid = socket.userId;
    const t = String(text ?? "").trim();
    if (!oid || !uid || oid === uid || !t) return;
    if (!areFriends(uid, oid)) return;
    const convId = getOrCreateConversation(uid, oid);
    const row = appendMessage(convId, uid, "text", t, null);
    const payload = formatMessage(row);
    emitToConversation(convId, "message:new", payload);
  });

  socket.on("disconnect", () => {
    const room = io.sockets.adapter.rooms.get(`user:${socket.userId}`);
    if (!room || room.size === 0) {
      presenceByUser.delete(socket.userId);
      io.emit("presence:update", { userId: socket.userId, status: "offline" });
    }
  });

  socket.on("error", (err) => {
    console.error("[serveur] Socket erreur", err?.message || err);
  });
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[serveur] Promesse non gérée", { reason, promise });
});

process.on("uncaughtException", (err) => {
  console.error("[serveur] Exception non capturée", err);
});

server.listen(PORT, () => {
  console.log(`API + WebSocket: http://localhost:${PORT}`);
});
