// =============================================================================
// ESC/POS for 80 mm Bluetooth thermal printers (Android).
// Cheap thermal printers rarely have an Arabic code page, so the receipt is
// printed as a picture: the receipt view is captured as a PNG (any language,
// right-to-left included), turned into black/white dots and sent with the
// standard raster command GS v 0. 80 mm paper = 576 dots wide at 203 dpi.
// =============================================================================
import UPNG from 'upng-js';
import { Buffer } from 'buffer';

export const DOTS_80MM = 576;
export const DOTS_58MM = 384;

/** PNG (base64) -> ESC/POS bytes (base64) */
export function pngToEscPos(base64Png, { maxWidth = DOTS_80MM, threshold = 170, cut = true } = {}) {
  const buf = Buffer.from(base64Png, 'base64');
  const img = UPNG.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const rgba = new Uint8Array(UPNG.toRGBA8(img)[0]);
  const srcW = img.width;
  const srcH = img.height;
  // Fit to paper width (nearest neighbour)
  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const w = Math.floor(srcW * scale);
  const h = Math.floor(srcH * scale);
  const bytesPerRow = Math.ceil(w / 8);

  const out = [0x1b, 0x40]; // ESC @  initialise
  const band = 240; // rows per raster command keeps each block small for Bluetooth buffers
  for (let y0 = 0; y0 < h; y0 += band) {
    const rows = Math.min(band, h - y0);
    out.push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8);
    for (let y = y0; y < y0 + rows; y++) {
      const sy = Math.min(srcH - 1, Math.floor(y / scale));
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x >= w) continue;
          const sx = Math.min(srcW - 1, Math.floor(x / scale));
          const i = (sy * srcW + sx) * 4;
          const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
          if (rgba[i + 3] > 128 && lum < threshold) byte |= 0x80 >> bit;
        }
        out.push(byte);
      }
    }
  }
  out.push(0x1b, 0x64, 0x04); // ESC d 4  feed 4 lines
  if (cut) out.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0  partial cut
  return Buffer.from(out).toString('base64');
}
