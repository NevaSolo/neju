import { useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import Avatar from "./Avatar";

type Props = { onClose: () => void };

export default function ProfileModal({ onClose }: Props) {
  const { user, refreshUser, setUser } = useAuth();
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const u = await api.updateProfile({
        displayName: displayName.trim(),
        username: username.trim().toLowerCase().replace(/\s+/g, "_"),
        bio: bio.trim(),
      });
      setUser(u);
      await refreshUser();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  async function onAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      const u = await api.uploadAvatar(f);
      setUser(u);
      await refreshUser();
    } catch (err) {
      setErr(err instanceof Error ? err.message : "Envoi impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-labelledby="profile-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="profile-title">Mon profil</h2>
        <p className="modal-hint">Photo, pseudo, nom affiché et bio.</p>
        {err && <div className="error-msg">{err}</div>}
        <div className="profile-avatar-row">
          <Avatar name={user.display_name} url={user.avatar_url} size={88} />
          <label className="btn btn-ghost">
            Changer la photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={onAvatar} />
          </label>
        </div>
        <form onSubmit={save}>
          <div className="field">
            <label htmlFor="p-dn">Nom affiché</label>
            <input
              id="p-dn"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="p-un">Pseudo</label>
            <input
              id="p-un"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
            />
          </div>
          <div className="field">
            <label htmlFor="p-bio">Bio</label>
            <textarea
              id="p-bio"
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Quelques mots sur vous…"
            />
            <span className="char-count">{bio.length}/500</span>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Annuler
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
