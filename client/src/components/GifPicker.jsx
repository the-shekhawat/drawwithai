import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Search } from 'lucide-react';
import { api } from '../api.js';

const MAX_SIDE = 280;       // stills are stored small: they're synced to everyone and saved with the board
const MAX_CHARS = 45_000;   // target size of the JPEG data URL

// Turn a loaded <img> (first frame of a GIF) into a small JPEG data URL plus its pixel size.
export function stillFromImage(img) {
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  for (let q = 0.85; q >= 0.4; q -= 0.15) {
    const src = c.toDataURL('image/jpeg', q);
    if (src.length <= MAX_CHARS) return { src, w: c.width, h: c.height };
  }
  throw new Error('That GIF is too detailed to place on the board.');
}

function loadImage(url, cors) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that GIF.'));
    img.src = url;
  });
}

// Pops open next to the toolbar. Upload a .gif or search GIPHY; either way the first frame goes on the board.
export default function GifPicker({ token, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [gifs, setGifs] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const fileRef = useRef(null);
  const reqId = useRef(0);

  useEffect(() => {
    const away = (e) => {
      if (ref.current?.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[data-gif-toggle]')) return;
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

  // Trending on open, then search as you type (debounced).
  useEffect(() => {
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      setBusy(true);
      setMsg('');
      try {
        const { gifs } = await api(`/gifs?q=${encodeURIComponent(q.trim())}`, { token });
        if (id !== reqId.current) return;
        setGifs(gifs);
        if (!gifs.length) setMsg('No GIFs found.');
      } catch (e) {
        if (id !== reqId.current) return;
        setGifs([]);
        setMsg(e.message);
      } finally {
        if (id === reqId.current) setBusy(false);
      }
    }, q ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, token]);

  async function pickRemote(g) {
    try {
      setMsg('');
      onPick(stillFromImage(await loadImage(g.still, true)));
    } catch (e) {
      setMsg(e.message);
    }
  }

  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'image/gif') return setMsg('Choose a .gif file.');
    if (file.size > 15 * 1024 * 1024) return setMsg('That file is over 15 MB.');
    const url = URL.createObjectURL(file);
    try {
      setMsg('');
      onPick(stillFromImage(await loadImage(url)));
    } catch (err) {
      setMsg(err.message);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div className="emoji-pop gif-pop" ref={ref} role="dialog" aria-label="Add a GIF to the board">
      <div className="gif-search">
        <Search size={15} aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIPHY" aria-label="Search GIFs" autoFocus />
      </div>
      <div className="gif-grid" aria-busy={busy}>
        {gifs.map((g) => (
          <button key={g.id} type="button" title={g.title} aria-label={`Add GIF: ${g.title || g.id}`} onClick={() => pickRemote(g)}>
            <img src={g.still} alt="" loading="lazy" />
          </button>
        ))}
        {msg && <p className="gif-msg">{msg}</p>}
        {busy && !gifs.length && !msg && <p className="gif-msg">Loading…</p>}
      </div>
      <div className="gif-foot">
        <button type="button" onClick={() => fileRef.current?.click()}><ImagePlus size={14} /> Upload a GIF</button>
        <span>Shown as a still frame</span>
        <input ref={fileRef} type="file" accept="image/gif" hidden onChange={pickFile} />
      </div>
    </div>
  );
}
