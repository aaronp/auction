/** Shared, stateless helpers for tests. Each call builds fresh, isolated objects. */
import { createMemoryImageStore, webCryptoSha256, type ImageStore, type StoredImage } from './imageStore';

export const fakeImageUrl = (img: StoredImage): string => `test-url:${img.meta.id}`;
export const imageDeps = (images: ImageStore = createMemoryImageStore()) => ({ images, imageUrl: fakeImageUrl, sha256: webCryptoSha256 });

/** Smallest byte strings that pass the format signature checks (not decodable images). */
export const JPEG_BYTES = (seed: number): Uint8Array => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seed & 0xff, 1, 2, 3]);
export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
