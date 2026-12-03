/** Lot pictures: the donor's picker, thumbnails, the bidder's gallery and the big-screen slideshow. */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isApiError } from '../../api/errors';
import { MAX_LOT_IMAGES } from '../../api/schemas';
import { useAuctionApi, useWorld } from '../hooks';
import { ImageFileError, imageFilesFrom, prepareImage, useImageUrl } from '../images';

// ---------------------------------------------------------------------------
// One image
// ---------------------------------------------------------------------------

export function LotImage({ id, alt, className, fit = 'cover' }: { readonly id: string; readonly alt: string; readonly className?: string; readonly fit?: 'cover' | 'contain' }) {
  const s = useImageUrl(id);
  if (s.status === 'ready') return <img className={className} src={s.url} alt={alt} style={{ objectFit: fit }} draggable={false} />;
  return (
    <span className={`${className ?? ''} img-placeholder`} role="img" aria-label={s.status === 'missing' ? `${alt} (picture not available in this browser)` : alt}>
      {s.status === 'missing' ? 'Picture not available here' : ''}
    </span>
  );
}

/** Square cover thumbnail, or nothing when the lot has no pictures. */
export function LotThumb({ imageIds, alt, size }: { readonly imageIds: readonly string[]; readonly alt: string; readonly size: number }) {
  const cover = imageIds[0];
  if (cover === undefined) return null;
  return (
    <span className="thumb" style={{ width: size, height: size }}>
      <LotImage id={cover} alt={alt} className="thumb-img" />
      {imageIds.length > 1 && <span className="thumb-count" aria-hidden="true">{imageIds.length}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Picker: upload, drag-and-drop, paste
// ---------------------------------------------------------------------------

const MAX_EDGE = 1600;

interface PickerProps {
  readonly value: readonly string[];
  /** Functional update, because uploads finish after the form may have changed. */
  readonly onChange: (update: (prev: readonly string[]) => readonly string[]) => void;
  readonly uploaderId: string;
}

export function ImagePicker({ value, onChange, uploaderId }: PickerProps) {
  const api = useAuctionApi();
  const { imagesShared } = useWorld();
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [crash, setCrash] = useState<{ readonly error: unknown } | null>(null);
  if (crash) throw crash.error;
  const inputRef = useRef<HTMLInputElement>(null);
  const room = MAX_LOT_IMAGES - value.length;
  const roomRef = useRef(room);
  roomRef.current = room - busy;

  const add = useCallback(
    async (files: readonly File[]) => {
      setProblem(null);
      if (files.length === 0) return setProblem('Those weren’t pictures.');
      const take = files.slice(0, Math.max(0, roomRef.current));
      if (take.length === 0) return setProblem(`You can add up to ${MAX_LOT_IMAGES} pictures. Remove one first.`);
      if (take.length < files.length) setProblem(`Only ${MAX_LOT_IMAGES} pictures fit, so the first ${take.length === 1 ? 'one was' : `${take.length} were`} added.`);
      setBusy((n) => n + take.length);
      for (const file of take) {
        try {
          const prepared = await prepareImage(file, MAX_EDGE);
          const meta = await api.uploadImage({ uploadedBy: uploaderId, ...prepared });
          onChange((prev) => (prev.includes(meta.id) || prev.length >= MAX_LOT_IMAGES ? prev : [...prev, meta.id]));
        } catch (e) {
          if (e instanceof ImageFileError || isApiError(e)) setProblem(`${file.name || 'Pasted picture'}: ${e.message}`);
          else setCrash({ error: e });
        } finally {
          setBusy((n) => n - 1);
        }
      }
    },
    [api, onChange, uploaderId],
  );

  // Paste a screenshot anywhere on the page while the form is open.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = imageFilesFrom(e.clipboardData?.files);
      if (files.length === 0) return; // ordinary text paste into a field
      e.preventDefault();
      void add(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [add]);

  const move = (from: number, to: number) =>
    onChange((prev) => {
      const next = [...prev];
      const [id] = next.splice(from, 1);
      if (id === undefined) throw new Error(`bug: no picture at ${from}`);
      next.splice(to, 0, id);
      return next;
    });

  return (
    <div className="field">
      <span className="label" id="pics-label">Pictures <span className="muted">(up to {MAX_LOT_IMAGES}; the first is the cover)</span></span>
      <div
        className={`dropzone${over ? ' over' : ''}`}
        aria-labelledby="pics-label"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = room > 0 ? 'copy' : 'none';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add(imageFilesFrom(e.dataTransfer.files));
        }}
      >
        {value.length > 0 && (
          <ol className="pick-list">
            {value.map((id, i) => (
              <li key={id} className="pick">
                <LotImage id={id} alt={`Picture ${i + 1}`} className="pick-img" />
                {i === 0 && <span className="pick-badge">Cover</span>}
                <div className="pick-actions">
                  {i > 0 && <button type="button" className="btn small" onClick={() => move(i, 0)}>Make cover</button>}
                  <button type="button" className="btn small" aria-label={`Remove picture ${i + 1}`} onClick={() => onChange((prev) => prev.filter((x) => x !== id))}>Remove</button>
                </div>
              </li>
            ))}
            {Array.from({ length: busy }, (_, i) => (
              <li key={`busy-${i}`} className="pick pending" aria-live="polite"><span className="spinner" /> Adding…</li>
            ))}
          </ol>
        )}
        {room > 0 && (
          <div className="drop-copy">
            <span>{value.length === 0 ? 'Drag pictures here, or paste a screenshot' : `Add ${room} more: drag, paste or`}</span>
            <button type="button" className="btn small" onClick={() => inputRef.current?.click()} disabled={busy > 0 && roomRef.current <= 0}>Choose files</button>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                void add(imageFilesFrom(e.target.files));
                e.target.value = '';
              }}
            />
          </div>
        )}
        {value.length === 0 && busy > 0 && <span className="muted" aria-live="polite"><span className="spinner" /> Adding…</span>}
      </div>
      <span className="hint">
        Photos are resized before upload. Paste with {navigator.platform.toLowerCase().includes('mac') ? '⌘V' : 'Ctrl+V'}.
        {!imagesShared && ' This browser keeps pictures in this tab only, so other tabs won’t see them.'}
      </span>
      {problem && <div className="notice warn" role="alert">{problem}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bidder gallery: swipe, arrows, dots, keyboard
// ---------------------------------------------------------------------------

interface GalleryProps {
  readonly imageIds: readonly string[];
  readonly title: string;
  readonly eyebrow: string;
  readonly subtitle: string;
}

export function LotGallery({ imageIds, title, eyebrow, subtitle }: GalleryProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = imageIds.length;
  const go = (i: number) => {
    const el = scroller.current;
    if (!el) throw new Error('bug: gallery scroller not mounted');
    const target = (i + count) % count;
    el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(index - 1);
    }
  };

  return (
    <div className="hero gallery" role="region" aria-roledescription="carousel" aria-label={`${title}: pictures`}>
      <div
        ref={scroller}
        className="gallery-track"
        tabIndex={count > 1 ? 0 : -1}
        onKeyDown={onKey}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
      >
        {imageIds.map((id, i) => (
          <div key={id} className="gallery-slide" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`}>
            <LotImage id={id} alt={i === 0 ? title : `${title}, picture ${i + 1}`} className="gallery-img" />
          </div>
        ))}
      </div>
      <div className="hero-text gallery-text">
        <span className="chip">{eyebrow}</span>
        <h1>{title}</h1>
        {subtitle && <span style={{ fontSize: 14, opacity: 0.9 }}>{subtitle}</span>}
      </div>
      {count > 1 && (
        <>
          <button type="button" className="gallery-nav prev" aria-label="Previous picture" onClick={() => go(index - 1)}>‹</button>
          <button type="button" className="gallery-nav next" aria-label="Next picture" onClick={() => go(index + 1)}>›</button>
          <div className="gallery-dots">
            {imageIds.map((id, i) => (
              <button key={id} type="button" aria-label={`Show picture ${i + 1}`} aria-current={i === index ? 'true' : undefined} onClick={() => go(i)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Big screen: automatic crossfade
// ---------------------------------------------------------------------------

/** Pure: which slide shows `elapsedMs` after the lot opened. 0 interval = hold the cover. */
export function slideAt(elapsedMs: number, count: number, intervalMs: number): number {
  if (count <= 0) throw new Error('bug: slideAt with no slides');
  if (intervalMs <= 0 || count === 1) return 0;
  return Math.floor(Math.max(0, elapsedMs) / intervalMs) % count;
}

/**
 * Crossfading slideshow. Driven by the auction clock (`elapsedMs` since the lot opened), so every
 * big screen showing the same lot shows the same picture at the same moment.
 */
export function HallSlideshow({ imageIds, alt, elapsedMs, intervalMs }: { readonly imageIds: readonly string[]; readonly alt: string; readonly elapsedMs: number; readonly intervalMs: number }) {
  const current = slideAt(elapsedMs, imageIds.length, intervalMs);
  return (
    <div className="slideshow" role="img" aria-label={alt}>
      {imageIds.map((id, i) => (
        <div key={id} className={`slide${i === current ? ' on' : ''}`} aria-hidden="true">
          <LotImage id={id} alt="" className="slide-img" fit="contain" />
          <LotImage id={id} alt="" className="slide-backdrop" />
        </div>
      ))}
      {imageIds.length > 1 && (
        <div className="slide-dots" aria-hidden="true">
          {imageIds.map((id, i) => <span key={id} className={i === current ? 'on' : undefined} />)}
        </div>
      )}
    </div>
  );
}
