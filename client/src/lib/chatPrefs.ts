export type AppTheme = "light" | "dark" | "ocean";

/** Contraste des bulles / dégradé sur le fond d’écran : auto = selon la luminosité de l’image */
export type ChatSurfaceMode = "auto" | "light" | "dark";
export type ChatTextSize = "small" | "normal" | "large";
export type ChatBubbleStyle = "soft" | "round" | "square";
export type ChatAccent = "mint" | "ocean" | "sunset";

const KEY_THEME = "appTheme";
/** @deprecated Préférer le stockage par conversation (pair d’utilisateurs). */
const KEY_CHAT_BG = "chatWallpaper";
/** @deprecated Préférer le stockage par conversation. */
const KEY_CHAT_SURFACE = "chatSurfaceMode";

const peerWallKey = (peerId: number) => `chatWallpaper:peer:${peerId}`;
const peerSurfaceKey = (peerId: number) => `chatSurfaceMode:peer:${peerId}`;
const peerTextSizeKey = (peerId: number) => `chatTextSize:peer:${peerId}`;
const peerBubbleStyleKey = (peerId: number) => `chatBubbleStyle:peer:${peerId}`;
const peerAccentKey = (peerId: number) => `chatAccent:peer:${peerId}`;

export function getAppTheme(): AppTheme {
  const v = localStorage.getItem(KEY_THEME);
  if (v === "dark" || v === "ocean" || v === "light") return v;
  return "light";
}

export function setAppTheme(t: AppTheme) {
  localStorage.setItem(KEY_THEME, t);
  applyThemeToDocument(t);
}

export function applyThemeToDocument(t: AppTheme) {
  document.documentElement.setAttribute("data-theme", t);
}

export function getChatWallpaper(): string | null {
  const v = localStorage.getItem(KEY_CHAT_BG);
  return v && v.length > 10 ? v : null;
}

export function setChatWallpaper(dataUrl: string | null) {
  if (!dataUrl) localStorage.removeItem(KEY_CHAT_BG);
  else localStorage.setItem(KEY_CHAT_BG, dataUrl);
}

/** Fond d’écran du chat pour une conversation donnée (identifiant de l’interlocuteur). */
export function getChatWallpaperForPeer(peerId: number): string | null {
  const v = localStorage.getItem(peerWallKey(peerId));
  if (v && v.length > 10) return v;
  return null;
}

export function setChatWallpaperForPeer(peerId: number, dataUrl: string | null) {
  if (!dataUrl) localStorage.removeItem(peerWallKey(peerId));
  else localStorage.setItem(peerWallKey(peerId), dataUrl);
}

/** Si un fond global (ancienne version) existe encore, l’associe à ce contact puis le retire du stockage global. */
export function migrateLegacyWallpaperToPeerOnce(peerId: number): void {
  if (getChatWallpaperForPeer(peerId)) return;
  const legacy = getChatWallpaper();
  if (!legacy) return;
  setChatWallpaperForPeer(peerId, legacy);
  localStorage.removeItem(KEY_CHAT_BG);
}

export function getChatSurfaceMode(): ChatSurfaceMode {
  const v = localStorage.getItem(KEY_CHAT_SURFACE);
  if (v === "light" || v === "dark" || v === "auto") return v;
  return "auto";
}

export function setChatSurfaceMode(m: ChatSurfaceMode) {
  localStorage.setItem(KEY_CHAT_SURFACE, m);
}

export function getChatSurfaceModeForPeer(peerId: number): ChatSurfaceMode {
  const v = localStorage.getItem(peerSurfaceKey(peerId));
  if (v === "light" || v === "dark" || v === "auto") return v;
  return "auto";
}

export function setChatSurfaceModeForPeer(peerId: number, m: ChatSurfaceMode) {
  localStorage.setItem(peerSurfaceKey(peerId), m);
}

export function getChatTextSizeForPeer(peerId: number): ChatTextSize {
  const v = localStorage.getItem(peerTextSizeKey(peerId));
  if (v === "small" || v === "normal" || v === "large") return v;
  return "normal";
}

export function setChatTextSizeForPeer(peerId: number, size: ChatTextSize) {
  localStorage.setItem(peerTextSizeKey(peerId), size);
}

export function getChatBubbleStyleForPeer(peerId: number): ChatBubbleStyle {
  const v = localStorage.getItem(peerBubbleStyleKey(peerId));
  if (v === "soft" || v === "round" || v === "square") return v;
  return "soft";
}

export function setChatBubbleStyleForPeer(peerId: number, style: ChatBubbleStyle) {
  localStorage.setItem(peerBubbleStyleKey(peerId), style);
}

export function getChatAccentForPeer(peerId: number): ChatAccent {
  const v = localStorage.getItem(peerAccentKey(peerId));
  if (v === "mint" || v === "ocean" || v === "sunset") return v;
  return "mint";
}

export function setChatAccentForPeer(peerId: number, accent: ChatAccent) {
  localStorage.setItem(peerAccentKey(peerId), accent);
}

/** Luminosité moyenne 0 (noir) → 1 (blanc) */
export function analyzeImageBrightness(dataUrl: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = 48;
        const h = 48;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas"));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        let sum = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i] / 255;
          const g = d[i + 1] / 255;
          const b = d[i + 2] / 255;
          sum += 0.299 * r + 0.587 * g + 0.114 * b;
        }
        resolve(sum / n);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error("image"));
    img.src = dataUrl;
  });
}

/** Bulles / lisibilité : "dark" = image claire (dégradé sombre), "light" = image sombre (dégradé clair). */
export function computeChatSurface(
  mode: ChatSurfaceMode,
  brightness: number | null
): "light" | "dark" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (brightness == null) return "dark";
  return brightness > 0.52 ? "dark" : "light";
}

export function chatWallpaperOverlay(
  surface: "light" | "dark",
  theme: AppTheme
): string {
  if (surface === "dark") {
    if (theme === "ocean") return "rgba(12, 74, 110, 0.84)";
    if (theme === "dark") return "rgba(15, 23, 42, 0.9)";
    return "rgba(15, 23, 42, 0.82)";
  }
  if (theme === "ocean") return "rgba(224, 242, 254, 0.88)";
  if (theme === "dark") return "rgba(51, 65, 85, 0.78)";
  return "rgba(255, 255, 255, 0.9)";
}

/** Redimensionne une image pour limiter la taille du localStorage (~2 Mo max côté navigateur). */
export function resizeImageFile(file: File, maxW = 1600, maxH = 1200, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const u = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(u);
      let { width, height } = img;
      if (width > maxW) {
        height = (height * maxW) / width;
        width = maxW;
      }
      if (height > maxH) {
        width = (width * maxH) / height;
        height = maxH;
      }
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(u);
      reject(new Error("Image"));
    };
    img.src = u;
  });
}
