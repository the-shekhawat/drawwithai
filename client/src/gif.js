import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { H, W, drawShape } from './draw.js';

const GIF_SCALE = 0.5;      // 800x450: keeps the file small and encoding quick
const MAX_FRAMES = 80;      // long boards are sampled down to this many frames
const TARGET_MS = 6000;     // the drawing itself plays for about this long
const HOLD_MS = 2000;       // the finished board stays on screen this long before looping
const PEN_PARTS = 3;        // freehand strokes are drawn in this many steps

const tick = () => new Promise((r) => setTimeout(r, 0));

// Steps of the replay: each is [shapeIndex, fraction drawn]. Freehand strokes
// grow in a few steps; everything else appears whole.
function buildSteps(shapes) {
  const steps = [];
  shapes.forEach((s, i) => {
    const freehand = (s.type === 'pen' || s.type === 'highlighter') && s.points?.length >= 8;
    if (freehand) for (let p = 1; p < PEN_PARTS; p++) steps.push([i, p / PEN_PARTS]);
    steps.push([i, 1]);
  });
  if (steps.length <= MAX_FRAMES) return steps;
  // Too many: keep evenly spaced steps, always ending on the finished board.
  const out = [];
  for (let k = 0; k < MAX_FRAMES; k++) out.push(steps[Math.round(((k + 1) * steps.length) / MAX_FRAMES) - 1]);
  return out;
}

function partial(s, f) {
  return f >= 1 ? s : { ...s, points: s.points.slice(0, Math.max(2, Math.ceil(s.points.length * f))) };
}

/**
 * Encode an animation of the board being drawn, shape by shape, as a GIF.
 * Resolves to a Blob. `onProgress` gets a number from 0 to 1.
 */
export async function boardToGif(shapes, onProgress = () => {}) {
  const w = Math.round(W * GIF_SCALE);
  const h = Math.round(H * GIF_SCALE);
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(GIF_SCALE, 0, 0, GIF_SCALE, 0, 0);
    return [c, ctx];
  };
  const [base, bctx] = mk();   // everything finished so far
  const [frame, fctx] = mk();  // base + the stroke in progress
  const white = (ctx) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };
  white(bctx);

  const steps = buildSteps(shapes);
  const delay = Math.round(Math.min(250, Math.max(40, TARGET_MS / steps.length)));
  const gif = GIFEncoder();
  let drawn = 0; // shapes already merged into `base`

  for (let k = 0; k < steps.length; k++) {
    const [i, f] = steps[k];
    while (drawn < i) drawShape(bctx, shapes[drawn++]); // sampled-over shapes still get drawn
    white(fctx);
    fctx.save();
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.drawImage(base, 0, 0);
    fctx.restore();
    drawShape(fctx, partial(shapes[i], f));
    if (f >= 1) { drawShape(bctx, shapes[i]); drawn = i + 1; }

    const { data } = fctx.getImageData(0, 0, w, h);
    const palette = quantize(data, 256);
    const last = k === steps.length - 1;
    gif.writeFrame(applyPalette(data, palette), w, h, { palette, delay: last ? HOLD_MS : delay });
    onProgress((k + 1) / steps.length);
    await tick();
  }
  gif.finish();
  return new Blob([gif.bytesView()], { type: 'image/gif' });
}
