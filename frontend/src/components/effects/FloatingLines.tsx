import { useEffect, useRef, useState, type CSSProperties } from "react";

import "./FloatingLines.css";

export type WaveName = "top" | "middle" | "bottom";
export type LineStyle = "solid" | "dotted" | "dashed";

export interface WavePosition {
  readonly x?: number;
  readonly y?: number;
  readonly rotate?: number;
}

export interface FloatingLinesProps {
  readonly linesGradient?: readonly string[];
  readonly enabledWaves?: readonly WaveName[];
  readonly lineCount?: number | readonly [number, number, number];
  readonly lineDistance?: number | readonly [number, number, number];
  readonly topWavePosition?: WavePosition;
  readonly middleWavePosition?: WavePosition;
  readonly bottomWavePosition?: WavePosition;
  readonly lineStyle?: LineStyle;
  readonly lineWidth?: number;
  readonly glow?: number;
  readonly brightness?: number;
  readonly animationSpeed?: number;
  readonly amplitude?: number;
  readonly depthOfField?: number;
  readonly edgeFade?: number;
  readonly interactive?: boolean;
  readonly bendRadius?: number;
  readonly bendStrength?: number;
  readonly mouseDamping?: number;
  readonly parallax?: boolean;
  readonly parallaxStrength?: number;
  readonly clickSwirl?: boolean;
  readonly intro?: boolean;
  readonly lightMode?: boolean;
  readonly opacity?: number;
  readonly dpr?: number;
  readonly backgroundColor?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

const DEFAULT_GRADIENT = ["#B44E2B", "#963F22", "#C78B70"] as const;
const MAX_STOPS = 8;

const VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_intro;
uniform float u_lightMode;
uniform float u_opacity;
uniform vec3 u_bgColor;
uniform float u_hasBg;

uniform vec3 u_gradient[${MAX_STOPS}];
uniform int u_gradientCount;

uniform float u_enableTop;
uniform float u_enableMid;
uniform float u_enableBot;

uniform int u_countTop;
uniform int u_countMid;
uniform int u_countBot;

uniform float u_distTop;
uniform float u_distMid;
uniform float u_distBot;

uniform vec3 u_posTop;
uniform vec3 u_posMid;
uniform vec3 u_posBot;

uniform int u_lineStyle; // 0: solid, 1: dotted, 2: dashed
uniform float u_lineWidth;
uniform float u_glow;
uniform float u_brightness;
uniform float u_amplitude;
uniform float u_dof;
uniform float u_edgeFade;

uniform vec2 u_pointer;
uniform float u_pointerActive;
uniform float u_bendRadius;
uniform float u_bendStrength;
uniform float u_parallax;
uniform float u_parallaxStrength;
uniform vec2 u_swirlPos;
uniform float u_swirlAge;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec3 sampleGradient(float t) {
  float clamped = clamp(t, 0.0, 1.0);
  if (u_gradientCount <= 1) return u_gradient[0];
  float scaled = clamped * float(u_gradientCount - 1);
  int idx = int(floor(scaled));
  int nextIdx = min(idx + 1, u_gradientCount - 1);
  float f = fract(scaled);
  return mix(u_gradient[idx], u_gradient[nextIdx], f);
}

vec2 bendCoord(vec2 p) {
  vec2 outP = p;
  if (u_pointerActive > 0.005) {
    vec2 d = outP - u_pointer;
    float r = max(u_bendRadius * 0.14, 0.08);
    float dist = length(d);
    if (dist < r) {
      float falloff = exp(-pow(dist / r, 2.0) * 2.4);
      outP.y += u_bendStrength * falloff * 0.34 * u_pointerActive;
    }
  }
  if (u_swirlAge > 0.0 && u_swirlAge < 2.2) {
    vec2 sd = outP - u_swirlPos;
    float dist = length(sd);
    float waveR = u_swirlAge * 0.42;
    float band = exp(-pow((dist - waveR) / 0.16, 2.0)) * exp(-u_swirlAge * 1.4);
    float a = band * 0.45;
    outP = u_swirlPos + rot2(a) * sd;
  }
  return outP;
}

float styleMask(float xCoord, float seed) {
  if (u_lineStyle == 1) {
    float p = fract(xCoord * 9.0 + seed * 3.1);
    return smoothstep(0.16, 0.32, p) * smoothstep(0.84, 0.68, p);
  }
  if (u_lineStyle == 2) {
    float p = fract(xCoord * 2.6 + seed * 1.7);
    return smoothstep(0.06, 0.14, p) * smoothstep(0.76, 0.68, p);
  }
  return 1.0;
}

vec4 evalWaveBand(
  vec2 baseUv,
  int count,
  float distScale,
  vec3 posRot,
  float depthFactor,
  float speedMul,
  float phaseOffset
) {
  if (count <= 0) return vec4(0.0);

  vec2 p = baseUv - vec2(posRot.x, posRot.y);
  p += (u_pointer * u_parallax * u_parallaxStrength * depthFactor);
  p = rot2(posRot.z) * p;
  p = bendCoord(p);

  float spacing = clamp(distScale, 1.0, 20.0) * 0.0115;
  float halfSpan = float(count - 1) * spacing * 0.5;

  float totalAlpha = 0.0;
  vec3 totalColor = vec3(0.0);

  for (int i = 0; i < 18; i++) {
    if (i >= count) break;
    float fi = float(i);
    float norm = count > 1 ? fi / float(count - 1) : 0.5;
    float baseY = -halfSpan + fi * spacing;

    float freq1 = 1.65 + 0.35 * sin(phaseOffset + fi * 0.31);
    float freq2 = 0.88 + 0.22 * cos(phaseOffset + fi * 0.19);
    float wave =
      sin(p.x * freq1 * 2.2 + u_time * speedMul + fi * 0.28 + phaseOffset) * 0.048 * u_amplitude +
      cos(p.x * freq2 * 3.1 - u_time * speedMul * 0.65 + fi * 0.19) * 0.026 * u_amplitude;

    float dLine = abs(p.y - (baseY + wave));

    // Depth-of-field softening for outermost strands
    float edgeDist = abs(norm - 0.5) * 2.0;
    float blur = mix(1.0, 1.0 + edgeDist * 1.9, u_dof);
    float coreW = (0.0022 * u_lineWidth) * blur;
    float glowW = (0.012 * (0.4 + u_glow)) * blur;

    float core = exp(-pow(dLine / max(coreW, 0.0008), 2.0));
    float halo = exp(-pow(dLine / max(glowW, 0.002), 2.0)) * 0.24 * u_glow;
    float mask = styleMask(p.x + u_time * 0.05 * speedMul, fi);

    float lineA = (core * 0.68 + halo) * mask;
    vec3 col = sampleGradient(norm);
    totalColor += col * lineA;
    totalAlpha += lineA;
  }

  float denom = max(totalAlpha, 0.0001);
  vec3 avgColor = totalColor / denom;
  return vec4(avgColor, clamp(totalAlpha, 0.0, 1.0));
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 centered = (v_uv - 0.5) * vec2(aspect, 1.0);

  vec3 accumCol = vec3(0.0);
  float accumA = 0.0;

  if (u_enableTop > 0.5) {
    vec4 b = evalWaveBand(centered, u_countTop, u_distTop, u_posTop, 0.45, 0.9, 0.4);
    accumCol += b.rgb * b.a * 0.62;
    accumA += b.a * 0.62;
  }
  if (u_enableMid > 0.5) {
    vec4 b = evalWaveBand(centered, u_countMid, u_distMid, u_posMid, 0.9, 1.0, 2.1);
    accumCol += b.rgb * b.a * 0.85;
    accumA += b.a * 0.85;
  }
  if (u_enableBot > 0.5) {
    vec4 b = evalWaveBand(centered, u_countBot, u_distBot, u_posBot, 0.65, 0.78, 4.3);
    accumCol += b.rgb * b.a * 0.56;
    accumA += b.a * 0.56;
  }

  float edgeX = smoothstep(0.0, max(u_edgeFade * 0.28, 0.02), v_uv.x) *
                smoothstep(1.0, 1.0 - max(u_edgeFade * 0.28, 0.02), v_uv.x);
  float edgeY = smoothstep(0.0, max(u_edgeFade * 0.24, 0.02), v_uv.y) *
                smoothstep(1.0, 1.0 - max(u_edgeFade * 0.22, 0.02), v_uv.y);
  float edgeMask = mix(1.0, edgeX * edgeY, clamp(u_edgeFade, 0.0, 1.0));

  float normA = clamp(accumA, 0.0, 1.0);
  vec3 lineColor = accumCol / max(accumA, 0.0001);
  lineColor *= mix(1.0 + u_brightness * 0.4, 0.92 + u_brightness * 0.12, u_lightMode);

  float finalA = normA * edgeMask * u_opacity * u_intro * mix(0.85, 0.58, u_lightMode);
  finalA = clamp(finalA, 0.0, 0.72);

  if (u_hasBg > 0.5) {
    vec3 mixed = mix(u_bgColor, lineColor, finalA);
    outColor = vec4(mixed, 1.0);
  } else {
    outColor = vec4(lineColor * finalA, finalA);
  }
}
`;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function parseHexColor(input: string, fallback: readonly [number, number, number]): [number, number, number] {
  const raw = input.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(raw)) {
    return [fallback[0], fallback[1], fallback[2]];
  }
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const num = Number.parseInt(full, 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function normalizeTriple(
  value: number | readonly [number, number, number],
  fallback: readonly [number, number, number],
  min: number,
  max: number,
): readonly [number, number, number] {
  if (Array.isArray(value)) {
    return [
      clamp(value[0], min, max, fallback[0]),
      clamp(value[1], min, max, fallback[1]),
      clamp(value[2], min, max, fallback[2]),
    ];
  }
  const single = clamp(value as number, min, max, fallback[1]);
  return [single, single, single];
}

function normalizeGradient(gradient: readonly string[] | undefined): Float32Array {
  const valid = (gradient ?? [])
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .slice(0, MAX_STOPS);
  const source = valid.length > 0 ? valid : DEFAULT_GRADIENT;
  const data = new Float32Array(MAX_STOPS * 3);
  const fallbackRgb = parseHexColor(DEFAULT_GRADIENT[0], [0.706, 0.306, 0.169]);
  for (let i = 0; i < MAX_STOPS; i += 1) {
    const hex = source[Math.min(i, source.length - 1)]!;
    const rgb = parseHexColor(hex, fallbackRgb);
    data[i * 3 + 0] = rgb[0];
    data[i * 3 + 1] = rgb[1];
    data[i * 3 + 2] = rgb[2];
  }
  return data;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function lineStyleToInt(style: LineStyle): number {
  if (style === "dotted") return 1;
  if (style === "dashed") return 2;
  return 0;
}

/**
 * React Bits FloatingLines WebGL2 shader background adapted to TypeScript for TRACEFORGE.
 * Renders three configurable flowing line bands with mouse bending, parallax, click swirl,
 * intro reveal, depth-of-field, light mode, reduced-motion compliance, offscreen/hidden
 * pausing, full StrictMode cleanup, and a subtle warm-paper CSS fallback.
 */
export function FloatingLines({
  linesGradient = DEFAULT_GRADIENT,
  enabledWaves = ["top", "middle", "bottom"],
  lineCount = [8, 10, 7],
  lineDistance = [7, 6, 8],
  topWavePosition = { x: 0.08, y: 0.28, rotate: -0.1 },
  middleWavePosition = { x: -0.04, y: 0.02, rotate: 0.06 },
  bottomWavePosition = { x: 0.05, y: -0.26, rotate: -0.05 },
  lineStyle = "solid",
  lineWidth = 0.8,
  glow = 0.35,
  brightness = 0.65,
  animationSpeed = 0.35,
  amplitude = 0.8,
  depthOfField = 0.45,
  edgeFade = 0.65,
  interactive = true,
  bendRadius = 5,
  bendStrength = -0.35,
  mouseDamping = 0.05,
  parallax = true,
  parallaxStrength = 0.12,
  clickSwirl = true,
  intro = true,
  lightMode = true,
  opacity = 0.65,
  dpr = 1.5,
  backgroundColor,
  className = "",
  style,
}: FloatingLinesProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fallbackActive, setFallbackActive] = useState(false);

  const gradKey = (linesGradient ?? []).join("|");
  const wavesKey = (enabledWaves ?? []).join("|");
  const countKey = Array.isArray(lineCount) ? lineCount.join(",") : String(lineCount);
  const distKey = Array.isArray(lineDistance) ? lineDistance.join(",") : String(lineDistance);
  const topKey = `${topWavePosition.x ?? 0},${topWavePosition.y ?? 0.28},${topWavePosition.rotate ?? -0.1}`;
  const midKey = `${middleWavePosition.x ?? 0},${middleWavePosition.y ?? 0.02},${middleWavePosition.rotate ?? 0.06}`;
  const botKey = `${bottomWavePosition.x ?? 0},${bottomWavePosition.y ?? -0.26},${bottomWavePosition.rotate ?? -0.05}`;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === "undefined") {
      return;
    }

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
        premultipliedAlpha: true,
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      setFallbackActive(true);
      return;
    }

    setFallbackActive(false);
    const program = createProgram(gl);
    if (!program) {
      setFallbackActive(true);
      return;
    }

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const u = {
      res: gl.getUniformLocation(program, "u_resolution"),
      time: gl.getUniformLocation(program, "u_time"),
      intro: gl.getUniformLocation(program, "u_intro"),
      lightMode: gl.getUniformLocation(program, "u_lightMode"),
      opacity: gl.getUniformLocation(program, "u_opacity"),
      bgColor: gl.getUniformLocation(program, "u_bgColor"),
      hasBg: gl.getUniformLocation(program, "u_hasBg"),
      gradient: gl.getUniformLocation(program, "u_gradient"),
      gradientCount: gl.getUniformLocation(program, "u_gradientCount"),
      enableTop: gl.getUniformLocation(program, "u_enableTop"),
      enableMid: gl.getUniformLocation(program, "u_enableMid"),
      enableBot: gl.getUniformLocation(program, "u_enableBot"),
      countTop: gl.getUniformLocation(program, "u_countTop"),
      countMid: gl.getUniformLocation(program, "u_countMid"),
      countBot: gl.getUniformLocation(program, "u_countBot"),
      distTop: gl.getUniformLocation(program, "u_distTop"),
      distMid: gl.getUniformLocation(program, "u_distMid"),
      distBot: gl.getUniformLocation(program, "u_distBot"),
      posTop: gl.getUniformLocation(program, "u_posTop"),
      posMid: gl.getUniformLocation(program, "u_posMid"),
      posBot: gl.getUniformLocation(program, "u_posBot"),
      lineStyle: gl.getUniformLocation(program, "u_lineStyle"),
      lineWidth: gl.getUniformLocation(program, "u_lineWidth"),
      glow: gl.getUniformLocation(program, "u_glow"),
      brightness: gl.getUniformLocation(program, "u_brightness"),
      amplitude: gl.getUniformLocation(program, "u_amplitude"),
      dof: gl.getUniformLocation(program, "u_dof"),
      edgeFade: gl.getUniformLocation(program, "u_edgeFade"),
      pointer: gl.getUniformLocation(program, "u_pointer"),
      pointerActive: gl.getUniformLocation(program, "u_pointerActive"),
      bendRadius: gl.getUniformLocation(program, "u_bendRadius"),
      bendStrength: gl.getUniformLocation(program, "u_bendStrength"),
      parallax: gl.getUniformLocation(program, "u_parallax"),
      parallaxStrength: gl.getUniformLocation(program, "u_parallaxStrength"),
      swirlPos: gl.getUniformLocation(program, "u_swirlPos"),
      swirlAge: gl.getUniformLocation(program, "u_swirlAge"),
    };

    const parsedGradient = normalizeGradient(linesGradient);
    const validGradCount = Math.min(
      MAX_STOPS,
      Math.max(
        1,
        (linesGradient ?? []).filter((c) => typeof c === "string" && c.trim().length > 0).length ||
          DEFAULT_GRADIENT.length,
      ),
    );
    const wavesSet = new Set(enabledWaves);
    const counts = normalizeTriple(lineCount, [8, 10, 7], 1, 18);
    const dists = normalizeTriple(lineDistance, [7, 6, 8], 1, 20);
    const safeWidth = clamp(lineWidth, 0.2, 4, 0.8);
    const safeGlow = clamp(glow, 0, 2, 0.35);
    const safeBrightness = clamp(brightness, 0, 2, 0.65);
    const safeSpeed = clamp(animationSpeed, 0, 3, 0.35);
    const safeAmp = clamp(amplitude, 0, 3, 0.8);
    const safeDof = clamp(depthOfField, 0, 1, 0.45);
    const safeEdgeFade = clamp(edgeFade, 0, 1, 0.65);
    const safeBendRadius = clamp(bendRadius, 0.5, 16, 5);
    const safeBendStrength = clamp(bendStrength, -2, 2, -0.35);
    const safeDamping = clamp(mouseDamping, 0.01, 0.4, 0.05);
    const safeParallaxStrength = clamp(parallaxStrength, 0, 0.8, 0.12);
    const safeOpacity = clamp(opacity, 0, 1, 0.65);
    const bgRgb = backgroundColor ? parseHexColor(backgroundColor, [0.98, 0.976, 0.965]) : null;
    const styleInt = lineStyleToInt(lineStyle);

    let width = 1;
    let height = 1;
    let inViewport = true;
    let docVisible = !document.hidden;
    let contextLost = false;
    let rafId = 0;

    const startTime = performance.now();
    const pointerTarget = { x: 0, y: 0, active: 0 };
    const pointerCurrent = { x: 0, y: 0, active: 0 };
    const swirl = { x: 0, y: 0, birthSec: -999 };

    const getEffectiveDpr = () => {
      const device = window.devicePixelRatio || 1;
      const requested = clamp(dpr, 0.75, 2, 1.5);
      const mobileCap = window.innerWidth < 768 ? 1.25 : 2;
      return Math.min(device, requested, mobileCap);
    };

    const resize = () => {
      const effDpr = getEffectiveDpr();
      const rect = container.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width * effDpr));
      height = Math.max(1, Math.round(rect.height * effDpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl?.viewport(0, 0, width, height);
    };

    const renderFrame = (nowMs: number) => {
      if (!gl || contextLost) return;
      const elapsedSec = (nowMs - startTime) / 1000;
      const introProgress =
        reducedMotion || !intro ? 1 : Math.min(1, elapsedSec / 1.4);
      const smoothIntro = introProgress * introProgress * (3 - 2 * introProgress);

      if (!reducedMotion) {
        pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * safeDamping;
        pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * safeDamping;
        pointerCurrent.active += (pointerTarget.active - pointerCurrent.active) * 0.08;
      }

      const swirlAge = reducedMotion ? 999 : elapsedSec - swirl.birthSec;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);

      gl.uniform2f(u.res, width, height);
      gl.uniform1f(u.time, reducedMotion ? 1.6 : elapsedSec * safeSpeed);
      gl.uniform1f(u.intro, smoothIntro);
      gl.uniform1f(u.lightMode, lightMode ? 1 : 0);
      gl.uniform1f(u.opacity, safeOpacity);
      gl.uniform1f(u.hasBg, bgRgb ? 1 : 0);
      if (bgRgb) {
        gl.uniform3f(u.bgColor, bgRgb[0], bgRgb[1], bgRgb[2]);
      } else {
        gl.uniform3f(u.bgColor, 0, 0, 0);
      }

      gl.uniform3fv(u.gradient, parsedGradient);
      gl.uniform1i(u.gradientCount, validGradCount);

      gl.uniform1f(u.enableTop, wavesSet.has("top") ? 1 : 0);
      gl.uniform1f(u.enableMid, wavesSet.has("middle") ? 1 : 0);
      gl.uniform1f(u.enableBot, wavesSet.has("bottom") ? 1 : 0);

      gl.uniform1i(u.countTop, Math.round(counts[0]));
      gl.uniform1i(u.countMid, Math.round(counts[1]));
      gl.uniform1i(u.countBot, Math.round(counts[2]));

      gl.uniform1f(u.distTop, dists[0]);
      gl.uniform1f(u.distMid, dists[1]);
      gl.uniform1f(u.distBot, dists[2]);

      gl.uniform3f(u.posTop, topWavePosition.x ?? 0.08, topWavePosition.y ?? 0.28, topWavePosition.rotate ?? -0.1);
      gl.uniform3f(u.posMid, middleWavePosition.x ?? -0.04, middleWavePosition.y ?? 0.02, middleWavePosition.rotate ?? 0.06);
      gl.uniform3f(u.posBot, bottomWavePosition.x ?? 0.05, bottomWavePosition.y ?? -0.26, bottomWavePosition.rotate ?? -0.05);

      gl.uniform1i(u.lineStyle, styleInt);
      gl.uniform1f(u.lineWidth, safeWidth);
      gl.uniform1f(u.glow, safeGlow);
      gl.uniform1f(u.brightness, safeBrightness);
      gl.uniform1f(u.amplitude, safeAmp);
      gl.uniform1f(u.dof, safeDof);
      gl.uniform1f(u.edgeFade, safeEdgeFade);

      gl.uniform2f(u.pointer, pointerCurrent.x, pointerCurrent.y);
      gl.uniform1f(u.pointerActive, reducedMotion || !interactive ? 0 : pointerCurrent.active);
      gl.uniform1f(u.bendRadius, safeBendRadius);
      gl.uniform1f(u.bendStrength, safeBendStrength);
      gl.uniform1f(u.parallax, reducedMotion || !parallax ? 0 : 1);
      gl.uniform1f(u.parallaxStrength, safeParallaxStrength);
      gl.uniform2f(u.swirlPos, swirl.x, swirl.y);
      gl.uniform1f(u.swirlAge, swirlAge);

      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindVertexArray(null);
    };

    const shouldAnimate = () => {
      if (reducedMotion || contextLost || !inViewport || !docVisible) return false;
      const elapsedSec = (performance.now() - startTime) / 1000;
      const inIntro = intro && elapsedSec < 1.5;
      const inSwirl = clickSwirl && elapsedSec - swirl.birthSec < 2.25;
      const pointerMoving =
        interactive &&
        (pointerCurrent.active > 0.01 || pointerTarget.active > 0.01);
      return safeSpeed > 0 || inIntro || inSwirl || pointerMoving;
    };

    const loop = (now: number) => {
      rafId = 0;
      renderFrame(now);
      if (shouldAnimate()) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const ensureLoop = () => {
      if (rafId === 0 && !contextLost && inViewport && docVisible) {
        if (reducedMotion) {
          renderFrame(performance.now());
        } else {
          rafId = window.requestAnimationFrame(loop);
        }
      }
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const mapPointer = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      const aspect = Math.max(rect.width, 1) / Math.max(rect.height, 1);
      const nx = (clientX - rect.left) / Math.max(rect.width, 1);
      const ny = 1 - (clientY - rect.top) / Math.max(rect.height, 1);
      return {
        inside:
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom,
        cx: (nx - 0.5) * aspect,
        cy: ny - 0.5,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion || (!interactive && !parallax) || e.pointerType !== "mouse") return;
      const mapped = mapPointer(e.clientX, e.clientY);
      if (mapped.inside) {
        pointerTarget.x = mapped.cx;
        pointerTarget.y = mapped.cy;
        pointerTarget.active = 1;
        ensureLoop();
      } else {
        pointerTarget.active = 0;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (reducedMotion || !clickSwirl || e.pointerType !== "mouse") return;
      const mapped = mapPointer(e.clientX, e.clientY);
      if (mapped.inside) {
        swirl.x = mapped.cx;
        swirl.y = mapped.cy;
        swirl.birthSec = (performance.now() - startTime) / 1000;
        ensureLoop();
      }
    };

    const onVisibility = () => {
      docVisible = !document.hidden;
      if (docVisible) ensureLoop();
      else stopLoop();
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      setFallbackActive(true);
    };

    const onContextRestored = () => {
      contextLost = false;
      setFallbackActive(false);
      resize();
      ensureLoop();
    };

    resize();
    renderFrame(performance.now());
    ensureLoop();

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            resize();
            if (reducedMotion) renderFrame(performance.now());
            else ensureLoop();
          })
        : null;
    ro?.observe(container);

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              inViewport = entries.some((entry) => entry.isIntersecting);
              if (inViewport) ensureLoop();
              else stopLoop();
            },
            { threshold: 0.01 },
          )
        : null;
    io?.observe(container);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      stopLoop();
      ro?.disconnect();
      io?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      gl?.deleteBuffer(buf);
      gl?.deleteVertexArray(vao);
      gl?.deleteProgram(program);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    gradKey,
    wavesKey,
    countKey,
    distKey,
    topKey,
    midKey,
    botKey,
    lineStyle,
    lineWidth,
    glow,
    brightness,
    animationSpeed,
    amplitude,
    depthOfField,
    edgeFade,
    interactive,
    bendRadius,
    bendStrength,
    mouseDamping,
    parallax,
    parallaxStrength,
    clickSwirl,
    intro,
    lightMode,
    opacity,
    dpr,
    backgroundColor,
  ]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`tf-floating-lines ${className}`.trim()}
      style={style}
    >
      {fallbackActive ? (
        <div className="tf-floating-lines-fallback" data-testid="floating-lines-fallback" />
      ) : (
        <canvas ref={canvasRef} className="tf-floating-lines-canvas" />
      )}
      <div className="tf-floating-lines-mask" />
    </div>
  );
}
