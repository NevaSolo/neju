import db from "./db.js";
import { emitToUser } from "./realtime.js";

export function createNotification({ userId, type, title, body, refId = null }) {
  const info = db
    .prepare(
      `INSERT INTO notifications (user_id, type, title, body, ref_id) VALUES (?, ?, ?, ?, ?)`
    )
    .run(userId, type, title, body ?? "", refId);
  const row = db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(info.lastInsertRowid);
  emitToUser(userId, "notification:new", formatNotification(row));
  return row;
}

function formatNotification(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    read: !!row.read,
    ref_id: row.ref_id,
    created_at: row.created_at,
  };
}

export { formatNotification };
