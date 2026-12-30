// 30 天走势：移植 Python random.Random（MT19937 + init_by_array），确保演示数据可复现。
import { roundTo } from "./utils.mjs";

export class PyRandom {
  constructor(seed) {
    this.mt = new Uint32Array(624);
    this.index = 624;
    this._initByArray(this._seedKey(seed));
  }

  _seedKey(seed) {
    let x = BigInt(Math.trunc(Number(seed)));
    if (x < 0n) x = -x;
    const key = [];
    while (x > 0n) {
      key.push(Number(x & 0xffffffffn));
      x >>= 32n;
    }
    if (!key.length) key.push(0);
    return key;
  }

  _initGenrand(s) {
    this.mt[0] = s >>> 0;
    for (let i = 1; i < 624; i += 1) {
      const prev = this.mt[i - 1];
      this.mt[i] = (Math.imul(1812433253, prev ^ (prev >>> 30)) + i) >>> 0;
    }
    this.index = 624;
  }

  _initByArray(key) {
    this._initGenrand(19650218);
    let i = 1;
    let j = 0;
    let k = Math.max(624, key.length);
    for (; k > 0; k -= 1) {
      const prev = this.mt[i - 1];
      const mixed = Math.imul(prev ^ (prev >>> 30), 1664525) >>> 0;
      this.mt[i] = ((this.mt[i] ^ mixed) + key[j] + j) >>> 0;
      i += 1;
      j += 1;
      if (i >= 624) {
        this.mt[0] = this.mt[623];
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (k = 623; k > 0; k -= 1) {
      const prev = this.mt[i - 1];
      const mixed = Math.imul(prev ^ (prev >>> 30), 1566083941) >>> 0;
      this.mt[i] = ((this.mt[i] ^ mixed) - i) >>> 0;
      i += 1;
      if (i >= 624) {
        this.mt[0] = this.mt[623];
        i = 1;
      }
    }
    this.mt[0] = 0x80000000;
  }

  _twist() {
    const mt = this.mt;
    for (let i = 0; i < 624; i += 1) {
      const y = (mt[i] & 0x80000000) | (mt[(i + 1) % 624] & 0x7fffffff);
      let next = mt[(i + 397) % 624] ^ (y >>> 1);
      if (y & 1) next ^= 0x9908b0df;
      mt[i] = next >>> 0;
    }
    this.index = 0;
  }

  _genrandUint32() {
    if (this.index >= 624) this._twist();
    let y = this.mt[this.index];
    this.index += 1;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  random() {
    const a = this._genrandUint32() >>> 5;
    const b = this._genrandUint32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  uniform(a, b) {
    return a + (b - a) * this.random();
  }

  getrandbits(k) {
    if (k <= 32) return this._genrandUint32() >>> (32 - k);
    throw new Error("getrandbits only supports <= 32 bits");
  }

  choice(seq) {
    const n = seq.length;
    if (!n) throw new Error("Cannot choose from an empty sequence");
    const bits = n.toString(2).length;
    let r = this.getrandbits(bits);
    while (r >= n) r = this.getrandbits(bits);
    return seq[r];
  }
}

function interpolate(anchors, n) {
  const out = new Array(n).fill(anchors[0][1]);
  for (let idx = 0; idx < anchors.length - 1; idx += 1) {
    const [x0, y0] = anchors[idx];
    const [x1, y1] = anchors[idx + 1];
    const span = Math.max(1, x1 - x0);
    for (let i = x0; i <= Math.min(x1, n - 1); i += 1) {
      const t = (i - x0) / span;
      const smooth = t * t * (3 - 2 * t);
      out[i] = y0 + (y1 - y0) * smooth;
    }
  }
  const [lastX, lastY] = anchors[anchors.length - 1];
  for (let i = lastX + 1; i < n; i += 1) out[i] = lastY;
  return out;
}

export function syntheticHistory(price, seed, atLow = false, days = 30) {
  const rng = new PyRandom(seed);
  const n = days;
  const values = [];
  if (atLow) {
    const start = price * (1.15 + rng.uniform(0.0, 0.1));
    const anchors = [
      [0, start],
      [5, start * (0.93 + rng.uniform(0.0, 0.03))],
      [9, start * (0.99 + rng.uniform(0.0, 0.03))],
      [14, price * (1.11 + rng.uniform(0.0, 0.03))],
      [18, price * (1.06 + rng.uniform(0.0, 0.025))],
      [22, price * (1.09 + rng.uniform(0.0, 0.02))],
      [26, price * (1.045 + rng.uniform(0.0, 0.02))],
      [28, price * 1.02],
    ];
    const curve = interpolate(anchors, n);
    const phase = rng.uniform(0, Math.PI * 2);
    for (let i = 0; i < n - 1; i += 1) {
      const jitter = 1 + 0.007 * Math.sin(i * 1.15 + phase) + (rng.random() - 0.5) * 0.006;
      values.push(roundTo(Math.max(price * 1.015, curve[i] * jitter), 2));
    }
    values.push(roundTo(price, 2));
  } else {
    const anchors = [
      [0, price * (1.02 + rng.uniform(0.0, 0.04))],
      [4, price * (1.07 + rng.uniform(0.0, 0.05))],
      [9, price * (1.025 + rng.uniform(0.0, 0.035))],
      [13, price * (0.94 + rng.uniform(0.0, 0.02))],
      [16, price * (0.905 + rng.uniform(0.0, 0.025))],
      [20, price * (0.965 + rng.uniform(0.0, 0.02))],
      [25, price * (1.045 + rng.uniform(0.0, 0.035))],
      [28, price * 1.015],
    ];
    const curve = interpolate(anchors, n);
    const phase = rng.uniform(0, Math.PI * 2);
    for (let i = 0; i < n - 1; i += 1) {
      const jitter = 1 + 0.008 * Math.sin(i * 1.2 + phase) + (rng.random() - 0.5) * 0.007;
      const val = Math.min(price * 1.22, Math.max(price * 0.86, curve[i] * jitter));
      values.push(roundTo(val, 2));
    }
    const priorMin = Math.min(...values);
    if (priorMin > price * 0.965) {
      const scale = (price * 0.94) / Math.max(priorMin, 0.01);
      for (let i = 0; i < values.length; i += 1) values[i] = roundTo(values[i] * scale, 2);
    }
    values.push(roundTo(price, 2));
  }
  return values;
}
