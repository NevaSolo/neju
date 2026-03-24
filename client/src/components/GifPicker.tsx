/** GIFs publics (aperçu + envoi via fetch → fichier). */
const SAMPLE_GIFS: { label: string; url: string }[] = [
  { label: "OK", url: "https://media.giphy.com/media/111ebonMs90YLu/giphy.gif" },
  { label: "Applause", url: "https://media.giphy.com/media/26ufdipCqDUPUUzjg/giphy.gif" },
  { label: "Nice", url: "https://media.giphy.com/media/l3q2K5jinAlChoCLS/giphy.gif" },
  { label: "Wow", url: "https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif" },
  { label: "Cat", url: "https://media.giphy.com/media/ICOgUNjpvO0PC/giphy.gif" },
  { label: "Dance", url: "https://media.giphy.com/media/13CoXDiaCcCoyk/giphy.gif" },
];

type Props = {
  onClose: () => void;
  onPickFile: (file: File) => void;
  onError?: (message: string) => void;
};

export default function GifPicker({ onClose, onPickFile, onError }: Props) {
  async function loadUrl(url: string) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error("fetch");
      const blob = await r.blob();
      const file = new File([blob], "gif.gif", {
        type: blob.type.startsWith("image/") ? blob.type : "image/gif",
      });
      onPickFile(file);
      onClose();
    } catch {
      onError?.("Impossible de charger ce GIF (réseau). Utilisez \"Fichier GIF\".");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card gif-modal"
        role="dialog"
        aria-label="Choisir un GIF"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>GIF</h2>
        <p className="modal-hint">
          Choisissez un extrait ou importez un fichier <code>.gif</code> depuis votre
          appareil.
        </p>
        <div className="gif-grid">
          {SAMPLE_GIFS.map((g) => (
            <button
              key={g.url + g.label}
              type="button"
              className="gif-tile"
              onClick={() => void loadUrl(g.url)}
            >
              <img src={g.url} alt={g.label} loading="lazy" />
              <span>{g.label}</span>
            </button>
          ))}
        </div>
        <label className="btn btn-primary" style={{ display: "inline-block", marginTop: "0.75rem" }}>
          Fichier GIF
          <input
            type="file"
            accept="image/gif,.gif"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                onPickFile(f);
                onClose();
              }
            }}
          />
        </label>
        <div className="modal-actions" style={{ marginTop: "1rem" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
