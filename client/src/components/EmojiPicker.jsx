import { useEffect, useRef, useState } from 'react';

const GROUPS = [
  { id: 'faces', icon: '😀', label: 'Faces', list: '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😛 😜 🤪 🤔 🤨 😐 😑 😶 🙄 😏 😴 😮 😲 😳 🥺 😢 😭 😤 😡 🤯 😱 😎 🤓 🥳 🤩 😬 🤗 🫡 🤫 🤭 😈 👻 💀 🤖 💩' },
  { id: 'hands', icon: '👍', label: 'People', list: '👍 👎 👌 ✌️ 🤞 🤟 🤘 👈 👉 👆 👇 ☝️ ✋ 🖐️ 👋 🤝 🙏 👏 🙌 💪 ✍️ 👀 🧠 🫶 🙋 🤷 🤦 💁 🕺 💃 🏃 🚶' },
  { id: 'symbols', icon: '❤️', label: 'Symbols', list: '❤️ 🧡 💛 💚 💙 💜 🖤 💔 ❣️ 💯 ✅ ❌ ⭕ ❗ ❓ ⚠️ ⛔ 🚫 ➕ ➖ ✔️ ➡️ ⬅️ ⬆️ ⬇️ 🔄 🔁 ⭐ 🌟 ✨ 💥 🔥 💡 💬 💭 🔔 🔒 🔓 🏁 🚩 📌 📍' },
  { id: 'objects', icon: '💡', label: 'Objects', list: '💡 📎 📌 📝 📚 📖 📅 📆 📊 📈 📉 💻 🖥️ 📱 ⌨️ 🖱️ 🔧 🔨 ⚙️ 🔬 🔭 🧪 🎯 🎨 🖌️ ✏️ 🖊️ 📷 🎥 🎧 🎤 🎁 💰 💳 📦 ✉️ 🔑 ⏰ ⌛ 🧩' },
  { id: 'nature', icon: '🌱', label: 'Nature', list: '🌱 🌿 🌳 🌴 🌵 🍀 🌸 🌼 🌻 🌹 🍎 🍌 🍕 🍔 🍟 🍩 🍪 🎂 ☕ 🍺 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐯 🦁 🐸 🐵 🐧 🦉 🦄 🐝 🦋 ☀️ 🌙 ⛅ 🌧️ ⚡ ❄️ 🌈 🌍' },
  { id: 'travel', icon: '🚀', label: 'Travel', list: '🚀 ✈️ 🚗 🚕 🚌 🚲 🛵 🚂 🚢 ⛵ 🏠 🏢 🏫 🏥 🏭 🏰 🗽 🗼 ⛰️ 🏖️ 🎡 ⚽ 🏀 🏈 🎾 🏆 🥇 🎮 🎲 🎵 🎉 🎊 🎈' },
].map((g) => ({ ...g, emojis: g.list.split(' ') }));

const SIZES = [
  { label: 'S', size: 40 },
  { label: 'M', size: 72 },
  { label: 'L', size: 120 },
];

// Pops open next to the toolbar. Picking an emoji adds it to the board and keeps the picker open
// so several can be added in a row; click outside or press Esc to close.
export default function EmojiPicker({ onPick, onClose }) {
  const [group, setGroup] = useState(GROUPS[0].id);
  const [size, setSize] = useState(72);
  const ref = useRef(null);

  useEffect(() => {
    const away = (e) => {
      if (ref.current?.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[data-emoji-toggle]')) return; // the toggle button handles itself
      onClose();
    };
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);

  const current = GROUPS.find((g) => g.id === group);

  return (
    <div className="emoji-pop" ref={ref} role="dialog" aria-label="Add an emoji to the board">
      <div className="emoji-tabs" role="tablist">
        {GROUPS.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={g.id === group} aria-label={g.label} title={g.label} onClick={() => setGroup(g.id)}>{g.icon}</button>
        ))}
      </div>
      <div className="emoji-grid">
        {current.emojis.map((e) => (
          <button key={e} type="button" aria-label={`Add ${e}`} onClick={() => onPick(e, size)}>{e}</button>
        ))}
      </div>
      <div className="emoji-size" role="group" aria-label="Emoji size">
        <span>Size</span>
        {SIZES.map((s) => (
          <button key={s.size} type="button" aria-pressed={size === s.size} onClick={() => setSize(s.size)}>{s.label}</button>
        ))}
      </div>
    </div>
  );
}
