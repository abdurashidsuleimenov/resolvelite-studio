import type {
  ChromaKeyConfig,
  ColorGrade,
  LutDefinition,
  TransitionType,
  TransformState
} from '../types/project';
import { buildCurvesTextureData } from './curvesMath';

export interface RenderLayerInput {
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  sourceWidth: number;
  sourceHeight: number;
  isFlippedVideo?: boolean;
  fitMode?: 'cover' | 'contain';
  transform: TransformState;
  colorGrade: ColorGrade;
  chromaKey: ChromaKeyConfig;
  lut?: LutDefinition | null;
  transitionInType: TransitionType;
  transitionInProgress: number; // 0..1 (1 = fully visible)
  transitionOutType: TransitionType;
  transitionOutProgress: number; // 0..1 (1 = fully visible)
}

const VERTEX_SHADER = `#version 300 es
precision highp float;

const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);

out vec2 vScreenUv;

void main() {
  vec2 p = POS[gl_VertexID];
  vScreenUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vScreenUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform sampler2D uCurvesTex;
uniform sampler3D uLutTex;
uniform int uHasLut;
uniform float uLutSize;
uniform float uLutIntensity;

uniform vec2 uCanvasSize;
uniform vec2 uSourceSize;
uniform int uFitMode; // 0 cover, 1 contain (for PNG stickers / overlays)
uniform vec2 uTranslate;
uniform float uScale;
uniform float uRotation;
uniform float uOpacity;
uniform vec4 uCrop; // top, right, bottom, left

uniform int uColorEnabled;
uniform vec4 uLift;   // rgb + y
uniform vec4 uGamma;  // rgb + y
uniform vec4 uGain;   // rgb + y
uniform float uExposure;
uniform float uContrast;
uniform float uPivot;
uniform float uHighlights;
uniform float uShadows;
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uVibrance;
uniform float uSharpness;
uniform float uVignette;

uniform int uChromaEnabled;
uniform vec3 uChromaColor;
uniform float uChromaSim;
uniform float uChromaSmooth;
uniform float uChromaSpill;

uniform int uCompareMode; // 0 off, 1 split
uniform float uSplitPos;

// 0 none, 1 fade, 2 dissolve, 3 wipeLeft, 4 zoomIn, 5 zoomOut, 6 whipSlide, 7 glitchFlash
uniform int uTransInType;
uniform float uTransInProg;
uniform int uTransOutType;
uniform float uTransOutProg;

const vec3 LUMA_W = vec3(0.2126, 0.7152, 0.0722);

vec2 rgbToCbCr(vec3 c) {
  float cb = 0.5 - 0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b;
  float cr = 0.5 + 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
  return vec2(cb, cr);
}

vec2 computeSourceUv(vec2 screenUv, float zoomMul, vec2 slideOff) {
  float canvasAspect = uCanvasSize.x / max(1.0, uCanvasSize.y);
  float sourceAspect = uSourceSize.x / max(1.0, uSourceSize.y);

  vec2 p = screenUv - 0.5 + slideOff;
  p -= vec2(uTranslate.x, -uTranslate.y);
  p.x *= canvasAspect;

  float c = cos(-uRotation);
  float s = sin(-uRotation);
  p = mat2(c, -s, s, c) * p;

  float effScale = max(0.05, uScale * zoomMul);
  p /= effScale;

  vec2 fit = vec2(1.0);
  if (uFitMode == 1) {
    // Contain-fit so PNG stickers and overlays are never cropped
    if (sourceAspect > canvasAspect) {
      fit.x = canvasAspect;
      fit.y = canvasAspect / sourceAspect;
    } else {
      fit.x = sourceAspect;
      fit.y = 1.0;
    }
  } else {
    if (sourceAspect > canvasAspect) {
      fit.x = sourceAspect;
      fit.y = 1.0;
    } else {
      fit.x = canvasAspect;
      fit.y = canvasAspect / sourceAspect;
    }
  }

  vec2 uv = p / fit + 0.5;
  uv.y = 1.0 - uv.y;
  return uv;
}

vec3 applyColorGrade(vec3 src, vec2 uv) {
  vec3 c = max(src, vec3(0.0));

  if (uSharpness > 0.005) {
    vec2 texel = 1.0 / max(vec2(1.0), uSourceSize);
    vec3 blur = (
      texture(uTexture, uv + vec2( texel.x, 0.0)).rgb +
      texture(uTexture, uv + vec2(-texel.x, 0.0)).rgb +
      texture(uTexture, uv + vec2(0.0,  texel.y)).rgb +
      texture(uTexture, uv + vec2(0.0, -texel.y)).rgb
    ) * 0.25;
    c = clamp(c + (c - blur) * (uSharpness * 1.4), 0.0, 1.0);
  }

  c *= exp2(uExposure);

  c.r *= 1.0 + uTemperature * 0.22;
  c.b *= 1.0 - uTemperature * 0.22;
  c.g *= 1.0 - uTint * 0.16;
  c.r *= 1.0 + uTint * 0.06;
  c.b *= 1.0 + uTint * 0.06;
  c = max(c, vec3(0.0));

  c = (c - uPivot) * uContrast + uPivot;

  float luma = dot(clamp(c, 0.0, 1.0), LUMA_W);
  float shadowMask = pow(1.0 - luma, 2.0);
  float hiMask = pow(luma, 2.0);
  c += uShadows * 0.35 * shadowMask;
  c += uHighlights * 0.35 * hiMask;

  vec3 liftOff = (uLift.rgb + uLift.w) * 0.32;
  vec3 gainMul = max(vec3(0.05), vec3(1.0) + (uGain.rgb + uGain.w) * 0.65);
  vec3 gammaExp = 1.0 / max(vec3(0.18), vec3(1.0) + (uGamma.rgb + uGamma.w) * 0.72);
  c = gainMul * (c + liftOff * (1.0 - clamp(c, 0.0, 1.0)));
  c = pow(max(c, vec3(0.0)), gammaExp);

  luma = dot(c, LUMA_W);
  c = mix(vec3(luma), c, uSaturation);
  if (abs(uVibrance) > 0.005) {
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float sat = maxC - minC;
    float vibBoost = 1.0 + uVibrance * (1.0 - sat) * 0.85;
    float l2 = dot(c, LUMA_W);
    c = mix(vec3(l2), c, vibBoost);
  }

  c = clamp(c, 0.0, 1.0);

  c.r = texture(uCurvesTex, vec2(c.r, 0.5)).r;
  c.g = texture(uCurvesTex, vec2(c.g, 0.5)).g;
  c.b = texture(uCurvesTex, vec2(c.b, 0.5)).b;
  c.r = texture(uCurvesTex, vec2(c.r, 0.5)).a;
  c.g = texture(uCurvesTex, vec2(c.g, 0.5)).a;
  c.b = texture(uCurvesTex, vec2(c.b, 0.5)).a;

  if (uHasLut == 1 && uLutIntensity > 0.001) {
    float scale = (uLutSize - 1.0) / uLutSize;
    float offset = 0.5 / uLutSize;
    vec3 lutCoord = clamp(c, 0.0, 1.0) * scale + offset;
    vec3 lutColor = texture(uLutTex, lutCoord).rgb;
    c = mix(c, lutColor, uLutIntensity);
  }

  if (uVignette > 0.005) {
    vec2 vigUv = vScreenUv - 0.5;
    float d = length(vigUv * vec2(1.15, 1.05));
    float v = smoothstep(0.32, 0.92, d);
    c *= 1.0 - v * uVignette * 0.82;
  }

  return clamp(c, 0.0, 1.0);
}

void main() {
  float transAlpha = 1.0;
  float zoomMul = 1.0;
  vec2 slideOff = vec2(0.0);
  float glitchAmount = 0.0;

  // Transition In
  if (uTransInType == 1 || uTransInType == 2) {
    transAlpha *= uTransInProg;
  } else if (uTransInType == 3) {
    if (vScreenUv.x > uTransInProg) discard;
  } else if (uTransInType == 4) {
    zoomMul *= mix(1.28, 1.0, uTransInProg);
    transAlpha *= smoothstep(0.0, 0.45, uTransInProg);
  } else if (uTransInType == 5) {
    zoomMul *= mix(0.76, 1.0, uTransInProg);
    transAlpha *= smoothstep(0.0, 0.45, uTransInProg);
  } else if (uTransInType == 6) {
    float s = 1.0 - pow(1.0 - uTransInProg, 3.0);
    slideOff.x += (1.0 - s) * 0.95;
    transAlpha *= smoothstep(0.0, 0.25, uTransInProg);
  } else if (uTransInType == 7) {
    glitchAmount = max(glitchAmount, 1.0 - uTransInProg);
    transAlpha *= smoothstep(0.0, 0.35, uTransInProg);
  }

  // Transition Out
  if (uTransOutType == 1 || uTransOutType == 2) {
    transAlpha *= uTransOutProg;
  } else if (uTransOutType == 3) {
    if (vScreenUv.x < (1.0 - uTransOutProg)) discard;
  } else if (uTransOutType == 4) {
    zoomMul *= mix(1.22, 1.0, uTransOutProg);
    transAlpha *= smoothstep(0.0, 0.45, uTransOutProg);
  } else if (uTransOutType == 5) {
    zoomMul *= mix(0.78, 1.0, uTransOutProg);
    transAlpha *= smoothstep(0.0, 0.45, uTransOutProg);
  } else if (uTransOutType == 6) {
    float s = 1.0 - pow(1.0 - uTransOutProg, 3.0);
    slideOff.x -= (1.0 - s) * 0.95;
    transAlpha *= smoothstep(0.0, 0.25, uTransOutProg);
  } else if (uTransOutType == 7) {
    glitchAmount = max(glitchAmount, 1.0 - uTransOutProg);
    transAlpha *= smoothstep(0.0, 0.35, uTransOutProg);
  }

  vec2 uv = computeSourceUv(vScreenUv, zoomMul, slideOff);

  if (
    uv.x < uCrop.w || uv.x > (1.0 - uCrop.y) ||
    uv.y < uCrop.x || uv.y > (1.0 - uCrop.z)
  ) {
    discard;
  }

  vec4 raw = texture(uTexture, uv);
  vec3 color = raw.rgb;
  float chromaAlpha = 1.0;

  if (glitchAmount > 0.01) {
    float shift = glitchAmount * 0.032 * sin(vScreenUv.y * 42.0 + glitchAmount * 14.0);
    float rCh = texture(uTexture, clamp(uv + vec2(shift, 0.0), 0.0, 1.0)).r;
    float bCh = texture(uTexture, clamp(uv - vec2(shift, 0.0), 0.0, 1.0)).b;
    color = vec3(rCh, color.g, bCh) + glitchAmount * 0.14;
  }

  // GPU YCbCr Chroma Key + Spill Suppression
  if (uChromaEnabled == 1) {
    vec2 keyCbCr = rgbToCbCr(uChromaColor);
    vec2 pixCbCr = rgbToCbCr(color);
    float chromaDist = distance(pixCbCr, keyCbCr);
    float baseMask = chromaDist - uChromaSim * 0.45;
    chromaAlpha = smoothstep(0.0, max(0.01, uChromaSmooth * 0.35), baseMask);

    // Suppress color spill on subject edges
    float spillVal = 1.0 - smoothstep(0.0, max(0.02, (uChromaSim + uChromaSmooth) * 0.55), baseMask);
    if (spillVal > 0.01 && uChromaSpill > 0.01) {
      float gray = dot(color, LUMA_W);
      color = mix(color, vec3(gray), spillVal * uChromaSpill * 0.78);
    }
  }

  bool showOriginal = (uCompareMode == 1 && vScreenUv.x < uSplitPos);
  if (uColorEnabled == 1 && !showOriginal) {
    color = applyColorGrade(color, uv);
  }

  float a = raw.a * uOpacity * transAlpha * chromaAlpha;
  if (a <= 0.004) discard;
  fragColor = vec4(color, a);
}
`;

function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full || '00d15b', 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function transitionToInt(t: TransitionType): number {
  switch (t) {
    case 'fade': return 1;
    case 'dissolve': return 2;
    case 'wipeLeft': return 3;
    case 'zoomIn': return 4;
    case 'zoomOut': return 5;
    case 'whipSlide': return 6;
    case 'glitchFlash': return 7;
    default: return 0;
  }
}

export class WebGLVideoRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private videoTex: WebGLTexture | null = null;
  private curvesTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private currentLutKey = '';
  private currentCurvesKey = '';
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  public isWebGL2Ready = false;
  public lastError: string | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.init();
  }

  private init(): void {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: true,
        powerPreference: 'default'
      });
      if (!gl) {
        this.lastError = 'WebGL2 не поддерживается этим браузером';
        return;
      }
      this.gl = gl;

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      const program = gl.createProgram();
      if (!program) throw new Error('Failed to create WebGL program');
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) || 'Program link failed');
      }
      this.program = program;
      this.vao = gl.createVertexArray();

      const names = [
        'uTexture', 'uCurvesTex', 'uLutTex', 'uHasLut', 'uLutSize', 'uLutIntensity',
        'uCanvasSize', 'uSourceSize', 'uFitMode', 'uTranslate', 'uScale', 'uRotation', 'uOpacity', 'uCrop',
        'uColorEnabled', 'uLift', 'uGamma', 'uGain', 'uExposure', 'uContrast', 'uPivot',
        'uHighlights', 'uShadows', 'uTemperature', 'uTint', 'uSaturation', 'uVibrance',
        'uSharpness', 'uVignette',
        'uChromaEnabled', 'uChromaColor', 'uChromaSim', 'uChromaSmooth', 'uChromaSpill',
        'uCompareMode', 'uSplitPos',
        'uTransInType', 'uTransInProg', 'uTransOutType', 'uTransOutProg'
      ];
      for (const n of names) {
        this.uniforms[n] = gl.getUniformLocation(program, n);
      }

      this.videoTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.curvesTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.lutTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      const identity = new Uint8Array([
        0, 0, 0, 255, 255, 0, 0, 255,
        0, 255, 0, 255, 255, 255, 0, 255,
        0, 0, 255, 255, 255, 0, 255, 255,
        0, 255, 255, 255, 255, 255, 255, 255
      ]);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, identity);

      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      this.isWebGL2Ready = true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.isWebGL2Ready = false;
    }
  }

  public setSize(width: number, height: number): void {
    const w = Math.max(16, Math.round(width));
    const h = Math.max(16, Math.round(height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  public renderFrame(
    layers: RenderLayerInput[],
    options: { compareMode: boolean; splitPos: number; globalBypass: boolean }
  ): void {
    const gl = this.gl;
    if (!gl || !this.program || !this.vao || !this.isWebGL2Ready) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.035, 0.04, 0.052, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (layers.length === 0) return;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform1i(this.uniforms.uTexture, 0);
    gl.uniform1i(this.uniforms.uCurvesTex, 1);
    gl.uniform1i(this.uniforms.uLutTex, 2);
    gl.uniform2f(this.uniforms.uCanvasSize, w, h);
    gl.uniform1i(this.uniforms.uCompareMode, options.compareMode ? 1 : 0);
    gl.uniform1f(this.uniforms.uSplitPos, options.splitPos);

    for (const layer of layers) {
      const src = layer.source;
      if (src instanceof HTMLVideoElement && (src.readyState < 2 || src.videoWidth === 0)) {
        continue;
      }
      if (src instanceof HTMLImageElement && (!src.complete || src.naturalWidth === 0)) {
        continue;
      }
      if (layer.sourceWidth <= 0 || layer.sourceHeight <= 0) continue;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);

      const g = layer.colorGrade;
      const curvesKey = JSON.stringify(g.curves);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.curvesTex);
      if (curvesKey !== this.currentCurvesKey) {
        const curveData = buildCurvesTextureData(g.curves);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveData);
        this.currentCurvesKey = curvesKey;
      }

      const lut = layer.lut;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      if (lut) {
        const lutKey = `${lut.id}:${lut.size}`;
        if (lutKey !== this.currentLutKey) {
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage3D(
            gl.TEXTURE_3D,
            0,
            gl.RGBA8,
            lut.size,
            lut.size,
            lut.size,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            lut.data
          );
          this.currentLutKey = lutKey;
        }
        gl.uniform1i(this.uniforms.uHasLut, 1);
        gl.uniform1f(this.uniforms.uLutSize, lut.size);
        gl.uniform1f(this.uniforms.uLutIntensity, g.lutIntensity);
      } else {
        gl.uniform1i(this.uniforms.uHasLut, 0);
        gl.uniform1f(this.uniforms.uLutSize, 2);
        gl.uniform1f(this.uniforms.uLutIntensity, 0);
      }

      const tf = layer.transform;
      gl.uniform2f(this.uniforms.uSourceSize, layer.sourceWidth, layer.sourceHeight);
      gl.uniform1i(this.uniforms.uFitMode, layer.fitMode === 'contain' ? 1 : 0);
      gl.uniform2f(this.uniforms.uTranslate, tf.x * 0.5, tf.y * 0.5);
      gl.uniform1f(this.uniforms.uScale, tf.scale);
      gl.uniform1f(this.uniforms.uRotation, (tf.rotation * Math.PI) / 180);
      gl.uniform1f(this.uniforms.uOpacity, tf.opacity);
      gl.uniform4f(this.uniforms.uCrop, tf.cropTop, tf.cropRight, tf.cropBottom, tf.cropLeft);

      gl.uniform1i(this.uniforms.uColorEnabled, g.enabled && !options.globalBypass ? 1 : 0);
      gl.uniform4f(this.uniforms.uLift, g.lift.r, g.lift.g, g.lift.b, g.lift.y);
      gl.uniform4f(this.uniforms.uGamma, g.gamma.r, g.gamma.g, g.gamma.b, g.gamma.y);
      gl.uniform4f(this.uniforms.uGain, g.gain.r, g.gain.g, g.gain.b, g.gain.y);
      gl.uniform1f(this.uniforms.uExposure, g.exposure);
      gl.uniform1f(this.uniforms.uContrast, g.contrast);
      gl.uniform1f(this.uniforms.uPivot, g.pivot);
      gl.uniform1f(this.uniforms.uHighlights, g.highlights);
      gl.uniform1f(this.uniforms.uShadows, g.shadows);
      gl.uniform1f(this.uniforms.uTemperature, g.temperature);
      gl.uniform1f(this.uniforms.uTint, g.tint);
      gl.uniform1f(this.uniforms.uSaturation, g.saturation);
      gl.uniform1f(this.uniforms.uVibrance, g.vibrance);
      gl.uniform1f(this.uniforms.uSharpness, g.sharpness);
      gl.uniform1f(this.uniforms.uVignette, g.vignette);

      const ck = layer.chromaKey;
      const [kr, kg, kb] = hexToRgbNorm(ck.keyColor);
      gl.uniform1i(this.uniforms.uChromaEnabled, ck.enabled ? 1 : 0);
      gl.uniform3f(this.uniforms.uChromaColor, kr, kg, kb);
      gl.uniform1f(this.uniforms.uChromaSim, ck.similarity);
      gl.uniform1f(this.uniforms.uChromaSmooth, ck.smoothness);
      gl.uniform1f(this.uniforms.uChromaSpill, ck.spillSuppression);

      gl.uniform1i(this.uniforms.uTransInType, transitionToInt(layer.transitionInType));
      gl.uniform1f(this.uniforms.uTransInProg, layer.transitionInProgress);
      gl.uniform1i(this.uniforms.uTransOutType, transitionToInt(layer.transitionOutType));
      gl.uniform1f(this.uniforms.uTransOutProg, layer.transitionOutProgress);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  public dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.videoTex) gl.deleteTexture(this.videoTex);
    if (this.curvesTex) gl.deleteTexture(this.curvesTex);
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    this.isWebGL2Ready = false;
  }
}
