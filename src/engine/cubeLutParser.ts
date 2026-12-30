import type { LutDefinition } from '../types/project';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Parses a standard Adobe .cube 3D LUT file into RGBA8 Uint8Array
 * compatible with WebGL2 TEXTURE_3D on all desktop and mobile GPUs.
 */
export function parseCubeLut(content: string, name = 'Custom LUT', id?: string): LutDefinition {
  const lines = content.split(/\r?\n/);
  let size = 0;
  let title = name;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.toUpperCase().startsWith('TITLE')) {
      const match = line.match(/"([^"]+)"/);
      if (match) title = match[1];
      continue;
    }
    if (line.toUpperCase().startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = parseInt(parts[1] || '0', 10);
      continue;
    }
    if (line.toUpperCase().startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/);
      domainMin = [parseFloat(parts[1]) || 0, parseFloat(parts[2]) || 0, parseFloat(parts[3]) || 0];
      continue;
    }
    if (line.toUpperCase().startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/);
      domainMax = [parseFloat(parts[1]) || 1, parseFloat(parts[2]) || 1, parseFloat(parts[3]) || 1];
      continue;
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(line)) {
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = parseFloat(parts[0]);
        const g = parseFloat(parts[1]);
        const b = parseFloat(parts[2]);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          values.push(r, g, b);
        }
      }
    }
  }

  if (size < 2 || size > 65) {
    throw new Error('Некорректный LUT_3D_SIZE в файле .cube (поддерживается от 2 до 65)');
  }

  const expected = size * size * size;
  if (values.length < expected * 3) {
    throw new Error(`В файле .cube недостаточно данных: ожидалось ${expected} RGB-значений`);
  }

  const data = new Uint8Array(expected * 4);
  const invRange: [number, number, number] = [
    1 / Math.max(1e-6, domainMax[0] - domainMin[0]),
    1 / Math.max(1e-6, domainMax[1] - domainMin[1]),
    1 / Math.max(1e-6, domainMax[2] - domainMin[2])
  ];

  // .cube stores data in R-fastest, then G, then B — matches WebGL2 TEXTURE_3D layout.
  for (let i = 0; i < expected; i++) {
    const r = clamp01((values[i * 3] - domainMin[0]) * invRange[0]);
    const g = clamp01((values[i * 3 + 1] - domainMin[1]) * invRange[1]);
    const b = clamp01((values[i * 3 + 2] - domainMin[2]) * invRange[2]);
    data[i * 4] = Math.round(r * 255);
    data[i * 4 + 1] = Math.round(g * 255);
    data[i * 4 + 2] = Math.round(b * 255);
    data[i * 4 + 3] = 255;
  }

  return {
    id: id || `custom_${Date.now().toString(36)}`,
    name: title,
    size,
    data,
    isCustom: true,
    previewGradient: 'linear-gradient(135deg, #334155, #e67e22, #fde047)'
  };
}

function buildProceduralLut(
  id: string,
  name: string,
  previewGradient: string,
  transform: (r: number, g: number, b: number) => [number, number, number],
  size = 17
): LutDefinition {
  const data = new Uint8Array(size * size * size * 4);
  let idx = 0;
  for (let bIdx = 0; bIdx < size; bIdx++) {
    const b = bIdx / (size - 1);
    for (let gIdx = 0; gIdx < size; gIdx++) {
      const g = gIdx / (size - 1);
      for (let rIdx = 0; rIdx < size; rIdx++) {
        const r = rIdx / (size - 1);
        const [or, og, ob] = transform(r, g, b);
        data[idx++] = Math.round(clamp01(or) * 255);
        data[idx++] = Math.round(clamp01(og) * 255);
        data[idx++] = Math.round(clamp01(ob) * 255);
        data[idx++] = 255;
      }
    }
  }
  return { id, name, size, data, previewGradient };
}

function sCurve(x: number, strength: number): number {
  const t = x * x * (3 - 2 * x);
  return x + (t - x) * strength;
}

export function createBuiltinLuts(): LutDefinition[] {
  return [
    buildProceduralLut(
      'rec709-punch',
      'Rec.709 Punch',
      'linear-gradient(135deg, #1e293b, #64748b, #f8fafc)',
      (r, g, b) => {
        const nr = sCurve(r, 0.48);
        const ng = sCurve(g, 0.48);
        const nb = sCurve(b, 0.48);
        const l = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
        return [l + (nr - l) * 1.12, l + (ng - l) * 1.12, l + (nb - l) * 1.12];
      }
    ),
    buildProceduralLut(
      'teal-orange',
      'Teal & Orange',
      'linear-gradient(135deg, #0d4a5a, #1f7a8c, #f59e0b)',
      (r, g, b) => {
        const sr = sCurve(r, 0.42);
        const sg = sCurve(g, 0.42);
        const sb = sCurve(b, 0.42);
        const l = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
        const shadowWeight = Math.pow(1 - l, 1.5);
        const hiWeight = Math.pow(l, 1.3);
        const tr = sr - shadowWeight * 0.08 + hiWeight * 0.11;
        const tg = sg + shadowWeight * 0.025 + hiWeight * 0.025;
        const tb = sb + shadowWeight * 0.11 - hiWeight * 0.095;
        return [tr, tg, tb];
      }
    ),
    buildProceduralLut(
      'kodak-2383',
      'Kodak 2383',
      'linear-gradient(135deg, #271a12, #9a4b26, #fde68a)',
      (r, g, b) => {
        const nr = Math.pow(clamp01(r), 0.96);
        const ng = Math.pow(clamp01(g), 1.0);
        const nb = Math.pow(clamp01(b), 1.06);
        const rr = 0.025 + sCurve(nr, 0.6) * 0.95;
        const gg = 0.02 + sCurve(ng, 0.56) * 0.94;
        const bb = 0.03 + sCurve(nb, 0.52) * 0.89;
        const l = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        return [
          l + (rr - l) * 1.15 + 0.02 * l,
          l + (gg - l) * 1.08 + 0.005 * l,
          l + (bb - l) * 0.92 - 0.02 * (1 - l)
        ];
      }
    ),
    buildProceduralLut(
      'fuji-eterna',
      'Fuji Eterna Soft',
      'linear-gradient(135deg, #2d3e3f, #6a8d73, #e7dfd5)',
      (r, g, b) => {
        const lift = 0.045;
        const nr = lift + sCurve(r, 0.18) * 0.89;
        const ng = lift + 0.008 + sCurve(g, 0.18) * 0.9;
        const nb = lift + 0.01 + sCurve(b, 0.18) * 0.88;
        const l = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
        return [l + (nr - l) * 0.84, l + (ng - l) * 0.92, l + (nb - l) * 0.88];
      }
    ),
    buildProceduralLut(
      'noir-contrast',
      'Noir Contrast',
      'linear-gradient(135deg, #09090b, #52525b, #f4f4f5)',
      (r, g, b) => {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = sCurve(l, 0.85);
        return [c * 1.01, c, c * 0.98];
      }
    ),
    buildProceduralLut(
      'warm-golden',
      'Warm Golden',
      'linear-gradient(135deg, #451a03, #d97706, #fef08a)',
      (r, g, b) => {
        const nr = sCurve(Math.min(1, r * 1.08 + 0.02), 0.35);
        const ng = sCurve(Math.min(1, g * 1.02 + 0.005), 0.32);
        const nb = sCurve(b * 0.86, 0.3);
        return [nr, ng, nb];
      }
    )
  ];
}
