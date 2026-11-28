import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

// AI helper for boards:
//   POST /api/ai/chat   chat with Claude, optionally about an image (board snapshot, upload, generated picture)
//   POST /api/ai/image  generate a picture from a text prompt
// API keys stay on the server. The browser never sees them.
// Providers: Gemini (one key does both chat/vision and image generation), Anthropic (chat/vision), OpenAI (images).
const router = Router();
router.use(requireAuth);

const {
  GEMINI_API_KEY,
  GEMINI_MODEL = 'gemini-3.5-flash', // chat + image analysis
  GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-image', // image generation ("Nano Banana 2")
  ANTHROPIC_API_KEY,
  ANTHROPIC_MODEL = 'claude-sonnet-5-5',
  OPENAI_API_KEY,
  IMAGE_MODEL = 'gpt-image-1',
} = process.env;

// Which provider handles each feature. Gemini wins when its key is set; override with CHAT_PROVIDER / IMAGE_PROVIDER.
const CHAT_PROVIDER = process.env.CHAT_PROVIDER || (GEMINI_API_KEY ? 'gemini' : 'anthropic');
const IMAGE_PROVIDER = process.env.IMAGE_PROVIDER || (GEMINI_API_KEY ? 'gemini' : 'openai');

const GEMINI_URL = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const geminiHeaders = () => ({ 'x-goog-api-key': GEMINI_API_KEY, 'content-type': 'application/json' });

const MAX_IMAGE_CHARS = 3_000_000; // ~2.2 MB of image data. Vercel rejects request bodies over 4.5 MB.
const MAX_TURNS = 20;
const MAX_TEXT = 4000;
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;

// Small per-user limiter so one account can't run up your bill. Per server instance only;
// use a shared store (Redis or Mongo) if you need a hard limit across serverless instances.
const hits = new Map();
function limited(userId, max = 10, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return true;
  recent.push(now);
  hits.set(userId, recent);
  return false;
}

const SYSTEM = `You are the AI assistant inside Sketchboard, a collaborative whiteboard.
When an image is attached it is either a snapshot of the board or a picture the user supplied or generated.
Describe and analyse what you actually see: sketches, diagrams, handwriting, layout, colours, mistakes, and ideas for improving it.
Be concrete and concise. If you are unsure what something is, say so instead of guessing.
If the user asks you to create or draw a picture, tell them to switch to Generate mode and give a good prompt they can use.`;


// Turn a failed Gemini call into something you can act on (the raw detail is also logged on the server).
function geminiProblem(status, detail = '') {
  const d = String(detail).toLowerCase();
  if (status === 429 || d.includes('quota') || d.includes('resource_exhausted'))
    return 'Gemini quota exceeded. Image generation usually needs billing enabled on the Google project (the free tier often has no image quota). Check usage at aistudio.google.com.';
  if (status === 404 || d.includes('not found') || d.includes('not supported for generatecontent'))
    return 'Gemini does not know that model name. Set GEMINI_IMAGE_MODEL (or GEMINI_MODEL) to a current one from ai.google.dev/models.';
  if (status === 401 || status === 403 || d.includes('api key') || d.includes('permission'))
    return 'Gemini rejected the API key or its permissions. Check GEMINI_API_KEY, and that the Generative Language API is allowed for it.';
  if (d.includes('location') || d.includes('not available in your country'))
    return 'Gemini is not available for this key\'s region or account.';
  if (status === 400) return 'Gemini rejected the request: ' + String(detail).slice(0, 160);
  return null;
}

async function askClaude(turns, match) {
  const messages = turns.map((m) => ({ role: m.role, content: m.text }));
  if (match) {
    const last = messages[messages.length - 1];
    last.content = [
      { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } },
      { type: 'text', text: last.content },
    ];
  }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 1000, system: SYSTEM, messages }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Anthropic error', r.status, data?.error?.message);
    return { error: 'The AI service could not answer right now. Try again.' };
  }
  return { text: (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim() };
}

async function askGemini(turns, match) {
  const contents = turns.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
  if (match) contents[contents.length - 1].parts.unshift({ inlineData: { mimeType: match[1], data: match[2] } });
  const r = await fetch(GEMINI_URL(GEMINI_MODEL), {
    method: 'POST',
    headers: geminiHeaders(),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents,
      generationConfig: { maxOutputTokens: 2048 }, // headroom: newer Gemini models spend some tokens thinking
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Gemini error', r.status, data?.error?.message);
    return { error: geminiProblem(r.status, data?.error?.message) || 'The AI service could not answer right now. Try again.' };
  }
  if (data.promptFeedback?.blockReason) return { error: 'Gemini declined to look at that. Try a different image or question.' };
  const parts = data.candidates?.[0]?.content?.parts || [];
  return { text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim() };
}

async function imageFromGemini(prompt) {
  const r = await fetch(GEMINI_URL(GEMINI_IMAGE_MODEL), {
    method: 'POST',
    headers: geminiHeaders(),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Gemini image error', r.status, data?.error?.message);
    return { error: geminiProblem(r.status, data?.error?.message) || 'The image service could not make that picture. Try again.' };
  }
  const parts = data.candidates?.[0]?.content?.parts || [];
  const part = parts.find((p) => (p.inlineData || p.inline_data)?.data);
  const blob = part && (part.inlineData || part.inline_data);
  if (!blob) {
    const blocked = data.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCK/.test(data.candidates?.[0]?.finishReason || '');
    return { status: blocked ? 400 : 502, error: blocked ? 'That prompt was declined by the image service. Try describing something different.' : 'The image service returned nothing. Try again.' };
  }
  const mime = blob.mimeType || blob.mime_type || 'image/png';
  return { image: `data:${mime};base64,${blob.data}` };
}

async function imageFromOpenAI(prompt) {
  const r = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      prompt,
      size: '1024x1024',
      quality: 'medium',
      output_format: 'jpeg', // small enough to stay under Vercel's 4.5 MB response limit
      output_compression: 80,
      n: 1,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Image API error', r.status, data?.error?.message);
    const blocked = data?.error?.code === 'content_policy_violation' || data?.error?.type === 'image_generation_user_error';
    return {
      status: blocked ? 400 : 502,
      error: blocked ? 'That prompt was declined by the image service. Try describing something different.' : 'The image service could not make that picture. Try again.',
    };
  }
  const b64 = data?.data?.[0]?.b64_json;
  return b64 ? { image: `data:image/jpeg;base64,${b64}` } : { error: 'The image service returned nothing. Try again.' };
}

router.post('/chat', async (req, res, next) => {
  try {
    const chatReady = CHAT_PROVIDER === 'gemini' ? GEMINI_API_KEY : ANTHROPIC_API_KEY;
    if (!chatReady) return res.status(503).json({ message: 'AI chat is not set up. Add GEMINI_API_KEY (or ANTHROPIC_API_KEY) on the server.' });
    if (limited(req.userId)) return res.status(429).json({ message: 'Slow down a little and try again in a minute.' });

    const { messages, image } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) return res.status(400).json({ message: 'Send at least one message.' });

    const turns = messages.slice(-MAX_TURNS).map((m) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      text: typeof m?.content === 'string' ? m.content.slice(0, MAX_TEXT) : '',
    })).filter((m) => m.text.trim());
    if (!turns.length || turns[turns.length - 1].role !== 'user') return res.status(400).json({ message: 'The last message must be from you.' });
    while (turns[0].role !== 'user') turns.shift(); // the API wants the conversation to start with a user turn

    // The image is attached to the latest user message only.
    let match = null;
    if (image != null) {
      match = typeof image === 'string' && image.length <= MAX_IMAGE_CHARS ? DATA_URL.exec(image) : null;
      if (!match) return res.status(400).json({ message: 'That image is not supported or is too large.' });
    }

    const reply = CHAT_PROVIDER === 'gemini' ? await askGemini(turns, match) : await askClaude(turns, match);
    if (reply.error) return res.status(502).json({ message: reply.error });
    res.json({ reply: reply.text || 'I could not come up with an answer. Try rephrasing.' });
  } catch (err) {
    next(err);
  }
});

router.post('/image', async (req, res, next) => {
  try {
    const ready = IMAGE_PROVIDER === 'gemini' ? GEMINI_API_KEY : OPENAI_API_KEY;
    if (!ready) return res.status(503).json({ message: 'Image generation is not set up. Add GEMINI_API_KEY (or OPENAI_API_KEY) on the server.' });
    if (limited(req.userId, 5)) return res.status(429).json({ message: 'Slow down a little and try again in a minute.' });

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 1000) : '';
    if (prompt.length < 3) return res.status(400).json({ message: 'Describe the picture you want (at least a few words).' });

    const out = IMAGE_PROVIDER === 'gemini' ? await imageFromGemini(prompt) : await imageFromOpenAI(prompt);
    if (out.error) return res.status(out.status || 502).json({ message: out.error });
    res.json({ image: out.image });
  } catch (err) {
    next(err);
  }
});

export default router;
