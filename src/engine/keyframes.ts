import type { TimelineClip, TransformState } from '../types/project';

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Evaluates clip transform properties at localTime (seconds relative to clip start),
 * including keyframes, Ease-In/Ease-Out entrance/exit, and subtle organic loop motions
 * (floatAir, wiggle, pendulum, pulse, shake).
 */
export function evaluateTransformAtTime(clip: TimelineClip, localTime: number): TransformState {
  const base = { ...clip.transform };

  // 1. Keyframes interpolation
  if (clip.keyframes && clip.keyframes.length > 0) {
    const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);
    const props: Array<keyof Pick<TransformState, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>> = [
      'x',
      'y',
      'scale',
      'rotation',
      'opacity'
    ];

    for (const prop of props) {
      const kfs = sorted.filter((k) => k.transform[prop] !== undefined);
      if (kfs.length === 0) continue;

      if (localTime <= kfs[0].time) {
        base[prop] = kfs[0].transform[prop] as number;
        continue;
      }
      if (localTime >= kfs[kfs.length - 1].time) {
        base[prop] = kfs[kfs.length - 1].transform[prop] as number;
        continue;
      }

      for (let i = 0; i < kfs.length - 1; i++) {
        const a = kfs[i];
        const b = kfs[i + 1];
        if (localTime >= a.time && localTime <= b.time) {
          const span = Math.max(1e-4, b.time - a.time);
          let t = (localTime - a.time) / span;
          if (b.easing === 'easeInOut') t = smoothstep(t);
          const va = a.transform[prop] as number;
          const vb = b.transform[prop] as number;
          base[prop] = va + (vb - va) * t;
          break;
        }
      }
    }
  }

  // 2. Object Animation Presets (Entrance / Loop / Exit)
  const anim = clip.animation;
  if (!anim) return base;

  const remaining = Math.max(0, clip.duration - localTime);

  // Entrance (Ease In-Out)
  if (anim.entrance !== 'none' && anim.entranceDuration > 0.01 && localTime < anim.entranceDuration) {
    const p = Math.max(0, Math.min(1, localTime / anim.entranceDuration));
    const e = easeInOutCubic(p);
    switch (anim.entrance) {
      case 'fadeEase':
        base.opacity *= e;
        break;
      case 'popBounce': {
        const b = easeOutBack(p);
        base.scale *= Math.max(0.05, 0.3 + b * 0.7);
        base.opacity *= Math.min(1, p * 2.5);
        break;
      }
      case 'slideUpEase':
        base.y += (1 - easeOutCubic(p)) * 0.34;
        base.opacity *= e;
        break;
      case 'slideDownEase':
        base.y -= (1 - easeOutCubic(p)) * 0.34;
        base.opacity *= e;
        break;
      case 'slideLeftEase':
        base.x += (1 - easeOutCubic(p)) * 0.38;
        base.opacity *= e;
        break;
      case 'zoomEase':
        base.scale *= 0.65 + e * 0.35;
        base.opacity *= e;
        break;
    }
  }

  // Continuous Loop (subtle air floating / wiggle)
  if (anim.loop !== 'none') {
    const k = Math.max(0.05, Math.min(2.5, anim.loopIntensity));
    const t = localTime * Math.max(0.2, anim.loopSpeed);
    switch (anim.loop) {
      case 'floatAir':
        base.y += Math.sin(t * 2.1) * 0.04 * k;
        base.x += Math.cos(t * 1.15) * 0.015 * k;
        base.rotation += Math.sin(t * 1.4) * 2.6 * k;
        break;
      case 'wiggle': {
        const wx = Math.sin(t * 1.9) + 0.45 * Math.sin(t * 3.4 + 1.1) + 0.22 * Math.cos(t * 4.9 + 2.3);
        const wy = Math.cos(t * 2.2 + 0.5) + 0.42 * Math.sin(t * 3.7 + 2.0);
        const wr = Math.sin(t * 1.65 + 0.7) + 0.4 * Math.cos(t * 2.9 + 1.8);
        base.x += wx * 0.022 * k;
        base.y += wy * 0.02 * k;
        base.rotation += wr * 3.2 * k;
        break;
      }
      case 'pendulum':
        base.rotation += Math.sin(t * 2.4) * 7.5 * k;
        break;
      case 'pulse':
        base.scale *= 1 + Math.sin(t * 3.2) * 0.075 * k;
        break;
      case 'shake':
        base.x += Math.sin(t * 15.0) * 0.022 * k;
        base.y += Math.cos(t * 18.2) * 0.018 * k;
        base.rotation += Math.sin(t * 12.1) * 2.5 * k;
        break;
    }
  }

  // Exit (Ease In-Out)
  if (anim.exit !== 'none' && anim.exitDuration > 0.01 && remaining < anim.exitDuration) {
    const p = Math.max(0, Math.min(1, remaining / anim.exitDuration)); // 1 -> 0
    const e = easeInOutCubic(p);
    switch (anim.exit) {
      case 'fadeEase':
        base.opacity *= e;
        break;
      case 'slideDownEase':
        base.y += (1 - e) * 0.34;
        base.opacity *= e;
        break;
      case 'zoomOutEase':
        base.scale *= 0.65 + e * 0.35;
        base.opacity *= e;
        break;
      case 'popOut':
        base.scale *= Math.max(0.05, easeOutBack(p));
        base.opacity *= Math.min(1, p * 2.0);
        break;
    }
  }

  base.opacity = Math.max(0, Math.min(1, base.opacity));
  return base;
}

export function hasKeyframeNear(
  clip: TimelineClip,
  localTime: number,
  prop?: keyof Pick<TransformState, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>,
  epsilon = 0.08
): boolean {
  return clip.keyframes.some(
    (k) => Math.abs(k.time - localTime) <= epsilon && (!prop || k.transform[prop] !== undefined)
  );
}
