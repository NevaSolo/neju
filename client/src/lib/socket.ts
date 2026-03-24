import { io, type Socket } from "socket.io-client";
import { getToken } from "./api";

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV ? "http://localhost:4000" : window.location.origin);

let socket: Socket | null = null;

export function getSocket(): Socket {
  const token = getToken();
  if (!token) throw new Error("Pas de token");
  if (!socket) {
    socket = io(SOCKET_URL, {
      auth: { token },
      transports: ["websocket", "polling"],
    });
    socket.on("connect_error", (err) => {
      console.error("[Socket] Connexion impossible", {
        url: SOCKET_URL,
        message: err.message,
      });
    });
    socket.on("disconnect", (reason) => {
      if (reason === "io server disconnect") return;
      console.warn("[Socket] Déconnecté", { reason });
    });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
