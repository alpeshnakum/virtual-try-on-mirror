function alpha(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  private readonly x: Float32Array;
  private readonly dx: Float32Array;
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private lastTime = -1;

  constructor(size: number, minCutoff: number, beta: number, dCutoff: number) {
    this.x = new Float32Array(size);
    this.dx = new Float32Array(size);
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset() {
    this.lastTime = -1;
  }

  filter(values: Float32Array, timeMs: number, out: Float32Array) {
    if (this.lastTime < 0) {
      this.x.set(values);
      this.dx.fill(0);
      this.lastTime = timeMs;
      out.set(values);
      return;
    }
    const dt = Math.max(0.001, (timeMs - this.lastTime) / 1000);
    this.lastTime = timeMs;
    const aD = alpha(this.dCutoff, dt);
    for (let i = 0; i < values.length; i++) {
      const dx = this.dx[i] + aD * ((values[i] - this.x[i]) / dt - this.dx[i]);
      this.dx[i] = dx;
      this.x[i] += alpha(this.minCutoff + this.beta * Math.abs(dx), dt) * (values[i] - this.x[i]);
      out[i] = this.x[i];
    }
  }
}
