import type { SpectrogramHistory } from "@/audio/history";
import { type ColormapName, colormapLut } from "@/dsp/colormaps";
import { DISPLAY_F_MIN, LOG_GRID_SIZE } from "@/dsp/logGrid";
import { GLSL_SCALES } from "@/lib/scales";

/** Colour range of the Δ-baseline view (dB over baseline). */
export const DELTA_RANGE = [-3, 45] as const;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uData;
uniform sampler2D uLut;
uniform sampler2D uBase;
uniform vec2 uSize;
uniform float uRows;
uniform float uCount;
uniform float uLatest;
uniform float uEndBack;
uniform float uSpanRows;
uniform float uDbMin;
uniform float uDbMax;
uniform int uScale;
uniform float uFMin;
uniform float uFMax;
uniform float uGridFMax;
uniform int uDelta;
uniform sampler2D uMask;
uniform int uIsolate;
const float DELTA_MIN = ${DELTA_RANGE[0].toFixed(1)};
const float DELTA_MAX = ${DELTA_RANGE[1].toFixed(1)};
out vec4 outColor;
${GLSL_SCALES}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float f = posToFreq(uv.y, uScale, uFMin, uFMax);
  float gx = log(f / ${DISPLAY_F_MIN.toFixed(1)}) / log(uGridFMax / ${DISPLAY_F_MIN.toFixed(1)});
  float u = (gx * ${(LOG_GRID_SIZE - 1).toFixed(1)} + 0.5) / ${LOG_GRID_SIZE.toFixed(1)};
  float age = uEndBack + (1.0 - uv.x) * uSpanRows;
  if (age > uCount - 1.0 || age < 0.0 || f > uGridFMax) { outColor = vec4(0.035, 0.047, 0.067, 1.0); return; }
  float row = mod(uLatest - age + uRows, uRows);
  float db = texture(uData, vec2(u, (row + 0.5) / uRows)).r;
  float t;
  if (uDelta == 1) {
    float base = texture(uBase, vec2(u, 0.5)).r;
    t = clamp((db - base - DELTA_MIN) / (DELTA_MAX - DELTA_MIN), 0.0, 1.0);
  } else {
    t = clamp((db - uDbMin) / (uDbMax - uDbMin), 0.0, 1.0);
  }
  vec3 col = texture(uLut, vec2(t * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).rgb;
  if (uIsolate == 1) {
    // Isolate a learned source: keep its frequency footprint, fade everything else.
    float m = texture(uMask, vec2(u, 0.5)).r;
    float g = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(g) * 0.22, col, m);
  }
  outColor = vec4(col, 1.0);
}
`;

export interface DrawParams {
  endBackRows: number;
  spanRows: number;
  dbMin: number;
  dbMax: number;
  scale: number;
  fMin: number;
  fMax: number;
  gridFMax: number;
  delta: boolean;
}

/** WebGL2 renderer: the history ring lives in an R16F texture; the shader does scale, range and colormap. */
export class SpectrogramGL {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly dataTex: WebGLTexture;
  private readonly lutTex: WebGLTexture;
  private readonly baseTex: WebGLTexture;
  private readonly maskTex: WebGLTexture;
  private isolate = false;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private lastVersion = -1;
  private lastRows = 0;
  private lut: ColormapName | null = null;

  static create(canvas: HTMLCanvasElement): SpectrogramGL | null {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    return new SpectrogramGL(gl);
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(s) ?? "unknown error"}`);
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    this.program = p;
    gl.useProgram(p);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = (unit: number, wrapT: number) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
      return t;
    };
    this.dataTex = tex(0, gl.REPEAT);
    this.lutTex = tex(1, gl.CLAMP_TO_EDGE);
    this.baseTex = tex(2, gl.CLAMP_TO_EDGE);
    this.maskTex = tex(3, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R16F,
      LOG_GRID_SIZE,
      1,
      0,
      gl.RED,
      gl.FLOAT,
      new Float32Array(LOG_GRID_SIZE),
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R16F,
      LOG_GRID_SIZE,
      1,
      0,
      gl.RED,
      gl.FLOAT,
      new Float32Array(LOG_GRID_SIZE),
    );
    for (const name of [
      "uData",
      "uLut",
      "uBase",
      "uSize",
      "uRows",
      "uCount",
      "uLatest",
      "uEndBack",
      "uSpanRows",
      "uDbMin",
      "uDbMax",
      "uScale",
      "uFMin",
      "uFMax",
      "uGridFMax",
      "uDelta",
      "uMask",
      "uIsolate",
    ]) {
      this.uniforms.set(name, gl.getUniformLocation(p, name));
    }
    gl.uniform1i(this.u("uData"), 0);
    gl.uniform1i(this.u("uLut"), 1);
    gl.uniform1i(this.u("uBase"), 2);
    gl.uniform1i(this.u("uMask"), 3);
  }

  private u(name: string): WebGLUniformLocation | null {
    return this.uniforms.get(name) ?? null;
  }

  setColormap(name: ColormapName): void {
    if (this.lut === name) return;
    this.lut = name;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colormapLut(name));
  }

  setBaseline(row: Float32Array | null): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.baseTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R16F,
      LOG_GRID_SIZE,
      1,
      0,
      gl.RED,
      gl.FLOAT,
      row ?? new Float32Array(LOG_GRID_SIZE).fill(-200),
    );
  }

  /** Per-grid-cell weight (0…1) of the isolated source, or null to show everything. */
  setMask(mask: Float32Array | null): void {
    this.isolate = mask !== null;
    if (!mask) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, LOG_GRID_SIZE, 1, 0, gl.RED, gl.FLOAT, mask);
  }

  /** Upload rows written since the last call. */
  sync(h: SpectrogramHistory): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.dataTex);
    const fresh = h.version - this.lastVersion;
    if (this.lastVersion < 0 || this.lastRows !== h.rows || fresh >= h.rows || fresh < 0) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, h.cols, h.rows, 0, gl.RED, gl.FLOAT, h.data);
    } else if (fresh > 0) {
      const n = Math.min(fresh, h.count);
      const end = h.write; // exclusive
      const start = (end - n + h.rows) % h.rows;
      const upload = (from: number, rows: number) => {
        if (rows <= 0) return;
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          from,
          h.cols,
          rows,
          gl.RED,
          gl.FLOAT,
          h.data.subarray(from * h.cols, (from + rows) * h.cols),
        );
      };
      if (start < end) upload(start, n);
      else {
        upload(start, h.rows - start);
        upload(0, end);
      }
    }
    this.lastVersion = h.version;
    this.lastRows = h.rows;
  }

  /** Force a full re-upload on next sync (e.g. after history reset). */
  invalidate(): void {
    this.lastVersion = -1;
  }

  draw(h: SpectrogramHistory, p: DrawParams, width: number, height: number): void {
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.uniform2f(this.u("uSize"), width, height);
    gl.uniform1f(this.u("uRows"), h.rows);
    gl.uniform1f(this.u("uCount"), h.count);
    gl.uniform1f(this.u("uLatest"), h.latestIndex);
    gl.uniform1f(this.u("uEndBack"), p.endBackRows);
    gl.uniform1f(this.u("uSpanRows"), p.spanRows);
    gl.uniform1f(this.u("uDbMin"), p.dbMin);
    gl.uniform1f(this.u("uDbMax"), p.dbMax);
    gl.uniform1i(this.u("uScale"), p.scale);
    gl.uniform1f(this.u("uFMin"), p.fMin);
    gl.uniform1f(this.u("uFMax"), p.fMax);
    gl.uniform1f(this.u("uGridFMax"), p.gridFMax);
    gl.uniform1i(this.u("uDelta"), p.delta ? 1 : 0);
    gl.uniform1i(this.u("uIsolate"), this.isolate ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.dataTex);
    gl.deleteTexture(this.lutTex);
    gl.deleteTexture(this.baseTex);
    gl.deleteTexture(this.maskTex);
    gl.deleteProgram(this.program);
    // Do not lose the context: StrictMode re-mounts reuse the same canvas (and its context).
  }
}
