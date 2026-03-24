import path from "path";

export function publicBase() {
  return process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`;
}

/** stored path relative to uploads/, e.g. avatars/abc.jpg */
export function uploadPublicUrl(stored) {
  if (!stored) return null;
  const rel = String(stored).replace(/\\/g, "/");
  return `${publicBase()}/uploads/${rel}`;
}

export function basenameSafe(p) {
  return path.basename(String(p));
}
