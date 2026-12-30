import type { ScopeMode } from '../types/project';

const SAMPLE_W = 160;
const SAMPLE_H = 90;

let sampleCanvas: HTMLCanvasElement | null = null;
let sampleCtx: CanvasRenderingContext2D | null = null;

function ensureSampler(): CanvasRenderingContext2D | null {
  if (!sampleCanvas) {
    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = SAMPLE_W;
    sampleCanvas.height = SAMPLE_H;
    sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sampleCtx;
}

/**
 * Computes and draws real-time Waveform, RGB Parade, or Histogram scopes
 * from the rendered WebGL2 preview canvas, lightweight enough for mobile GPUs.
 */
export function renderVideoScope(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  mode: ScopeMode
): void {
  const sctx = ensureSampler();
  const tctx = targetCanvas.getContext('2d');
  if (!sctx || !tctx || sourceCanvas.width === 0 || sourceCanvas.height === 0) return;

  try {
    sctx.drawImage(sourceCanvas, 0, 0, SAMPLE_W, SAMPLE_H);
  } catch {
    return;
  }

  const pixels = sctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
  const W = targetCanvas.width;
  const H = targetCanvas.height;

  tctx.fillStyle = '#0c0d10';
  tctx.fillRect(0, 0, W, H);

  // Graticule lines (0, 25, 50, 75, 100 IRE)
  tctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  tctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const y = Math.round((H * i) / 4) + 0.5;
    tctx.beginPath();
    tctx.moveTo(0, y);
    tctx.lineTo(W, y);
    tctx.stroke();
  }

  if (mode === 'histogram') {
    const rBins = new Uint32Array(256);
    const gBins = new Uint32Array(256);
    const bBins = new Uint32Array(256);
    let maxVal = 1;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      rBins[r]++;
      gBins[g]++;
      bBins[b]++;
    }
    for (let i = 2; i < 254; i++) {
      maxVal = Math.max(maxVal, rBins[i], gBins[i], bBins[i]);
    }
    const drawChannel = (bins: Uint32Array, stroke: string, fill: string) => {
      tctx.beginPath();
      tctx.moveTo(0, H);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * W;
        const h = Math.min(1, bins[i] / maxVal) * (H - 8);
        tctx.lineTo(x, H - h);
      }
      tctx.lineTo(W, H);
      tctx.closePath();
      tctx.fillStyle = fill;
      tctx.fill();
      tctx.strokeStyle = stroke;
      tctx.lineWidth = 1.2;
      tctx.stroke();
    };
    tctx.globalCompositeOperation = 'screen';
    drawChannel(rBins, '#ef4444', 'rgba(239,68,68,0.28)');
    drawChannel(gBins, '#22c55e', 'rgba(34,197,94,0.28)');
    drawChannel(bBins, '#3b82f6', 'rgba(59,130,246,0.28)');
    tctx.globalCompositeOperation = 'source-over';
    return;
  }

  const outImg = tctx.getImageData(0, 0, W, H);
  const out = outImg.data;

  if (mode === 'waveform') {
    for (let sx = 0; sx < SAMPLE_W; sx++) {
      const tx = Math.min(W - 1, Math.floor((sx / SAMPLE_W) * W));
      for (let sy = 0; sy < SAMPLE_H; sy++) {
        const pi = (sy * SAMPLE_W + sx) * 4;
        const luma = 0.2126 * pixels[pi] + 0.7152 * pixels[pi + 1] + 0.0722 * pixels[pi + 2];
        const ty = Math.max(0, Math.min(H - 1, H - 1 - Math.floor((luma / 255) * (H - 1))));
        const oi = (ty * W + tx) * 4;
        out[oi] = Math.min(255, out[oi] + 8);
        out[oi + 1] = Math.min(255, out[oi + 1] + 44);
        out[oi + 2] = Math.min(255, out[oi + 2] + 18);
        out[oi + 3] = 255;
      }
    }
    tctx.putImageData(outImg, 0, 0);
    return;
  }

  // RGB Parade (3 side-by-side columns)
  const thirdW = Math.floor(W / 3);
  for (let sx = 0; sx < SAMPLE_W; sx++) {
    const colOffset = Math.min(thirdW - 1, Math.floor((sx / SAMPLE_W) * thirdW));
    for (let sy = 0; sy < SAMPLE_H; sy++) {
      const pi = (sy * SAMPLE_W + sx) * 4;
      const r = pixels[pi];
      const g = pixels[pi + 1];
      const b = pixels[pi + 2];

      const ry = Math.max(0, Math.min(H - 1, H - 1 - Math.floor((r / 255) * (H - 1))));
      const gy = Math.max(0, Math.min(H - 1, H - 1 - Math.floor((g / 255) * (H - 1))));
      const by = Math.max(0, Math.min(H - 1, H - 1 - Math.floor((b / 255) * (H - 1))));

      const ri = (ry * W + colOffset) * 4;
      const gi = (gy * W + (thirdW + colOffset)) * 4;
      const bi = (by * W + (thirdW * 2 + colOffset)) * 4;

      out[ri] = Math.min(255, out[ri] + 48);
      out[ri + 1] = Math.min(255, out[ri + 1] + 8);
      out[ri + 2] = Math.min(255, out[ri + 2] + 8);
      out[ri + 3] = 255;

      out[gi] = Math.min(255, out[gi] + 8);
      out[gi + 1] = Math.min(255, out[gi + 1] + 48);
      out[gi + 2] = Math.min(255, out[gi + 2] + 10);
      out[gi + 3] = 255;

      out[bi] = Math.min(255, out[bi] + 12);
      out[bi + 1] = Math.min(255, out[bi + 1] + 24);
      out[bi + 2] = Math.min(255, out[bi + 2] + 54);
      out[bi + 3] = 255;
    }
  }
  tctx.putImageData(outImg, 0, 0);

  // Column dividers
  tctx.strokeStyle = 'rgba(255,255,255,0.12)';
  tctx.beginPath();
  tctx.moveTo(thirdW + 0.5, 0);
  tctx.lineTo(thirdW + 0.5, H);
  tctx.moveTo(thirdW * 2 + 0.5, 0);
  tctx.lineTo(thirdW * 2 + 0.5, H);
  tctx.stroke();
}
