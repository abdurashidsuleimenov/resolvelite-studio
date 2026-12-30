import type { MediaAsset, TimelineClip } from '../types/project';

export interface ActiveSpeechRange {
  startOffset: number; // seconds relative to clip start
  endOffset: number;
}

/**
 * Analyzes a clip's waveform peaks (if available) to detect silent pauses
 * and returns the non-silent segments to keep.
 */
export function detectNonSilentRanges(
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  threshold = 0.09,
  minSilenceSec = 0.45
): ActiveSpeechRange[] | null {
  const wave = asset?.waveform;
  if (!wave || wave.length < 8) return null;

  const totalDur = Math.max(0.2, asset!.duration);
  const startRatio = Math.max(0, Math.min(0.99, clip.inPoint / totalDur));
  const endRatio = Math.max(startRatio + 0.01, Math.min(1, (clip.inPoint + clip.duration * clip.speed) / totalDur));

  const startIdx = Math.floor(startRatio * wave.length);
  const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * wave.length));
  const slice = wave.slice(startIdx, endIdx);
  if (slice.length < 4) return null;

  const secPerBucket = clip.duration / slice.length;
  const minSilentBuckets = Math.max(2, Math.round(minSilenceSec / secPerBucket));

  const keep: ActiveSpeechRange[] = [];
  let inSound = false;
  let segStart = 0;
  let silentRun = 0;

  for (let i = 0; i < slice.length; i++) {
    const loud = slice[i] >= threshold;
    if (loud) {
      if (!inSound) {
        inSound = true;
        segStart = Math.max(0, i * secPerBucket - 0.06);
      }
      silentRun = 0;
    } else if (inSound) {
      silentRun++;
      if (silentRun >= minSilentBuckets) {
        const segEnd = Math.min(clip.duration, (i - silentRun + 1) * secPerBucket + 0.08);
        if (segEnd - segStart >= 0.25) {
          keep.push({ startOffset: segStart, endOffset: segEnd });
        }
        inSound = false;
        silentRun = 0;
      }
    }
  }

  if (inSound) {
    keep.push({ startOffset: segStart, endOffset: clip.duration });
  }

  if (keep.length === 0) return null;
  return keep;
}
