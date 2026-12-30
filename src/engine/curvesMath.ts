import type { ColorCurves, CurvePoint } from '../types/project';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Evaluates a monotone cubic spline (Fritsch-Carlson) for smooth, overshoot-free
 * Resolve-style RGB / Luma grading curves into 256 samples.
 */
export function evaluateCurve256(rawPoints: CurvePoint[]): Uint8Array {
  const out = new Uint8Array(256);
  const pts = [...rawPoints]
    .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
    .sort((a, b) => a.x - b.x);

  if (pts.length === 0) {
    for (let i = 0; i < 256; i++) out[i] = i;
    return out;
  }

  // Deduplicate very close x positions
  const unique: CurvePoint[] = [];
  for (const p of pts) {
    if (unique.length === 0 || p.x - unique[unique.length - 1].x > 0.002) {
      unique.push(p);
    } else {
      unique[unique.length - 1] = p;
    }
  }

  if (unique.length === 1) {
    const val = Math.round(unique[0].y * 255);
    out.fill(val);
    return out;
  }

  const n = unique.length;
  const dx = new Float32Array(n - 1);
  const m = new Float32Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-5, unique[i + 1].x - unique[i].x);
    m[i] = (unique[i + 1].y - unique[i].y) / dx[i];
  }

  const tangents = new Float32Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }

  // Fritsch-Carlson monotonicity constraint
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * a * m[i];
        tangents[i + 1] = tau * b * m[i];
      }
    }
  }

  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= unique[0].x) {
      out[i] = Math.round(clamp01(unique[0].y) * 255);
      continue;
    }
    if (x >= unique[n - 1].x) {
      out[i] = Math.round(clamp01(unique[n - 1].y) * 255);
      continue;
    }
    while (seg < n - 2 && x > unique[seg + 1].x) seg++;
    const h = dx[seg];
    const t = (x - unique[seg].x) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * unique[seg].y + h10 * h * tangents[seg] + h01 * unique[seg + 1].y + h11 * h * tangents[seg + 1];
    out[i] = Math.round(clamp01(y) * 255);
  }

  return out;
}

/**
 * Packs R, G, B, and Master curves into a 256×1 RGBA8 buffer for WebGL2 sampler2D.
 */
export function buildCurvesTextureData(curves: ColorCurves): Uint8Array {
  const r = evaluateCurve256(curves.r);
  const g = evaluateCurve256(curves.g);
  const b = evaluateCurve256(curves.b);
  const m = evaluateCurve256(curves.master);
  const packed = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    packed[i * 4] = r[i];
    packed[i * 4 + 1] = g[i];
    packed[i * 4 + 2] = b[i];
    packed[i * 4 + 3] = m[i];
  }
  return packed;
}
