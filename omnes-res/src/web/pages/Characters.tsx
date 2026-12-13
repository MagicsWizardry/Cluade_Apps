import { useState } from 'react';
import { CharPalette } from '../components/lang';

export default function Characters() {
  const [scratch, setScratch] = useState('');
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Characters</h1>
          <p className="muted">Tap a character to put it in the box below (or copy it). The keyboard button at the top of every page opens this anywhere.</p>
        </div>
      </div>
      <div className="stack">
        <div className="card stack" style={{ position: 'sticky', top: 'calc(var(--header) + 8px)', zIndex: 5 }}>
          <div className="row nowrap">
            <input className="input lang" style={{ fontSize: '1.2rem', height: 44 }} value={scratch} onChange={(e) => setScratch(e.target.value)} placeholder="Build text here, then copy it" />
            <button className="btn" onClick={() => navigator.clipboard.writeText(scratch)} disabled={!scratch}>
              Copy
            </button>
          </div>
        </div>
        <div className="card">
          <CharPalette />
        </div>
      </div>
    </div>
  );
}
