import type { TimelineClip } from '../types/project';
import { evaluateTransformAtTime } from './keyframes';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full || '000000', 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Wraps text into lines so subtitles never overflow past maxLineWidth (even on 9:16 mobile).
 */
function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const rawLines = text.split('\n');
  const wrapped: string[] = [];

  for (const raw of rawLines) {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        wrapped.push(current);
        current = words[i];
      }
    }
    wrapped.push(current);
  }
  return wrapped.length > 0 ? wrapped : [''];
}

/**
 * Draws active T1+ title & subtitle clips onto a 2D overlay canvas
 * with Kazakh-safe fonts, smart word-wrap, and 3 bg modes:
 * 'none' (без подложки), 'box' (подложка), 'wordBox' (плашка под активным словом).
 */
export function renderTitlesOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  clips: TimelineClip[],
  currentTime: number,
  clearCanvas = true,
  hiddenTrackIds?: Set<string>
): void {
  if (clearCanvas) {
    ctx.clearRect(0, 0, width, height);
  }

  const activeTitles = clips.filter(
    (c) =>
      c.trackId.startsWith('T') &&
      !hiddenTrackIds?.has(c.trackId) &&
      c.titleStyle &&
      currentTime >= c.startTime &&
      currentTime < c.startTime + c.duration
  );
  if (activeTitles.length === 0) return;

  const refUnit = Math.min(width, height) / 1080;

  for (const clip of activeTitles) {
    const style = clip.titleStyle!;
    const bgMode = style.bgMode ?? (style.bgOpacity > 0.01 ? 'box' : 'none');
    const localTime = Math.max(0, currentTime - clip.startTime);
    const remaining = Math.max(0, clip.duration - localTime);
    const tf = evaluateTransformAtTime(clip, localTime);

    let animAlpha = 1;
    let animScale = 1;
    let animOffsetY = 0;
    const rawText = style.uppercase ? style.text.toUpperCase() : style.text;
    let visibleText = rawText;

    const inDur = Math.min(0.26, clip.duration * 0.32);
    const outDur = Math.min(0.2, clip.duration * 0.24);
    const inProg = Math.min(1, localTime / Math.max(0.01, inDur));
    const outProg = Math.min(1, remaining / Math.max(0.01, outDur));

    switch (style.animation) {
      case 'fade':
        animAlpha = inProg * outProg;
        break;
      case 'pop':
        animScale = 0.65 + easeOutBack(inProg) * 0.35;
        animAlpha = Math.min(1, inProg * 2.2) * outProg;
        break;
      case 'slideUp': {
        const s = 1 - Math.pow(1 - inProg, 3);
        animOffsetY = (1 - s) * 56 * refUnit;
        animAlpha = s * outProg;
        break;
      }
      case 'typewriter': {
        const reveal = Math.min(1, localTime / Math.max(0.35, clip.duration * 0.65));
        visibleText = rawText.slice(0, Math.max(1, Math.ceil(rawText.length * reveal)));
        animAlpha = outProg;
        break;
      }
      case 'reelsHighlight':
        animScale = 0.92 + easeOutBack(Math.min(1, inProg * 1.45)) * 0.08;
        animAlpha = Math.min(1, inProg * 3) * Math.min(1, outProg * 2.5);
        break;
      case 'none':
      default:
        break;
    }

    const fontSize = Math.max(11, style.fontSize * refUnit);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, tf.opacity * animAlpha));

    const cx = width * 0.5 + tf.x * width * 0.5;
    const cy = height * 0.5 + tf.y * height * 0.5 + animOffsetY;
    ctx.translate(cx, cy);
    ctx.rotate((tf.rotation * Math.PI) / 180);
    ctx.scale(tf.scale * animScale, tf.scale * animScale);

    ctx.font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = style.align;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // Auto-wrap to 86% of canvas width so Kazakh/Russian captions never clip offscreen
    const maxAllowedW = (width * 0.86) / Math.max(0.4, tf.scale);
    const lines = wrapTextLines(ctx, visibleText, maxAllowedW);
    const lineHeight = fontSize * 1.26;
    const maxLineW = lines.reduce((acc, ln) => Math.max(acc, ctx.measureText(ln).width), 0);
    const totalH = lines.length * lineHeight;

    // Mode 1: Full pill background ('box')
    if (bgMode === 'box' && style.bgOpacity > 0.01) {
      const padX = style.paddingX * refUnit;
      const padY = style.paddingY * refUnit;
      const boxW = maxLineW + padX * 2;
      const boxH = totalH + padY * 2;
      const boxX = style.align === 'left' ? -padX : style.align === 'right' ? -boxW + padX : -boxW * 0.5;
      const boxY = -boxH * 0.5;
      ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, style.borderRadius * refUnit);
      ctx.fill();
    }

    const allWords = visibleText.replace(/\n/g, ' ').trim().split(/\s+/).filter(Boolean);
    const wordHighlightActive = style.animation === 'reelsHighlight' || bgMode === 'wordBox';
    const activeWordIdx =
      wordHighlightActive && allWords.length > 0
        ? Math.min(allWords.length - 1, Math.floor((localTime / Math.max(0.1, clip.duration)) * allWords.length))
        : -1;

    if (style.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = (bgMode === 'none' ? 20 : 12) * refUnit;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4 * refUnit;
    }

    let wordCursor = 0;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) * 0.5) * lineHeight;

      if (wordHighlightActive) {
        const lineWords = line.split(/\s+/).filter(Boolean);
        const spaceW = ctx.measureText(' ').width;
        const measured = lineWords.map((w) => ctx.measureText(w).width);
        const totalLineW = measured.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, lineWords.length - 1);
        let curX = style.align === 'left' ? 0 : style.align === 'right' ? -totalLineW : -totalLineW * 0.5;
        ctx.textAlign = 'left';

        lineWords.forEach((word, wi) => {
          const isCurrent = wordCursor === activeWordIdx;
          const ww = measured[wi];
          if (isCurrent) {
            ctx.save();
            if (bgMode === 'wordBox') {
              // CapCut-style rounded badge behind the spoken word
              const wPadX = 12 * refUnit;
              const wPadY = 6 * refUnit;
              ctx.shadowBlur = 0;
              ctx.fillStyle = style.highlightColor;
              drawRoundedRect(
                ctx,
                curX - wPadX,
                y - fontSize * 0.56 - wPadY,
                ww + wPadX * 2,
                fontSize * 1.12 + wPadY * 2,
                Math.min(14, style.borderRadius) * refUnit
              );
              ctx.fill();
              ctx.fillStyle = '#090a0d';
              ctx.fillText(word, curX, y);
            } else {
              // Glow text highlight (with or without outer box)
              ctx.shadowColor = hexToRgba(style.highlightColor, 0.85);
              ctx.shadowBlur = 22 * refUnit;
              ctx.fillStyle = style.highlightColor;
              if (style.strokeWidth > 0) {
                ctx.strokeStyle = style.strokeColor;
                ctx.lineWidth = style.strokeWidth * refUnit;
                ctx.strokeText(word, curX, y);
              }
              ctx.fillText(word, curX, y);
            }
            ctx.restore();
          } else {
            if (style.strokeWidth > 0) {
              ctx.strokeStyle = style.strokeColor;
              ctx.lineWidth = style.strokeWidth * refUnit;
              ctx.strokeText(word, curX, y);
            }
            ctx.fillStyle = style.color;
            ctx.fillText(word, curX, y);
          }
          curX += ww + spaceW;
          wordCursor++;
        });
      } else {
        if (style.strokeWidth > 0) {
          ctx.strokeStyle = style.strokeColor;
          ctx.lineWidth = style.strokeWidth * refUnit;
          ctx.strokeText(line, 0, y);
        }
        ctx.fillStyle = style.color;
        ctx.fillText(line, 0, y);
      }
    });

    ctx.restore();
  }
}
