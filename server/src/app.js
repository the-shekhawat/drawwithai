import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import roomRoutes from './routes/rooms.js';
import realtimeRoutes from './routes/realtime.js';
import aiRoutes from './routes/ai.js';
import gifRoutes from './routes/gifs.js';
import { connectDb } from './db.js';

// The Express app without anything that listens on a port, so it can run
// as a long-lived server (index.js) or as a Vercel serverless function (api/index.js).
export const app = express();
const { CLIENT_ORIGIN } = process.env;

app.use(cors({ origin: CLIENT_ORIGIN ? CLIENT_ORIGIN.split(',') : true }));
// Images travel as base64, so the AI routes get a bigger body limit than the rest of the API.
app.use('/api/ai', express.json({ limit: '4mb' }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.use('/api', async (_req, res, next) => {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET)
    return res.status(500).json({ message: 'Server is not configured: set MONGODB_URI and JWT_SECRET.' });
  try {
    await connectDb();
    next();
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    res.status(503).json({ message: 'Database unavailable. Try again shortly.' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/rt', realtimeRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/gifs', gifRoutes);
app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found' }));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ message: 'Server error' });
});

export default app;
