import type { Garment } from "../garment";
import { LAYER_NAMES, type Layers } from "../garment-layers";
import { contentRect } from "./bounds";
import type { Fit, GarmentRenderer, MeshLayer } from "./types";

const VERTEX = `#version 300 es
layout(location = 0) in vec2 position;
layout(location = 1) in vec2 uv;
uniform vec2 scale;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position * scale + vec2(-1.0, 1.0), 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D tex;
uniform float alpha;
out vec4 color;
void main() {
  color = texture(tex, vUv) * alpha;
}`;

const LAYERS: MeshLayer[] = ["torso", ...LAYER_NAMES];

type Coverage = { fbo: WebGLFramebuffer; texture: WebGLTexture; width: number; height: number; pixels: Uint8Array };

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

// Draws the fitted garment on a transparent canvas stacked over the video canvas. Premultiplied alpha throughout.
export class WebGLRenderer implements GarmentRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly scale: WebGLUniformLocation;
  private readonly alpha: WebGLUniformLocation;
  private readonly positions: WebGLBuffer;
  private readonly uvs: WebGLBuffer;
  private readonly indices: WebGLBuffer;
  private vertexCapacity = 0;
  private indexCapacity = 0;
  private readonly textures = new Map<MeshLayer, WebGLTexture>();
  private last: Fit | null = null;
  private coverage: Coverage | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    this.scale = gl.getUniformLocation(program, "scale")!;
    this.alpha = gl.getUniformLocation(program, "alpha")!;
    gl.uniform1i(gl.getUniformLocation(program, "tex"), 0);

    gl.bindVertexArray(gl.createVertexArray());
    this.positions = gl.createBuffer()!;
    this.uvs = gl.createBuffer()!;
    this.indices = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    this.reserve(1024, 4096);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  resize(width: number, height: number) {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  // Uploads each layer cropped to its visible box, with mipmaps so a large photo drawn small doesn't shimmer.
  setGarment(_garment: Garment, layers: Layers) {
    const { gl } = this;
    for (const texture of this.textures.values()) gl.deleteTexture(texture);
    this.textures.clear();
    this.last = null;
    for (const name of LAYERS) {
      const canvas = layers[name];
      const rect = canvas ? contentRect(canvas) : null;
      if (!canvas || !rect) continue;
      const image = canvas.getContext("2d")!.getImageData(rect.x, rect.y, rect.width, rect.height);
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures.set(name, texture);
    }
  }

  draw(fit: Fit) {
    this.last = fit;
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.render(fit);
  }

  // Draws the last fit again into a small framebuffer and reads its alpha back. Test-only: stalls the GPU.
  readCoverage(out: Uint8Array, width: number, height: number) {
    const { gl } = this;
    let c = this.coverage;
    if (!c || c.width !== width || c.height !== height) {
      if (c) {
        gl.deleteFramebuffer(c.fbo);
        gl.deleteTexture(c.texture);
      }
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      c = this.coverage = { fbo, texture, width, height, pixels: new Uint8Array(width * height * 4) };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
    gl.viewport(0, 0, width, height);
    if (this.last) this.render(this.last);
    else gl.clear(gl.COLOR_BUFFER_BIT);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, c.pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    // readPixels rows run bottom-up.
    for (let y = 0; y < height; y++) {
      const row = (height - 1 - y) * width;
      for (let x = 0; x < width; x++) out[y * width + x] = c.pixels[(row + x) * 4 + 3];
    }
  }

  private reserve(vertices: number, indices: number) {
    const { gl } = this;
    this.vertexCapacity = vertices;
    this.indexCapacity = indices;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positions);
    gl.bufferData(gl.ARRAY_BUFFER, vertices * 8, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvs);
    gl.bufferData(gl.ARRAY_BUFFER, vertices * 8, gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices * 2, gl.DYNAMIC_DRAW);
  }

  private render(fit: Fit) {
    const { gl } = this;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!fit.visible || fit.alpha <= 0) return;
    const meshes = fit.meshes;
    let vertices = 0;
    let indices = 0;
    for (let i = 0; i < meshes.length; i++) {
      vertices += meshes[i].vertexCount;
      indices += meshes[i].indexCount;
    }
    if (vertices > this.vertexCapacity || indices > this.indexCapacity) {
      this.reserve(Math.max(vertices, this.vertexCapacity), Math.max(indices, this.indexCapacity));
    }

    // Every mesh gets its own buffer range, so no draw reads data a later upload in this frame overwrites.
    let v = 0;
    let n = 0;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      gl.bindBuffer(gl.ARRAY_BUFFER, this.positions);
      gl.bufferSubData(gl.ARRAY_BUFFER, v * 8, mesh.positions, 0, mesh.vertexCount * 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvs);
      gl.bufferSubData(gl.ARRAY_BUFFER, v * 8, mesh.uvs, 0, mesh.vertexCount * 2);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, n * 2, mesh.indices, 0, mesh.indexCount);
      v += mesh.vertexCount;
      n += mesh.indexCount;
    }

    gl.uniform2f(this.scale, 2 / this.canvas.width, -2 / this.canvas.height);
    gl.uniform1f(this.alpha, fit.alpha);
    gl.activeTexture(gl.TEXTURE0);
    v = n = 0;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      const texture = this.textures.get(mesh.layer);
      if (texture && mesh.indexCount) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.positions);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, v * 8);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.uvs);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, v * 8);
        gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_SHORT, n * 2);
      }
      v += mesh.vertexCount;
      n += mesh.indexCount;
    }
  }
}
