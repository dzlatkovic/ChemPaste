import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor } from 'ketcher-react';
import { StandaloneStructServiceProvider } from 'ketcher-standalone/dist/binaryWasm';
import 'ketcher-react/dist/index.css';
import './app.css';
import { encodeKet, decodeFragment } from './codec.js';
import Viewer, { padSvg } from './Viewer.jsx';

// Keyboard hint only where there is a keyboard.
const PASTE_HINT = matchMedia('(pointer: coarse)').matches
  ? ''
  : ` with ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘V' : 'Ctrl+V'}`;

// Small dropdown for the less common export formats.
function ExportMenu({ disabled, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        Export ▾
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              <span className="menu-label">{it.label}</span>
              <span className="menu-hint">{it.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Strip under the header that shows the generated link with a big "Copy link" button.
// It stays open while editing and follows the drawing as it changes.
function LinkBar({ url, status, onClose }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => setCopied(false), [url]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard blocked: select the text so Ctrl+C / long-press works.
      inputRef.current?.select();
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="linkbar" role="region" aria-label="Link to this drawing">
      <strong className="linkbar-title">Your link is ready</strong>
      <input
        ref={inputRef}
        className="linkbar-url"
        readOnly
        value={url}
        aria-label="Link"
        onFocus={(e) => e.target.select()}
      />
      <button className={'primary big linkbar-copy' + (copied ? ' is-copied' : '')} onClick={copy}>
        {copied ? 'Copied ✓' : 'Copy link'}
      </button>
      <span className={'linkbar-len ' + status.cls} title={status.note}>
        {url.length.toLocaleString()} chars
      </span>
      <button className="linkbar-close" aria-label="Close" onClick={onClose}>×</button>
    </div>
  );
}

const hasDrawingInUrl = () => location.hash.length > 3;

const structServiceProvider = new StandaloneStructServiceProvider();

// Curved (electron-pushing) arrows are hidden for now: in Ketcher they are
// plain shapes, not attached to atoms or bonds. Links that already contain
// them still open. Remove an entry here to bring that tool back.
const HIDDEN_BUTTONS = Object.fromEntries(
  [
    'reaction-arrow-elliptical-arc-arrow-filled-bow',
    'reaction-arrow-elliptical-arc-arrow-filled-triangle',
    'reaction-arrow-elliptical-arc-arrow-open-angle',
    'reaction-arrow-elliptical-arc-arrow-open-half-angle',
  ].map((name) => [name, { hidden: true }]),
);


// Rough limits where links start to break in the wild.
function lengthStatus(n) {
  if (n <= 2000) return { cls: 'ok', note: 'fits anywhere (chat, email, QR code)' };
  if (n <= 8000) return { cls: 'warn', note: 'fine in browsers and most chats; too long for QR codes and some email clients' };
  return { cls: 'bad', note: 'very long; some apps will truncate it' };
}

function App() {
  const ketcherRef = useRef(null);
  const loadingRef = useRef(false);
  const [message, setMessage] = useState('');
  const [empty, setEmpty] = useState(true);
  // Shared links open as a picture first ("view"); new drawings open in the editor.
  const [mode, setMode] = useState(hasDrawingInUrl() ? 'view' : 'edit');
  const [picture, setPicture] = useState(null); // { url, width, height }
  const [linkOpen, setLinkOpen] = useState(false); // "Your link is ready" strip
  const [linkUrl, setLinkUrl] = useState('');

  const flash = (text) => {
    setMessage(text);
    clearTimeout(flash.t);
    flash.t = setTimeout(() => setMessage(''), 3500);
  };

  // Loading a link and clearing the editor must not overlap (e.g. Back pressed
  // while a link is still loading), so navigation steps run one after another.
  const navQueue = useRef(Promise.resolve());
  const enqueue = (task) => {
    navQueue.current = navQueue.current.then(task, task);
    return navQueue.current;
  };

  // Keep the URL in sync with the drawing, like topaz/paste does with text.
  const syncUrl = useCallback(async () => {
    const k = ketcherRef.current;
    if (!k || loadingRef.current) return true;
    try {
      const ket = await k.getKet();
      const isEmpty = JSON.parse(ket).root.nodes.length === 0;
      setEmpty(isEmpty);
      const url = location.pathname + location.search + (isEmpty ? '' : '#' + encodeKet(ket));
      history.replaceState(null, '', url);
      setLinkUrl(location.href);
      return isEmpty;
    } catch (e) {
      console.error(e);
      return true;
    }
  }, []);

  const loadFromHash = useCallback(async () => {
    const k = ketcherRef.current;
    if (!k || !hasDrawingInUrl()) return;
    const hash = location.hash;
    // A newer navigation (e.g. Back) happened while this one was still loading.
    const stale = () => location.hash !== hash;
    loadingRef.current = true;
    try {
      const { data } = decodeFragment(hash);
      // Load into the (hidden) editor too, so "Edit drawing" is instant.
      await k.setMolecule(data);
      if (stale()) return;
      setEmpty(false);
      const blob = await k.generateImage(await k.getKet(), { outputFormat: 'svg' });
      const { svg, width, height } = padSvg(await blob.text());
      if (stale()) return;
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      setPicture((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url, width, height };
      });
    } catch (e) {
      if (stale()) return;
      setMode('edit');
      flash('Could not open this link: ' + e.message);
    } finally {
      loadingRef.current = false;
    }
  }, []);

  // The URL no longer holds a drawing (e.g. Back to the plain address):
  // leave the viewer, empty the editor and disable sharing.
  const clearDrawing = useCallback(async () => {
    if (hasDrawingInUrl()) return; // a newer navigation brought a drawing back
    setMode('edit');
    setPicture((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
    setEmpty(true);
    const k = ketcherRef.current;
    if (!k) return;
    loadingRef.current = true; // don't let the resulting change event rewrite the URL
    try {
      await k.setMolecule('');
    } finally {
      loadingRef.current = false;
      setEmpty(k.editor.struct().isBlank());
    }
  }, []);

  const onInit = useCallback((ketcher) => {
    ketcherRef.current = ketcher;
    window.ketcher = ketcher; // handy for debugging and tests
    let t;
    const isBlank = () => ketcher.editor.struct().isBlank();
    setEmpty(isBlank());
    ketcher.editor.subscribe('change', () => {
      setEmpty(isBlank());
      clearTimeout(t);
      t = setTimeout(syncUrl, 300);
    });
    enqueue(loadFromHash);
  }, [syncUrl, loadFromHash]);

  // Back/Forward, or a link pasted into the address bar of an open tab.
  useEffect(() => {
    const h = () => {
      if (!hasDrawingInUrl()) {
        enqueue(clearDrawing);
        return;
      }
      setMode('view');
      enqueue(loadFromHash);
    };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, [loadFromHash, clearDrawing]);

  useEffect(() => {
    if (empty) setLinkOpen(false);
  }, [empty]);

  const generateLink = async () => {
    if (await syncUrl()) {
      flash('Draw something first');
      return;
    }
    setLinkUrl(location.href);
    setLinkOpen(true);
  };

  const copyLink = async () => {
    // In view mode the URL already is the shared link; the editor may still be loading.
    if (mode === 'view' ? !hasDrawingInUrl() : await syncUrl()) {
      flash('Draw something first');
      return;
    }
    try {
      await navigator.clipboard.writeText(location.href);
      flash('Link copied to clipboard');
    } catch {
      prompt('Copy this link:', location.href);
    }
  };

  const copySmiles = async () => {
    try {
      const smi = await ketcherRef.current.getSmiles();
      await navigator.clipboard.writeText(smi);
      flash('SMILES copied: ' + (smi.length > 60 ? smi.slice(0, 60) + '…' : smi));
    } catch (e) {
      flash('No SMILES for this drawing: ' + e.message);
    }
  };

  // CDXML is ChemDraw's own text format. Unlike the RXN file Ketcher puts on
  // the clipboard, it keeps reagents above the arrow and text labels.
  const getCdxml = async () => {
    if (await syncUrl()) {
      flash('Draw something first');
      return null;
    }
    try {
      return await ketcherRef.current.getCDXml();
    } catch (e) {
      flash('Could not convert to CDXML: ' + e.message);
      return null;
    }
  };

  const copyCdxml = async () => {
    const cdxml = await getCdxml();
    if (!cdxml) return;
    try {
      await navigator.clipboard.writeText(cdxml);
      flash('CDXML copied: paste into ChemDraw');
    } catch {
      flash('Clipboard blocked by the browser');
    }
  };

  const viewing = mode === 'view';
  return (
    <div className={'app ' + (viewing ? 'is-viewing' : 'is-editing')}>
      <header>
        <div className="brand">
          <strong>ChemPaste</strong>
          <span className="tag">
            {viewing ? 'Shared drawing. Pinch or scroll to zoom.' : 'draw → link → share. Nothing is stored on a server.'}
          </span>
        </div>
        <div className="actions">
          {viewing ? (
            <>
              <button onClick={() => setMode('edit')} disabled={!picture}>Edit drawing</button>
              <button className="primary big" onClick={copyLink}>Copy link</button>
            </>
          ) : (
            <>
              <ExportMenu
                disabled={empty}
                items={[
                  { label: 'Copy SMILES', hint: 'For ChemDraw (Paste Special → SMILES) and other software', onClick: copySmiles },
                  { label: 'Copy CDXML', hint: 'ChemDraw format; keeps reagents over the arrow and text', onClick: copyCdxml },
                ]}
              />
              <button className="primary big" onClick={generateLink} disabled={empty}>Generate link</button>
            </>
          )}
        </div>
      </header>
      {message && <div className="toast">{message}</div>}
      {linkOpen && !viewing && !empty && (
        <LinkBar url={linkUrl} status={lengthStatus(linkUrl.length)} onClose={() => setLinkOpen(false)} />
      )}
      <main>
        {!viewing && empty && (
          <div className="empty-hint">
            <p>Draw a structure, or paste SMILES{PASTE_HINT}.</p>
          </div>
        )}
        {viewing && <Viewer svgUrl={picture?.url} width={picture?.width} height={picture?.height} />}
        <Editor
          staticResourcesUrl={import.meta.env.BASE_URL}
          structServiceProvider={structServiceProvider}
          errorHandler={(m) => flash(String(m))}
          disableMacromoleculesEditor
          buttons={HIDDEN_BUTTONS}
          onInit={onInit}
        />
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
