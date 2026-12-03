/**
 * Minimal full-screen-triangle WebGL runner + React wrapper.
 * Fails loudly: if WebGL is missing the component renders a visible notice (via onUnavailable),
 * and a shader that does not compile throws — that is a bug, not a device limitation.
 */
import { useEffect, useRef } from 'react';

export type UniformValue = number | readonly [number, number, number];
export type UniformSource = (frame: { readonly timeSec: number; readonly width: number; readonly height: number }) => Readonly<Record<string, UniformValue>>;

export class WebGlUnavailableError extends Error {
  constructor() {
    super('WebGL is not available on this device.');
    this.name = 'WebGlUnavailableError';
  }
}

export interface ShaderRenderer {
  dispose(): void;
}

export function createShaderRenderer(canvas: HTMLCanvasElement, fragmentSource: string, uniforms: () => UniformSource, maxDpr: number): ShaderRenderer {
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
  if (!gl) throw new WebGlUnavailableError();

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type) ?? (() => { throw new Error('bug: createShader returned null'); })();
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`bug: shader failed to compile: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const prog = gl.createProgram() ?? (() => { throw new Error('bug: createProgram returned null'); })();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`bug: shader failed to link: ${gl.getProgramInfoLog(prog)}`);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const locations = new Map<string, WebGLUniformLocation | null>();
  const locate = (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(prog, name));
    return locations.get(name) ?? null;
  };

  const start = performance.now();
  let raf = 0;
  let disposed = false;
  const frame = (ms: number) => {
    if (disposed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(locate('uResolution'), w, h);
    const values = uniforms()({ timeSec: (ms - start) / 1000, width: w, height: h });
    for (const [name, value] of Object.entries(values)) {
      const l = locate(name);
      if (typeof value === 'number') gl.uniform1f(l, value);
      else gl.uniform3f(l, value[0], value[1], value[2]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    },
  };
}

export function ShaderCanvas(props: {
  readonly fragmentSource: string;
  readonly uniforms: UniformSource;
  readonly onUnavailable: (e: WebGlUnavailableError) => void;
  readonly maxDpr?: number;
  readonly className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Uniform callbacks change every render; read the latest through a ref so we never rebuild GL.
  const latest = useRef(props.uniforms);
  latest.current = props.uniforms;
  const { fragmentSource, onUnavailable, maxDpr = 2 } = props;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) throw new Error('bug: canvas ref not attached');
    let renderer: ShaderRenderer | null = null;
    try {
      renderer = createShaderRenderer(canvas, fragmentSource, () => latest.current, maxDpr);
    } catch (e) {
      if (e instanceof WebGlUnavailableError) onUnavailable(e);
      else throw e;
    }
    return () => renderer?.dispose();
  }, [fragmentSource, onUnavailable, maxDpr]);

  return <canvas ref={ref} className={props.className} aria-hidden="true" />;
}

export const hexToRgb = (hex: string): readonly [number, number, number] => {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`bug: bad colour "${hex}"`);
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
};
