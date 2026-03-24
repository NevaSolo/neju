import { useEffect, useRef } from "react";

const EMOJI_GROUPS = [
  "😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗",
  "😚😙😋😛😜🤪😝🤑🤗🤭🤫🤔🤐🤨😐😑😶😏",
  "😒🙄😬😮‍💨🤥😌😔😪🤤😴😷🤒🤕🤢🤮🤧🥵🥶",
  "😵‍💫😵🤯🤠🥳🥸😎🤓🧐😕😟🙁☹️😮😯😲😳",
  "🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡",
  "👍👎👌✌️🤞🤟🤘🤙👈👉👆👇☝️✋🤚🖐️🖖👋🤝",
  "❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝",
  "🔥✨⭐🌟💫⚡💥🎉🎊🎁🏆🥇✅❌❓❗💬🗯️",
  "🐱🐶🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🙈🙉🙊",
  "🍕🍔🍟🌭🍿🧂🥐🍞🥖🥨🧀🍳🥞🧇🥓🍔🍣🍰",
];

type Props = {
  onPick: (emoji: string) => void;
  onClose: () => void;
};

export default function EmojiPicker({ onPick, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);

  return (
    <div className="emoji-popover" ref={ref} role="listbox">
      {EMOJI_GROUPS.map((row, i) => (
        <div key={i} className="emoji-row">
          {Array.from(row).map((ch, j) => (
            <button
              key={`${i}-${j}`}
              type="button"
              className="emoji-cell"
              onClick={() => {
                onPick(ch);
                onClose();
              }}
            >
              {ch}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
