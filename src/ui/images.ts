/**
 * Getting pictures in and out: preparing files the donor drops/pastes/picks (resize and
 * re-encode in the browser, so a 12-megapixel phone photo becomes a quick-loading JPEG),
 * and resolving image ids to URLs for <img>.
 */
import { useEffect, useState } from 'react';
import { isApiError } from '../api/errors';
import { MAX_IMAGE_BYTES, type ImageMediaType } from '../api/schemas';
import { useAuctionApi } from './hooks';

/** A problem with the donor's file, shown to them as-is. Anything else is a bug. */
export class ImageFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageFileError';
  }
}

export interface PreparedImage {
  readonly mediaType: ImageMediaType;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** Scale (w, h) to fit inside a square of `maxEdge`, never enlarging. Pure. */
export function fitWithin(width: number, height: number, maxEdge: number): { readonly width: number; readonly height: number } {
  if (width <= 0 || height <= 0 || maxEdge <= 0) throw new Error(`bug: fitWithin(${width}, ${height}, ${maxEdge})`);
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Image files from a drop, paste or file input, in order. */
export function imageFilesFrom(list: FileList | readonly File[] | null | undefined): readonly File[] {
  return list ? Array.from(list).filter((f) => f.type.startsWith('image/')) : [];
}

const QUALITIES = [0.85, 0.72, 0.6] as const;

/** Decode any browser-readable image, fit it within `maxEdge`, flatten onto white and encode as JPEG. */
export async function prepareImage(file: Blob, maxEdge: number): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new ImageFileError('That file isn’t a picture.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageFileError('Couldn’t read that picture. Try a JPEG, PNG or a screenshot.');
  }
  const size = fitWithin(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('bug: 2D canvas unavailable');
  ctx.fillStyle = '#ffffff'; // screenshots with transparency would otherwise turn black in JPEG
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();

  for (const q of QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
    if (!blob) throw new Error('bug: canvas.toBlob returned null');
    if (blob.size <= MAX_IMAGE_BYTES) return { mediaType: 'image/jpeg', width: size.width, height: size.height, data: new Uint8Array(await blob.arrayBuffer()) };
  }
  throw new ImageFileError('That picture is too detailed to shrink enough. Try a smaller one.');
}

export type ImageUrlState = { readonly status: 'loading' } | { readonly status: 'ready'; readonly url: string } | { readonly status: 'missing' };

/** URL for an image id. `missing` when this browser can't load it (e.g. uploaded in a tab that couldn't share pictures). */
export function useImageUrl(id: string | null): ImageUrlState {
  const api = useAuctionApi();
  const [state, setState] = useState<ImageUrlState>({ status: 'loading' });
  const [crash, setCrash] = useState<{ readonly error: unknown } | null>(null);
  if (crash) throw crash.error;
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    setState({ status: 'loading' });
    api.getImageUrl(id).then(
      (url) => alive && setState({ status: 'ready', url }),
      (e: unknown) => {
        if (!alive) return;
        if (isApiError(e) && e.code === 'not_found') setState({ status: 'missing' });
        else setCrash({ error: e });
      },
    );
    return () => {
      alive = false;
    };
  }, [api, id]);
  return id === null ? { status: 'missing' } : state;
}
