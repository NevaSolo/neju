import type { CSSProperties } from "react";

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function Avatar({
  name,
  url,
  size = 40,
  style,
}: {
  name: string;
  url: string | null | undefined;
  size?: number;
  style?: CSSProperties;
}) {
  if (url) {
    return (
      <img
        src={url}
        alt=""
        className="avatar-img"
        width={size}
        height={size}
        style={{ ...style, width: size, height: size }}
      />
    );
  }
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, ...style }}>
      {initials(name)}
    </div>
  );
}
