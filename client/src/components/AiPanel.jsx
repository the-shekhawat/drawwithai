import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Download, ImagePlus, ScanSearch, Sparkles, X } from 'lucide-react';
import { api } from '../api.js';

const MAX_SIDE = 1280;

// Shrink any picture to a JPEG that fits comfortably in one request.
function toJpeg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = src;
  });
}

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Could not read that file.'));
    r.readAsDataURL(file);
  });

export default function AiPanel({ token, getSnapshot }) {
  const [mode, setMode] = useState('analyse'); // analyse | generate
  const [items, setItems] = useState([]); // {id, role: 'user'|'assistant', text?, image?, error?}
  const [text, setText] = useState('');
  const [attached, setAttached] = useState(null); // {url, label} used by the next analyse request
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const fileRef = useRef(null);
  const nextId = useRef(1);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [items, busy]);

  const push = (item) => setItems((list) => [...list, { id: nextId.current++, ...item }]);

  async function attachBoard() {
    try {
      setAttached({ url: await toJpeg(getSnapshot()), label: 'Current board' });
    } catch (e) {
      push({ role: 'assistant', error: true, text: e.message });
    }
  }

  async function attachFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return push({ role: 'assistant', error: true, text: 'Choose an image file.' });
    try {
      setAttached({ url: await toJpeg(await readFile(file)), label: file.name });
    } catch (err) {
      push({ role: 'assistant', error: true, text: err.message });
    }
  }

  async function submit(e) {
    e.preventDefault();
    const prompt = text.trim();
    if (!prompt || busy) return;
    setText('');
    setBusy(true);
    push({ role: 'user', text: prompt, image: mode === 'analyse' ? attached?.url : undefined });

    try {
      if (mode === 'generate') {
        const { image } = await api('/ai/image', { method: 'POST', token, body: { prompt } });
        push({ role: 'assistant', image, text: prompt, generated: true });
      } else {
        // Text-only history for context; the picture goes with the newest question.
        const history = items
          .filter((m) => m.text && !m.error && !m.generated)
          .map((m) => ({ role: m.role, content: m.text }));
        const { reply } = await api('/ai/chat', {
          method: 'POST',
          token,
          body: { messages: [...history, { role: 'user', content: prompt }], image: attached?.url },
        });
        push({ role: 'assistant', text: reply });
        setAttached(null);
      }
    } catch (err) {
      push({ role: 'assistant', error: true, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function analyseGenerated(url) {
    setMode('analyse');
    setAttached({ url, label: 'Generated image' });
  }

  function download(url) {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sketchboard-ai.jpg';
    a.click();
  }

  return (
    <section className="chat ai" aria-label="AI assistant">
      <header className="chat-head">
        <span>AI assistant</span>
        <div className="ai-modes" role="group" aria-label="Mode">
          <button type="button" aria-pressed={mode === 'analyse'} onClick={() => setMode('analyse')}><ScanSearch size={14} /> Analyse</button>
          <button type="button" aria-pressed={mode === 'generate'} onClick={() => setMode('generate')}><Sparkles size={14} /> Generate</button>
        </div>
      </header>

      <div className="chat-msgs" role="log" aria-live="polite">
        {items.length === 0 && (
          <div className="chat-empty">
            <span aria-hidden="true"><Sparkles size={20} /></span>
            <b>Ask about your board</b>
            <p>Analyse mode explains a snapshot of the board or any image you add. Generate mode makes a new picture from a description.</p>
          </div>
        )}
        {items.map((m) => (
          <div key={m.id} className={`msg first last${m.role === 'user' ? ' me' : ''}`}>
            <div className="m-col">
              {m.image && (
                <div className="ai-img">
                  <img src={m.image} alt={m.generated ? `AI image: ${m.text}` : 'Attached image'} />
                  {m.generated && (
                    <div className="ai-img-actions">
                      <button type="button" onClick={() => download(m.image)}><Download size={14} /> Save</button>
                      <button type="button" onClick={() => analyseGenerated(m.image)}><ScanSearch size={14} /> Analyse</button>
                    </div>
                  )}
                </div>
              )}
              {m.text && !m.generated && <p className={`m-bubble${m.error ? ' ai-error' : ''}`}>{m.text}</p>}
            </div>
          </div>
        ))}
        {busy && <p className="ai-busy">{mode === 'generate' ? 'Generating image… this can take up to a minute' : 'Thinking…'}</p>}
        <div ref={endRef} />
      </div>

      {mode === 'analyse' && (
        <div className="ai-attach">
          {attached ? (
            <span className="ai-chip"><img src={attached.url} alt="" /> {attached.label}
              <button type="button" aria-label="Remove image" onClick={() => setAttached(null)}><X size={14} /></button>
            </span>
          ) : (
            <>
              <button type="button" onClick={attachBoard}>Use current board</button>
              <button type="button" onClick={() => fileRef.current?.click()}><ImagePlus size={14} /> Upload image</button>
            </>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={attachFile} />
        </div>
      )}

      <form className="chat-form" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={mode === 'generate' ? 'Describe the image to create' : attached ? 'Ask about this image' : 'Ask the assistant'}
          maxLength={mode === 'generate' ? 1000 : 4000}
          aria-label={mode === 'generate' ? 'Image description' : 'Question'}
        />
        <button className="chat-send" aria-label={mode === 'generate' ? 'Generate' : 'Send'} disabled={!text.trim() || busy}>
          <ArrowUp size={18} strokeWidth={2.5} />
        </button>
      </form>
    </section>
  );
}
