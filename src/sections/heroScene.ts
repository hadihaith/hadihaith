import doomMaskUrl from '../media/doom-mask.svg'
import doomWireUrl from '../media/doom-mask-wire.svg'
import { CAP_30, CAP_60, isScrolling } from '../engine/ticker'

/**
 * The hero scene: one full-screen fragment shader on WebGL2, driven by the
 * mask and cloak drawing (`uArt`) and a single-stroke engraving of it
 * (`uWire`).
 *
 * At rest the mask is steel, lit by a torch that follows the cursor (or
 * wanders on its own where there is none), in front of a slowly turning
 * engraved sigil. The cursor's recent path, and the ring a click sends out,
 * show the arcane layer underneath: every seam of the armour burning emerald.
 * The eyes look at the cursor.
 */

export type TierName = 'mobile' | 'tablet' | 'desktop'
export interface SceneTier {
  name: TierName
  coarsePointer: boolean
  reducedMotion: boolean
  maxDpr: number
  frameInterval: number
  pointerEnabled: boolean
  reveal: boolean
  freeze: boolean
}

export const getSceneTier = (): SceneTier => {
  const coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches
  const width = window.innerWidth
  const name: TierName = width < 768 || (coarse && width < 1024) ? 'mobile' : coarse || width < 1280 ? 'tablet' : 'desktop'
  const mobile = name === 'mobile'
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return {
    name,
    coarsePointer: coarse,
    reducedMotion,
    maxDpr: mobile ? 1 : name === 'tablet' ? 1.15 : 1.25,
    frameInterval: mobile ? CAP_30 : CAP_60,
    pointerEnabled: !mobile && !coarse && !reducedMotion,
    reveal: !mobile,
    freeze: reducedMotion,
  }
}

export const PARAMS = {
  subjectScale: 1.24,
  subjectY: -0.01,
  subjectParallax: 0.02,
  riseDistance: 110,
  riseDuration: 2,
  relight: 0.62,
  ambient: 0.3,
  key: 0.86,
  trailRadius: 0.46,
  trailIdleScale: 0.28,
  trailTaper: 1.9,
  trailTaperIdle: 1.6,
  trailTaperFast: 1.25,
  trailLength: 0.64,
  revealThreshold: 0.08,
  revealEdge: 0.005,
  revealWarp: 1.29,
  revealWarpScale: 2.9,
  revealSpeed: 1.25,
  pointerLerp: 0.17,
  pacePeak: 0.029,
  paceAttack: 0.09,
  paceRelease: 0.205,
  paceThreshold: 0.06,
  paceRamp: 0.15,
  introDuration: 3,
  burnStart: 0.26,
  burnSoftness: 0.03,
  burnGlow: 3.4,
}
export type SceneParams = typeof PARAMS

/** How long a click's ring lives. */
const PULSE_SECONDS = 1.5

/** Where the torch rests when there is no cursor. y down. */
const STATIC_POSE = { x: -0.12, y: -0.22 }

/** The hooded mask's extent in its own units (square 1.32 × 1.32 box). */
export const SUBJECT_TOP = 0.72
export const SUBJECT_BOTTOM = -0.60
const SUBJECT_SPAN = SUBJECT_TOP - SUBJECT_BOTTOM
const ART_SIZE = 1024

const TRAIL_SAMPLES = 32

const vertex = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1e-6)))
  return t * t * (3 - 2 * t)
}

const fragment = (samples: number) => `#version 300 es
precision highp float;
out vec4 outColor;
#define SAMPLES ${samples}
uniform vec2 uInvRes;
uniform float uAspect, uPx;
uniform float uTime, uWarpTime;
uniform vec4 uTrailPts[SAMPLES];
uniform int uTrailSegs;
uniform float uTrailGate;
uniform vec2 uTrailMin, uTrailMax;
uniform float uWarp, uWarpScale, uThreshold, uEdge;
uniform float uIntro, uBurnFront, uBurnSoft, uBurnGlow;
uniform vec3 uCenter;
uniform vec2 uShadowOff;
uniform vec3 uLightDir, uHalfDir;
uniform vec2 uLight, uGaze;
uniform float uRelight, uAmbient, uKey;
uniform float uEye;
uniform vec3 uPulse;
uniform sampler2D uArt, uWire;
uniform vec2 uArtSize;
uniform float uLodBias;
uniform vec3 uBg, uAccent, uGold, uDark;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.6 + vnoise(p * 2.1 + 7.0) * 0.3 + vnoise(p * 4.3 + 3.0) * 0.1; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

float segDistSq(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  vec2 d = pa - ba * h;
  return dot(d, d);
}

/* The cursor's recent path as a liquid-edged mask. */
float revealTrail(vec2 ndc, vec2 bounded) {
  if (uTrailGate <= 0.0) return 0.0;
  if (any(lessThan(bounded, uTrailMin)) || any(greaterThan(bounded, uTrailMax))) return 0.0;
  vec2 nuv = ndc * 0.5 + 0.5;
  float nx = fbm(nuv * uWarpScale * 3.0 + vec2(uWarpTime * 0.07, uWarpTime * 0.05) * 6.0);
  float ny = fbm(nuv * uWarpScale * 4.2 - vec2(uWarpTime * 0.06, uWarpTime * 0.09) * 6.0);
  vec2 point = bounded + (vec2(nx, ny) - 0.5) * uWarp * 0.22;
  float ceiling = uThreshold + uEdge;
  float trail = 0.0;
  for (int i = 0; i < SAMPLES - 1; i++) {
    if (i >= uTrailSegs) break;
    vec4 segA = uTrailPts[i];
    float w = segA.z;
    if (w <= trail) break;
    float r = segA.w;
    float d2 = segDistSq(point, segA.xy, uTrailPts[i + 1].xy);
    if (d2 < r * r) {
      trail = max(trail, w * smoothstep(r, r * 0.35, sqrt(d2)));
      if (trail >= ceiling) break;
    }
  }
  return smoothstep(uThreshold - uEdge, uThreshold + uEdge, trail) * uTrailGate;
}

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

/* The cloak clasp's eight-point sunburst, engraved large behind the head. */
float sigil(vec2 p, float aa) {
  #define LINE(d) (1.0 - smoothstep(0.0, aa, abs(d)))
  float r = length(p);
  if (r > 0.80) return 0.0;
  float v = LINE(r - 0.775) * 0.9 + LINE(r - 0.695) * 0.5 + LINE(r - 0.60) * 0.35;
  vec2 q = rot(uTime * 0.018) * p;
  float seg = (atan(q.y, q.x) / 6.2831853 + 0.5) * 72.0;
  float nearest = floor(seg + 0.5);
  float tick = LINE((seg - nearest) / 72.0 * 6.2831853 * r);
  float major = mod(nearest, 9.0) < 0.5 ? 1.0 : 0.0;
  v += tick * step(mix(0.725, 0.695, major), r) * step(r, mix(0.75, 0.775, major)) * mix(0.55, 1.0, major);
  vec2 u = rot(-uTime * 0.026) * p;
  v += LINE(max(abs(u.x), abs(u.y)) - 0.425) * 0.45;
  vec2 w = rot(0.7853982) * u;
  v += LINE(max(abs(w.x), abs(w.y)) - 0.425) * 0.45;
  float fold = mod(atan(u.y, u.x) + 0.3926991, 0.7853982) - 0.3926991;
  vec2 b = r * vec2(cos(fold), sin(fold));
  if (b.x < 0.69) v += (LINE(abs(b.y) - 0.075 * (1.0 - b.x / 0.69)) * 0.8 + LINE(b.y) * 0.3);
  return v;
}

void main() {
  vec2 ndc = gl_FragCoord.xy * uInvRes * 2.0 - 1.0;
  vec2 pt = vec2(ndc.x * uAspect, ndc.y);
  float t = uTime;

  // Subject space mapped into the 1.32 × 1.32 illustrated square.
  vec2 s = (pt - uCenter.xy) / uCenter.z;
  vec2 uv = vec2(s.x / ${SUBJECT_SPAN.toFixed(3)} + 0.5, (s.y - (${SUBJECT_BOTTOM.toFixed(3)})) / ${SUBJECT_SPAN.toFixed(3)});
  bool inUv = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
  // Measured out here, not inside the branches below: a plain texture() there has undefined
  // derivatives along the square's edge, reads the blurriest mip and draws the square's outline.
  vec2 uvx = dFdx(uv), uvy = dFdy(uv);
  vec4 tex = vec4(0.0);
  float inside = 0.0;
  if (inUv) {
    tex = textureGrad(uArt, uv, uvx, uvy);
    inside = smoothstep(0.02, 0.92, tex.a);
  }

  // Where the arcane layer shows: the cursor's trail, and the ring a click sends out.
  float trail = uTrailGate > 0.0 ? revealTrail(ndc, pt) : 0.0;
  float ring = 0.0;
  if (uPulse.z >= 0.0) {
    float life = 1.0 - uPulse.z / ${PULSE_SECONDS.toFixed(2)};
    float d = length(pt - uPulse.xy) - uPulse.z * 2.1;
    ring = exp(-d * d * 190.0) * life * life;
    trail = max(trail, smoothstep(0.1, 0.5, exp(-d * d * 34.0) * life));
  }
  float rim = 4.0 * trail * (1.0 - trail);

  // Eyes, from the drawing's own geometry: x mirrored about the nose, the slant taken out.
  vec2 art = vec2(uv.x, 1.0 - uv.y) * 1024.0;
  float lead = art.x < 512.0 ? 1.0 : -1.0;
  vec2 e = vec2(512.0 - abs(art.x - 512.0), art.y) - vec2(410.0, 436.0);
  e = vec2(e.x * 0.978 + e.y * 0.208, e.y * 0.978 - e.x * 0.208);
  vec2 eb = e / vec2(92.0, 44.0);
  float bloom = exp(-dot(eb, eb) * 1.5);

  // ---------- The hall behind: backlight, rays, the engraved sigil ----------
  vec3 color = vec3(0.0);
  if (inside < 0.999) {
    vec2 c = s - vec2(0.0, 0.10);
    float r2 = dot(c, c);
    float glow = exp(-r2 * 1.9);
    color = mix(uDark * 0.85, uBg, 0.22 + 0.95 * glow);
    float a = atan(c.x, c.y);
    float rays = 0.5 + 0.5 * sin(a * 9.0 + t * 0.13) * sin(a * 5.0 - t * 0.09) + 0.25 * sin(a * 23.0 + t * 0.07);
    color += uAccent * glow * (0.045 + 0.075 * max(rays, 0.0));
    float torch = exp(-dot(pt - uLight, pt - uLight) * 2.6);
    float aa = 1.5 * uPx / uCenter.z;
    float lines = sigil(c, aa) * smoothstep(0.0, 0.5, uIntro);
    color += mix(uGold, uAccent, trail) * lines * (0.13 + 0.34 * torch + 0.65 * trail);
    color += uAccent * (trail * 0.045 + rim * 0.16);

    // The mask's shadow, thrown away from the torch.
    vec2 suv = uv - uShadowOff;
    if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
      vec2 edge = smoothstep(vec2(0.0), vec2(0.1), suv) * smoothstep(vec2(1.0), vec2(0.9), suv);
      float sh = textureLod(uArt, suv, 4.4 + uLodBias).a * edge.x * edge.y;
      color *= 1.0 - 0.62 * sh;
    }
  }

  // ---------- The mask ----------
  if (inside > 0.001) {
    vec2 ts = 1.6 / uArtSize;
    vec4 tL = textureGrad(uArt, uv - vec2(ts.x, 0.0), uvx, uvy);
    vec4 tR = textureGrad(uArt, uv + vec2(ts.x, 0.0), uvx, uvy);
    vec4 tD = textureGrad(uArt, uv - vec2(0.0, ts.y), uvx, uvy);
    vec4 tU = textureGrad(uArt, uv + vec2(0.0, ts.y), uvx, uvy);
    vec2 g = vec2(luma(tR.rgb) * tR.a - luma(tL.rgb) * tL.a, luma(tU.rgb) * tU.a - luma(tD.rgb) * tD.a) * 4.0;
    vec3 n = normalize(vec3(-g * 2.6, 1.0));

    float eye = smoothstep(1.3, 1.0, length(e / vec2(68.0, 20.0))) * smoothstep(0.66, 0.92, tex.g);
    float gold = smoothstep(0.10, 0.26, tex.r - tex.b);

    // Forged steel under a moving torch, with a brushed grain and an emerald backlight on the cowl's edge.
    vec2 ld = pt - uLight;
    float key = exp(-dot(ld, ld) * 1.9);
    float diff = max(dot(n, uLightDir), 0.0) - 0.65;
    float spec = pow(max(dot(n, uHalfDir), 0.0), 22.0);
    float grain = vnoise(vec2(art.x * 0.9 + art.y * 0.25, art.y * 0.035)) - 0.5;
    float steel = smoothstep(0.22, 0.5, luma(tex.rgb)) * (1.0 - gold);
    vec3 solid = tex.rgb * (uAmbient + uKey * key) * (1.0 + diff * uRelight);
    solid *= 1.0 + grain * 0.16 * steel;
    solid += vec3(0.86, 0.96, 0.90) * spec * key * (0.10 + 0.22 * gold + 0.14 * steel) * uRelight;
    float back = 1.0 - textureLod(uArt, uv, 4.6 + uLodBias).a;
    solid += uAccent * smoothstep(0.12, 0.62, back) * 0.34;

    // The arcane state: near-black iron, every seam burning.
    vec4 wire = textureGrad(uWire, uv, uvx, uvy);
    float halo = textureLod(uWire, uv, 2.6 + uLodBias).a;
    float flow = 0.62 + 0.38 * sin(art.y * 0.045 + fbm(art * 0.008) * 9.0 - t * 2.4);
    float wireGold = smoothstep(0.08, 0.22, wire.r - wire.b) * wire.a;
    vec3 arcane = tex.rgb * 0.07 + uDark * 0.5;
    arcane += mix(mix(uAccent, vec3(0.86, 1.0, 0.92), 0.35 * flow), uGold, wireGold) * wire.a * (0.55 + 0.6 * flow);
    arcane += uAccent * halo * 0.5 * flow;

    float forged = 1.0;
    float burn = 0.0;
    if (uIntro < 1.0) {
      float height = 1.0 - (ndc.y * 0.5 + 0.5);
      float raw = smoothstep(uBurnFront - uBurnSoft, uBurnFront + uBurnSoft, mix(height, fbm(ndc * 3.5 + 11.0), 0.4));
      forged = 1.0 - raw;
      burn = 4.0 * raw * (1.0 - raw);
      arcane *= smoothstep(0.0, 0.3, uIntro);
    }
    vec3 face = mix(arcane, solid, forged * (1.0 - trail));
    face += uAccent * (burn * uBurnGlow * 0.34 + rim * 0.5);

    // Eyes: the light spills on the steel, and the hot core looks at the cursor.
    float look = (lead * e.x - uGaze.x * 36.0) / 27.0;
    float core = exp(-look * look);
    face += uAccent * bloom * (0.10 + 0.22 * uEye);
    face = mix(face, mix(uAccent, vec3(0.95, 1.0, 0.97), 0.18 + 0.82 * core) * (0.72 + 0.28 * uEye), eye);
    color = mix(color, face, inside);
  }
  color += uAccent * ring * 0.55;

  // A flare across the eyes when something wakes them.
  if (uEye > 1.02) {
    float streak = exp(-abs(art.y - 437.0) * 0.11) * exp(-abs(abs(art.x - 512.0) - 102.0) * 0.0075);
    color += uAccent * streak * (uEye - 1.0) * 0.55;
  }

  // ---------- In front: mist over the cloak's hem, and embers ----------
  float low = ndc.y;
  if (low < 0.1) {
    float f = fbm(vec2(pt.x * 1.25 + t * 0.045, pt.y * 1.9 - t * 0.06));
    float m = smoothstep(-0.30, -0.86, low + (f - 0.5) * 0.7);
    color = mix(color, uDark * 0.8 + uBg * f * 0.9 + uAccent * f * f * 0.06, m * 0.97);
  }
  for (int i = 0; i < 2; i++) {
    float k = float(i);
    vec2 cells = vec2(4.6, 2.9) * (1.0 + k * 0.7);
    vec2 g = pt * cells;
    g.y -= t * (0.20 + 0.13 * k);
    g.x += sin(g.y * 0.8 + k * 3.0) * 0.28;
    vec2 id = floor(g);
    float h = hash(id + k * 19.0);
    if (h > 0.74) {
      vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.6 + 0.2;
      vec2 d = (fract(g) - o) / cells;
      float size = 0.0016 + 0.0018 * hash(id + 5.3);
      float d2 = dot(d, d);
      float spark = exp(-d2 / (size * size)) + exp(-d2 / (size * size * 22.0)) * 0.22;
      float life = (0.55 + 0.45 * sin(t * 2.6 + h * 60.0)) * smoothstep(0.95, -0.5, low);
      color += mix(uAccent, uGold, step(0.93, h)) * spark * life * 0.9;
    }
  }

  vec2 v = ndc * vec2(0.72, 0.62);
  color *= 1.0 - 0.5 * smoothstep(0.25, 1.0, dot(v, v));
  // Dither: these greens band badly without it.
  color += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 170.0;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`

export class HeroScene {
  private gl: WebGL2RenderingContext
  private program: WebGLProgram
  private uniforms = new Map<string, WebGLUniformLocation | null>()
  private artTexture: WebGLTexture | null = null
  private wireTexture: WebGLTexture | null = null
  private artImg: HTMLImageElement | null = null
  private wireImg: HTMLImageElement | null = null
  private artReady = false
  private wireReady = false
  private readonly samples = TRAIL_SAMPLES
  private readonly artSize: number
  private trail: Float32Array
  private trailPts: Float32Array
  private boost = 0
  private boostTarget = 0
  private pulse = { x: 0, y: 0, at: -1 }
  private clock = 0
  private trailCollapsed = true
  private params: SceneParams = { ...PARAMS }
  private pointer = { ...STATIC_POSE }
  private smoothed = { ...STATIC_POSE }
  private lastSmoothed = { ...STATIC_POSE }
  private pointerSeen = false
  private pace = 0
  private startTime: number | null = null
  private readyAt: number | null = null
  private intro = 0
  private riseStarted = false
  private riseAt: number | null = null
  private width = 1
  private height = 1
  private settled = false
  private disposed = false
  tier: SceneTier
  ready = false
  onReady: (() => void) | null = null
  onError: ((e: Error) => void) | null = null
  private shaders: WebGLShader[] = []
  private buffer: WebGLBuffer | null = null
  private staticDirty = true
  private trailDirty = true
  private pointerMoving = false
  private pointerTimer = 0
  private linked = false
  /** Subject placement in NDC: centre (x, y) and scale. */
  private fit = { x: 0, y: PARAMS.subjectY, scale: PARAMS.subjectScale }
  private colours: Record<string, [number, number, number]>

  constructor(private canvas: HTMLCanvasElement) {
    this.tier = getSceneTier()
    this.artSize = this.tier.name === 'mobile' ? 512 : ART_SIZE
    this.trail = new Float32Array(this.samples * 2)
    this.trailPts = new Float32Array(this.samples * 4)
    for (let i = 0; i < this.samples; i++) {
      this.trail[i * 2] = STATIC_POSE.x
      this.trail[i * 2 + 1] = -STATIC_POSE.y
    }
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, stencil: false, depth: false })
    if (!gl) throw new Error('WebGL2 unavailable')
    this.gl = gl
    const root = getComputedStyle(document.documentElement)
    const hex = (name: string): [number, number, number] => {
      const v = root.getPropertyValue(name).trim().replace('#', '')
      const n = parseInt(v.length === 3 ? [...v].map((c) => c + c).join('') : v, 16)
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
    }
    this.colours = {
      uBg: hex('--raw-doom-cloak'),
      uAccent: hex('--raw-doom-emerald'),
      uGold: hex('--raw-doom-gold'),
      uDark: hex('--raw-doom-obsidian'),
    }
    this.program = this.startProgram()
    if (!this.tier.pointerEnabled) this.parkPointer()
    this.loadArtwork()
    this.whenLinked(() => this.tryReady())
  }

  private uploadSvgTexture(src: string, unit: number, onLoaded: (tex: WebGLTexture) => void, label: string): HTMLImageElement {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (this.disposed) return
      const size = this.artSize
      const offscreen = document.createElement('canvas')
      offscreen.width = size
      offscreen.height = size
      const ctx = offscreen.getContext('2d')
      if (!ctx) {
        this.onError?.(new Error('2D context unavailable for SVG rasterization'))
        return
      }
      ctx.clearRect(0, 0, size, size)
      ctx.drawImage(img, 0, 0, size, size)

      const gl = this.gl
      const tex = gl.createTexture()
      if (!tex) {
        offscreen.width = 0
        offscreen.height = 0
        this.onError?.(new Error(`WebGL texture allocation failed (${label})`))
        return
      }
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, offscreen)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      // Release temporary rasterization backing store immediately after GPU upload.
      offscreen.width = 0
      offscreen.height = 0
      onLoaded(tex)
    }
    img.onerror = () => {
      if (!this.disposed) this.onError?.(new Error(`Failed to load ${label}`))
    }
    img.src = src
    return img
  }

  private loadArtwork() {
    this.artImg = this.uploadSvgTexture(doomMaskUrl, 0, (tex) => {
      this.artTexture = tex
      this.artImg = null
      this.artReady = true
      this.staticDirty = true
      this.tryReady()
    }, 'doom-mask.svg')
    this.wireImg = this.uploadSvgTexture(doomWireUrl, 1, (tex) => {
      this.wireTexture = tex
      this.wireImg = null
      this.wireReady = true
      this.staticDirty = true
      this.tryReady()
    }, 'doom-mask-wire.svg')
  }

  private tryReady() {
    if (this.disposed || this.ready || !this.linked || !this.artReady || !this.wireReady) return
    this.render(0)
    this.ready = true
    this.onReady?.()
  }

  private startProgram() {
    const gl = this.gl
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      return sh
    }
    const program = gl.createProgram()!
    const vs = compile(gl.VERTEX_SHADER, vertex)
    const fs = compile(gl.FRAGMENT_SHADER, fragment(this.samples))
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    this.shaders = [vs, fs]
    return program
  }

  private whenLinked(done: () => void) {
    const gl = this.gl
    const ext = gl.getExtension('KHR_parallel_shader_compile')
    const poll = () => {
      if (this.disposed) return
      if (ext && !gl.getProgramParameter(this.program, ext.COMPLETION_STATUS_KHR)) {
        requestAnimationFrame(poll)
        return
      }
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
        const log = this.shaders.map((s) => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(this.program)
        this.onError?.(new Error(log ?? 'link'))
        return
      }
      this.finishProgram()
      done()
    }
    queueMicrotask(poll)
  }

  private finishProgram() {
    const gl = this.gl
    const program = this.program
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    this.buffer = buffer
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    // Detach and delete shader objects once linked to free driver memory.
    for (const s of this.shaders) {
      gl.detachShader(program, s)
      gl.deleteShader(s)
    }
    this.shaders = []
    this.linked = true
  }

  private u(name: string) {
    if (!this.uniforms.has(name)) this.uniforms.set(name, this.gl.getUniformLocation(this.program, name))
    return this.uniforms.get(name)!
  }

  retune() {
    const prev = this.tier
    this.tier = getSceneTier()
    if (!this.tier.pointerEnabled) this.parkPointer()
    else if (!prev.pointerEnabled) this.pointerSeen = false
    if (!this.tier.freeze) this.settled = false
    return this.tier
  }

  private parkPointer() {
    this.pointer = { ...STATIC_POSE }
    this.smoothed = { ...STATIC_POSE }
    this.lastSmoothed = { ...STATIC_POSE }
    this.pointerSeen = false
  }

  beginRise() {
    this.riseStarted = true
  }

  setPointer(x: number, y: number) {
    this.pointer = { x, y }
    this.pointerMoving = true
    clearTimeout(this.pointerTimer)
    this.pointerTimer = window.setTimeout(() => (this.pointerMoving = false), 400)
    if (!this.pointerSeen) {
      this.pointerSeen = true
      this.smoothed = { x, y }
      this.lastSmoothed = { x, y }
    }
  }

  /** Wakes the eyes while the cursor rests on something worth pressing. */
  setBoost(on: boolean) {
    this.boostTarget = on ? 1 : 0
  }

  /** Sends a ring of the arcane layer out from a point (NDC, y down). */
  strike(x: number, y: number) {
    this.pulse = { x, y, at: this.clock }
  }

  setParams(partial: Partial<SceneParams>) {
    Object.assign(this.params, partial)
    this.staticDirty = true
    this.settled = false
  }

  /** Place the mask: centre in NDC and a scale (1 = the xl frame). */
  setFit(fit: { x: number; y: number; scale: number }) {
    this.fit = fit
    this.settled = false
  }

  resize(width: number, height: number) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    const pixelBudget = this.tier.name === 'mobile' ? 350_000 : this.tier.name === 'tablet' ? 800_000 : 1_500_000
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.maxDpr, Math.sqrt(pixelBudget / (this.width * this.height)))
    const w = Math.max(1, Math.floor(this.width * dpr))
    const h = Math.max(1, Math.floor(this.height * dpr))
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    this.staticDirty = true
    this.settled = false
  }

  update(time: number) {
    if (this.disposed || this.settled || !this.linked || !this.artReady || !this.wireReady) return
    if (this.startTime === null) this.startTime = time
    const t = (time - this.startTime) / 1000
    const p = this.params
    if (this.tier.freeze && this.intro >= 1) this.settled = true
    this.clock = t
    // No cursor: the torch wanders across the mask by itself.
    if (!this.pointerSeen && !this.tier.freeze) {
      this.pointer.x = STATIC_POSE.x + 0.3 * Math.sin(t * 0.42)
      this.pointer.y = STATIC_POSE.y + 0.22 * Math.sin(t * 0.31)
    }
    const struck = this.pulse.at >= 0 && t - this.pulse.at < 0.5
    const wake = struck ? 1.4 : this.boostTarget
    this.boost += (wake - this.boost) * (wake > this.boost ? 0.16 : 0.05)

    this.smoothed.x += (this.pointer.x - this.smoothed.x) * p.pointerLerp
    this.smoothed.y += (this.pointer.y - this.smoothed.y) * p.pointerLerp

    if (this.ready) {
      if (this.readyAt === null) this.readyAt = t
      this.intro = this.tier.freeze ? 1 : Math.min(1, (t - this.readyAt) / p.introDuration)
    }

    // Only a real cursor leaves a trail; the wandering torch must not keep the scene at full rate.
    const step = this.pointerSeen ? Math.hypot(this.smoothed.x - this.lastSmoothed.x, this.smoothed.y - this.lastSmoothed.y) : 0
    const revealOn = this.tier.reveal && this.tier.pointerEnabled
    const target = revealOn ? Math.min(1, step / p.pacePeak) : 0
    this.pace += (target - this.pace) * (target > this.pace ? p.paceAttack : p.paceRelease)
    this.lastSmoothed.x = this.smoothed.x
    this.lastSmoothed.y = this.smoothed.y

    if (this.pace > 0.001 || this.pointerMoving || step >= 1e-5 || !this.trailCollapsed) {
      this.trail.copyWithin(2, 0, (this.samples - 1) * 2)
      this.trail[0] = this.smoothed.x
      this.trail[1] = -this.smoothed.y
      this.trailCollapsed = this.pace <= 0.001 && !this.pointerMoving && step < 1e-5 &&
        Math.abs(this.trail[0] - this.trail[(this.samples - 1) * 2]) < 1e-4 &&
        Math.abs(this.trail[1] - this.trail[(this.samples - 1) * 2 + 1]) < 1e-4
    }

    this.render(t)
  }

  private riseOffset(t: number) {
    if (this.tier.freeze) return 0
    let remaining = 1
    if (this.riseStarted) {
      if (this.riseAt === null) this.riseAt = t
      const u = Math.min(1, (t - this.riseAt) / this.params.riseDuration)
      remaining = (1 - u) * (1 - u)
    }
    return (remaining * this.params.riseDistance * 2) / this.height
  }

  private writeStatic() {
    const gl = this.gl
    const p = this.params
    gl.uniform2f(this.u('uInvRes'), 1 / this.canvas.width, 1 / this.canvas.height)
    gl.uniform1f(this.u('uAspect'), this.width / this.height)
    gl.uniform1f(this.u('uWarp'), p.revealWarp)
    gl.uniform1f(this.u('uWarpScale'), p.revealWarpScale)
    gl.uniform1f(this.u('uThreshold'), p.revealThreshold)
    gl.uniform1f(this.u('uEdge'), p.revealEdge)
    gl.uniform1f(this.u('uBurnSoft'), p.burnSoftness)
    gl.uniform1f(this.u('uBurnGlow'), p.burnGlow)
    gl.uniform1f(this.u('uRelight'), p.relight)
    gl.uniform1f(this.u('uAmbient'), p.ambient)
    gl.uniform1f(this.u('uKey'), p.key)
    gl.uniform1f(this.u('uPx'), 2 / this.canvas.height)
    gl.uniform2f(this.u('uArtSize'), this.artSize, this.artSize)
    gl.uniform1f(this.u('uLodBias'), Math.log2(this.artSize / 1024))
    gl.uniform1i(this.u('uArt'), 0)
    gl.uniform1i(this.u('uWire'), 1)
    for (const [name, [r, g, b]] of Object.entries(this.colours)) gl.uniform3f(this.u(name), r, g, b)
    this.staticDirty = false
  }

  private render(t: number) {
    const gl = this.gl
    const p = this.params
    const aspect = this.width / this.height
    if (this.staticDirty) this.writeStatic()
    gl.uniform1f(this.u('uTime'), t)
    gl.uniform1f(this.u('uWarpTime'), t * p.revealSpeed)
    gl.uniform1f(this.u('uIntro'), this.intro)
    gl.uniform1f(this.u('uBurnFront'), smoothstep(p.burnStart, 1, this.intro))
    gl.uniform1f(this.u('uEye'), (0.86 + 0.14 * Math.sin(t * 1.7)) * smoothstep(0, 0.12, this.intro) + this.boost)
    const pulseAge = this.pulse.at < 0 ? -1 : t - this.pulse.at
    if (pulseAge > PULSE_SECONDS) this.pulse.at = -1
    gl.uniform3f(this.u('uPulse'), this.pulse.x * aspect, -this.pulse.y, pulseAge > PULSE_SECONDS ? -1 : pulseAge)

    // Precompute trail gate, aspect-scaled vertices, taper weights, radii, and tight AABB.
    const gate = smoothstep(p.paceThreshold, p.paceThreshold + p.paceRamp, this.pace)
    if (gate > 0 || this.trailDirty) {
      gl.uniform1f(this.u('uTrailGate'), gate)
      const span = Math.max(p.trailLength * (this.samples - 1), 1)
      const segs = Math.min(this.samples - 1, Math.ceil(span))
      const radius = p.trailRadius * (p.trailIdleScale + (1 - p.trailIdleScale) * this.pace)
      const taper = p.trailTaper * (p.trailTaperIdle + (p.trailTaperFast - p.trailTaperIdle) * this.pace)
      const pts = this.trailPts
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (let i = 0; i <= segs; i++) {
        const x = this.trail[i * 2] * aspect
        const y = this.trail[i * 2 + 1]
        const w = i < segs ? Math.pow(1 - i / span, taper) : 0
        const o = i * 4
        pts[o] = x
        pts[o + 1] = y
        pts[o + 2] = w
        pts[o + 3] = radius * w
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
      const margin = radius + p.revealWarp * 0.15 + 0.04
      gl.uniform4fv(this.u('uTrailPts'), pts)
      gl.uniform1i(this.u('uTrailSegs'), segs)
      gl.uniform2f(this.u('uTrailMin'), minX - margin, minY - margin)
      gl.uniform2f(this.u('uTrailMax'), maxX + margin, maxY + margin)
      this.trailDirty = gate > 0
    }

    const lx = this.smoothed.x
    const ly = -this.smoothed.y
    // Precompute normalized light & Blinn-Phong half-vector plus shadow offset.
    const ldx = lx * 1.4, ldy = ly * 1.1 + 0.25, ldz = 1.0
    const lInv = 1 / Math.hypot(ldx, ldy, ldz)
    const nlx = ldx * lInv, nly = ldy * lInv, nlz = ldz * lInv
    const hdz = nlz + 1.0
    const hInv = 1 / Math.hypot(nlx, nly, hdz)
    gl.uniform3f(this.u('uLightDir'), nlx, nly, nlz)
    gl.uniform3f(this.u('uHalfDir'), nlx * hInv, nly * hInv, hdz * hInv)
    gl.uniform2f(this.u('uLight'), lx * aspect, ly)
    gl.uniform2f(this.u('uGaze'), Math.max(-1, Math.min(1, lx * 1.6)), ly)
    gl.uniform2f(this.u('uShadowOff'), -lx * 0.026, -ly * 0.020 - 0.036)

    const cx = this.fit.x * aspect + this.smoothed.x * p.subjectParallax
    const cy = this.fit.y - this.smoothed.y * p.subjectParallax - this.riseOffset(t)
    gl.uniform3f(this.u('uCenter'), cx, cy, this.fit.scale)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  frameInterval() {
    const t = this.startTime === null ? 0 : (performance.now() - this.startTime) / 1000
    const rising = this.riseStarted && (this.riseAt === null || t - this.riseAt < this.params.riseDuration)
    if (this.intro >= 1 && isScrolling()) return CAP_30
    const busy = this.intro < 1 || rising || this.pace > 0.01 || this.pointerMoving || this.pulse.at >= 0 || this.boostTarget > 0
    return busy ? this.tier.frameInterval : CAP_30
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.pointerTimer)
    if (this.artImg) {
      this.artImg.onload = null
      this.artImg.onerror = null
      this.artImg = null
    }
    if (this.wireImg) {
      this.wireImg.onload = null
      this.wireImg.onerror = null
      this.wireImg = null
    }
    const gl = this.gl
    gl.useProgram(null)
    if (this.artTexture) {
      gl.deleteTexture(this.artTexture)
      this.artTexture = null
    }
    if (this.wireTexture) {
      gl.deleteTexture(this.wireTexture)
      this.wireTexture = null
    }
    gl.deleteBuffer(this.buffer)
    gl.deleteProgram(this.program)
    for (const shader of this.shaders) gl.deleteShader(shader)
  }
}
