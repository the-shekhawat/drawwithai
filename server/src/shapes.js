export const MAX_SHAPES_PER_ROOM = 5000;
export const DEFAULT_PAGE = 'p1'; // shapes saved before pages existed belong here
export const PAGE_ID = /^[a-z0-9_-]{1,24}$/i;
export const MAX_CALL_PEOPLE = 6; // video is peer-to-peer (mesh), which stays smooth up to about 6 people
export const CHAT_HISTORY = 200;
export const MAX_CHAT_LENGTH = 1000;
export const CHAT_BURST = 5; // at most 5 messages...
export const CHAT_WINDOW_MS = 5000; // ...per 5 seconds

const SHAPE_TYPES = new Set(['pen', 'highlighter', 'rect', 'ellipse', 'diamond', 'triangle', 'line', 'arrow', 'text', 'image']);
const BOXED = new Set(['rect', 'ellipse', 'diamond', 'triangle']); // two-corner shapes that can be filled
const MAX_TEXT_LENGTH = 500;
const MAX_PEN_POINTS = 4000;
const MAX_IMAGE_CHARS = 90_000; // a downscaled still; WebSocket frames max 256 KB and the HTTP transport 100 KB
const IMAGE_SRC = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

// Never trust the client: rebuild the shape from known, validated fields only.
export function cleanShape(s) {
  if (!s || typeof s !== 'object') return null;
  if (typeof s.id !== 'string' || !s.id || s.id.length > 64) return null;
  if (!SHAPE_TYPES.has(s.type)) return null;
  if (typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color)) return null;
  if (!Number.isFinite(s.width) || s.width < 1 || s.width > 40) return null;
  const page = typeof s.page === 'string' && PAGE_ID.test(s.page) ? s.page : DEFAULT_PAGE;
  const base = { id: s.id, type: s.type, color: s.color, width: s.width, page };

  if (s.type === 'text') {
    const text = typeof s.text === 'string' ? s.text.slice(0, MAX_TEXT_LENGTH) : '';
    if (!text.trim()) return null;
    if (!Number.isFinite(s.size) || s.size < 8 || s.size > 200) return null;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) return null;
    return { ...base, text, size: s.size, x: s.x, y: s.y };
  }

  if (s.type === 'pen' || s.type === 'highlighter') {
    const p = s.points;
    if (!Array.isArray(p) || p.length === 0 || p.length > MAX_PEN_POINTS) return null;
    const ok = p.every((pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
    return ok ? { ...base, points: p.map(([x, y]) => [x, y]) } : null;
  }
  const { x1, y1, x2, y2 } = s;
  if (s.type === 'image') {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (typeof s.src !== 'string' || s.src.length > MAX_IMAGE_CHARS || !IMAGE_SRC.test(s.src)) return null;
    return { ...base, x1, y1, x2, y2, src: s.src };
  }
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const dash = s.dash === true ? { dash: true } : {};
  return BOXED.has(s.type) ? { ...base, x1, y1, x2, y2, fill: s.fill === true, ...dash } : { ...base, x1, y1, x2, y2, ...dash };
}

