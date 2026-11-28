import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

// GET /api/gifs?q=cats   search GIPHY (no q = trending). The key stays on the server.
// Returns still frames only, because the board shows GIFs as static pictures.
const router = Router();
router.use(requireAuth);

const { GIPHY_API_KEY } = process.env;

router.get('/', async (req, res) => {
  if (!GIPHY_API_KEY) return res.status(501).json({ message: 'GIF search is not set up. Add GIPHY_API_KEY to the server .env, or upload a .gif instead.' });
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  const url = new URL(`https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}`);
  url.searchParams.set('api_key', GIPHY_API_KEY);
  url.searchParams.set('limit', '24');
  url.searchParams.set('rating', 'g');
  if (q) url.searchParams.set('q', q);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      console.error('GIPHY error', r.status);
      return res.status(502).json({ message: r.status === 429 ? 'GIPHY rate limit reached. Try again in a bit.' : 'GIF search failed. Try again.' });
    }
    const body = await r.json();
    const gifs = (body.data || [])
      .map((g) => ({ id: g.id, title: g.title || '', still: g.images?.fixed_height_still?.url, w: +g.images?.fixed_height_still?.width, h: +g.images?.fixed_height_still?.height }))
      .filter((g) => typeof g.still === 'string' && g.still.startsWith('https://'));
    res.json({ gifs });
  } catch (e) {
    console.error('GIPHY request failed:', e.message);
    res.status(502).json({ message: 'Could not reach GIPHY.' });
  }
});

export default router;
