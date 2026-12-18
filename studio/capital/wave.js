// Curved strips of polished threads. Each cross section twists in Y/Z
// around a shared spine. A moving highlight travels across the fibres.
function createRibbons(canvas) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return () => {};
  const mix = (a, b, k) => a + (b - a) * k;
  const { sin, cos, min, max, exp, PI } = Math;
  const smooth = (u) => {
    const t = max(0, min(1, u));
    return t * t * (3 - 2 * t);
  };
  const pulse = (a) => exp(-a * a);
  let w, h, scale, strands, frame;
  function resize() {
    w = innerWidth;
    h = innerHeight;
    scale = min(2, devicePixelRatio, 1920 / w, 1300 / h);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    frame = ctx.createImageData(canvas.width, canvas.height);
    strands = w < 660 ? 64 : 132;
  }
  resize();
  function paint({ x, y, fade, side, low, end, scroll }, time) {
    if (w !== innerWidth || h !== innerHeight) resize();
    if (end >= 1) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    frame.data.fill(0);
    const t = time * 0.52,
      drift = sin(t),
      phone = w <= 800;
    const size = min(w * 0.64, h);
    const span = max(0.065, 1 - x);
    const intensity = (1 - end) * mix(1, phone ? 0.42 : 0.84, fade);

    function section(r, layer) {
      const f = r * PI * 2,
        u = (r - x) / span;
      const near = smooth((u + 0.04) * 1.02),
        left = smooth((x - r) / 0.16);
      const edge = u >= 0;
      const under = layer === 1;
      const a = f * 1.35 + 0.32 + t * 0.21 + scroll * 0.78;
      // The flat graph fans outward from one point. Rotate the cross
      // sections gradually so that folds in the surface catch the light.
      const curve = under
        ? 0.1 * cos(22 * r + t * 0.37) - 0.048
        : 0.118 * sin(17 * r + t * 0.35 - 1.11);
      const rise = (0.287 + 0.027 * drift) * smooth(u * 1.1);
      const pad = 0.26 * smooth((r - 0.145) * 6) * smooth((x - r) * 6);
      const base =
        y * h +
        size * ((curve + pad) * left - rise) -
        (w <= 550 && under
          ? size * left * (0.32 + pad + curve + 0.078 * cos(f + t * 0.4))
          : 0);
      const loop =
        0.54 +
        0.143 * sin(f * 1.08 + scroll * 1.55 + t * 0.42) +
        side * (r - 0.5) * 0.49 +
        low * 0.1;
      const centerY = mix(base, h * loop, fade);
      const open = mix(near + left, 1, fade);
      const width =
        size * (0.142 + 0.044 * sin(f * 1.72 + 1.6 + drift * 0.7)) * open;
      const bend = 0.045 * size * open * cos(f * 1.23 + t * 0.45 + scroll);
      const z = width * (cos(a) + (under ? -0.64 : 0));
      // Round off the outer crest and let a darker silk layer fall below.
      const rightY = (under ? 0.235 : 0.005) * near * size;
      const leftY = (under ? 0.092 : 0.005) * left * size;
      const off = mix(
        rightY + leftY,
        under ? size * (0.117 + 0.11 * cos(f * 1.76 - t * 0.59 + scroll)) : 0,
        fade,
      );
      const rightWidth = size * near * (under ? 0.075 : 0.21 + 0.024 * sin(t));
      const leftWidth =
        width * sin(f * 1.8 + 0.58 + drift * 0.46 + (under ? 2 : 0));
      const hWidth = mix(
        edge ? rightWidth : leftWidth,
        width * sin(a + (under ? 1.55 : 0)),
        fade,
      );
      return { x: w * r, y: centerY + off, a: hWidth, b: bend, z };
    }
    // Shade the weave at 48 points per thread. Rasterize down each column
    // once instead of stroking hundreds of full-width paths on every frame.
    const { width: W, height: H, data } = frame;
    const steps = 48;
    function ribbon(layer) {
      const under = layer === 1,
        n = under ? Math.round(strands * 0.62) : strands;
      const stride = n + 1;
      const light = new Float32Array((steps + 1) * stride);
      const violet = new Float32Array(stride);
      const grain = new Float32Array(stride);
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * 2 - 1;
        grain[i] = 0.62 + 0.2 * sin(i * 2.025) + 0.17 * cos(i * 4.01);
        violet[i] = pulse((s + (under ? 0.42 : 0.11)) / 0.137);
        for (let k = 0; k <= steps; k++) {
          const a =
            (k / steps) * 14.2 +
            1.35 +
            sin(t * 0.72) * 0.78 +
            scroll * 0.35 +
            layer * 2.6;
          const b = (k / steps) * 23 + sin(t) * 0.5 + layer * 4 + scroll;
          light[k * stride + i] =
            (0.22 +
              1.17 * pulse(cos(a + s * 1.4) * 2.65) +
              0.83 * pulse(cos(b + s * 0.5) * 3.3)) *
            (0.87 + 0.22 * sin(s * 8 + a));
        }
      }
      for (let col = 0; col < W; col++) {
        const r = col / W,
          pos = r * steps,
          idx = Math.floor(pos),
          k = pos - idx;
        const center =
          w <= 550 && under
            ? 0.42
            : smooth((r - 0.17) * 8) * smooth((0.83 - r) * 8);
        const copy = smooth(((side > 0 ? r : 1 - r) - 0.36) * 4.7);
        const alpha =
          255 *
          intensity *
          max(0, 1 - center * (1 - fade) - 0.986 * copy * Math.abs(side)) *
          (under ? 0.74 : 1);
        if (alpha < 1) continue;
        const v = section(r, layer);
        let prev = 0;
        for (let i = 0; i <= n; i++) {
          const s = (i / n) * 2 - 1;
          const bulge = v.b * (1 - s * s),
            depth = v.z * s + bulge;
          const yy =
            (v.y + (v.a * s + bulge) * (1 + (depth / size) * 0.63)) * scale;
          if (i === 0) {
            prev = yy;
            continue;
          }
          const top = min(prev, yy),
            bot = max(prev, yy);
          prev = yy;
          const from = max(0, Math.floor(top)),
            until = min(H, Math.floor(bot));
          if (until <= from) continue;
          const p = idx * stride + i;
          const l = mix(light[p], light[p + stride], k);
          const glint = violet[i];
          const diffuse = 18 + l * 67;
          const radius = max(1.15, (bot - top) * 0.52);
          for (let j = from; j < until; j++) {
            const offset = 4 * (W * j + col);
            const spec = max(
              0,
              1 - Math.abs(j + 0.5 - (top + bot) * 0.5) / radius,
            );
            const level = diffuse + l * grain[i] * (48 + 148 * spec);
            data[offset] = level + glint * 85;
            data[offset + 1] = level * 0.98 + glint * 34;
            data[offset + 2] = level * 1.05 + 13 + glint * 167;
            data[offset + 3] = alpha;
          }
        }
        if (!under) {
          // A coherent optical fibre peels off the graph at the screen rim.
          const bulge = v.b * (1 - 0.11 * 0.11);
          const lead =
            (v.y +
              (-0.11 * v.a + bulge) *
                (1 + ((-0.11 * v.z + bulge) / size) * 0.63)) *
            scale;
          const width = scale * (phone ? 0.72 : 1.04);
          const glow = pulse((r - x) / 0.06);
          for (
            let j = max(0, Math.floor(lead - 15 * width));
            j < min(H, lead + 15 * width);
            j++
          ) {
            const d = (j + 0.5 - lead) / width,
              shine = pulse(d) + 0.44 * pulse(d / 3) + 0.19 * pulse(d / 8);
            const offset = (W * j + col) * 4;
            data[offset] += shine * (127 + glow * 54);
            data[offset + 1] += shine * (75 + glow * 90);
            data[offset + 2] += shine * 220;
            data[offset + 3] = max(data[offset + 3], alpha * min(1, shine));
          }
        }
      }
    }
    ribbon(1);
    ribbon(0);
    ctx.putImageData(frame, 0, 0);
  }
  return paint;
}
