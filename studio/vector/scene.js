// Camera space: the phone is 1.46 units tall, lens at (0, 0, 5).
// The screen and body share the same rounded-rectangle contour.
export function studio(canvas) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(kind, src) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  shader(
    gl.VERTEX_SHADER,
    `
 layout(location=0) in vec3 vertex;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec2 uv;
 uniform mat3 rotation;
 uniform vec3 shift;
 uniform float size;
 out vec2 tex; out vec3 pos; out vec3 n;
 void main(){
  tex=uv; pos=shift+size*rotation*vertex; n=rotation*normal;
  gl_Position=vec4(pos.xy, -pos.z*.36, 1.-pos.z*.2);
 }`,
  );
  shader(
    gl.FRAGMENT_SHADER,
    `
 in vec2 tex;in vec3 n;in vec3 pos;
 uniform sampler2D screen;
 uniform int material;
 uniform float day;
 uniform float light;
 out vec4 color;
 const vec3 lilac=vec3(.61,.39,1.);
 float strip(float v,float width){return 1.-smoothstep(0.,width,abs(v));}
 vec3 room(vec3 r){
   float u=r.y+.45*r.x-.22*r.z + light;
   float v=r.x-.46*r.z+light;
   vec3 c=vec3(.04,.041,.072)+day*vec3(.21,.21,.23);
   c+=vec3(.63,.62,.7)*strip(u-.51,.48);
   c+=vec3(1.,.99,1.)*(strip(u-.74,.12)+.8*strip(u+.91,.25));
   c+=vec3(.95,.91,1.)*(.92*strip(v-.55,.13)+.52*strip(v+.68,.28));
   c+=lilac*(.38*strip(u+.45,.45)+.82*strip(u+.57,.105)+.3*strip(v+.96,.13));
   c*=1.-.84*strip(u-.15,.16);
   return c;
 }
 void main(){
  vec3 N=normalize(n), eye=normalize(vec3(0.,0.,5.)-pos);
  if(material==1){
   vec3 rgb=texture(screen,tex).rgb;
   float shine=strip(pos.x+pos.y*.64+light-.66,.49);
   color=vec4(rgb+vec3(.105,.095,.13)*shine,1.);
   return;
  }
  float edge=pow(1.-clamp(abs(dot(N,eye)),0.,1.),3.);
  vec3 r=reflect(-eye,N);
  vec3 c=room(r);
  if(material==2){
    float s=tex.y;
    float phase=65.*s;
    float grain=sin(phase);
    float aa=1.-smoothstep(.6,3.,fwidth(phase));
    float face=abs(sin(s));
    float bezel=smoothstep(.92,.995,face);
    float stripe=strip(sin(s-.97),.09);
    c=mix(c,room(normalize(r+vec3(0.,grain*.075,0.))),aa*.67);
    c*=.81+aa*.24*grain+.14*bezel;
    c+=lilac*(.38*stripe+.12*face);
    c+=vec3(.64,.55,.81)*strip(sin(s-1.11),.035);
    c*=.42+.58*smoothstep(-.8,.12,pos.z);
    c*=.67+.33*smoothstep(.1,.53,abs(pos.x));
  }
  if(material==3)c=vec3(.031,.029,.047)+.044*c;
  if(material==4)c=vec3(.67,.52,1.)+.38*c;
  if(material==5)c=mix(.4*c+lilac*.48,vec3(.88,.77,1.),edge);
  color=vec4(c+edge*.18,1.);
 }`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const rotation = uniform("rotation"),
    shift = uniform("shift"),
    size = uniform("size"),
    material = uniform("material"),
    day = uniform("day"),
    light = uniform("light");
  const { cos, sin, PI, hypot } = Math;
  const tau = PI * 2;
  // Column-major rotation around the local X, Y, then world Z axes.
  function pose(x, y, z, offset = [0, 0, 0], scale = 1) {
    const a = cos(x),
      b = sin(x),
      c = cos(y),
      d = sin(y),
      e = cos(z),
      f = sin(z);
    gl.uniformMatrix3fv(rotation, false, [
      e * c,
      f * c,
      -d,
      e * d * b - f * a,
      f * d * b + e * a,
      c * b,
      e * d * a + f * b,
      f * d * a - e * b,
      c * a,
    ]);
    gl.uniform3fv(shift, offset);
    gl.uniform1f(size, scale);
  }
  function surface(cols, rows, sample, metal = 0) {
    const data = [],
      ids = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        const [p, n, t] = sample(u, v);
        data.push(...p, ...n, ...t);
        if (i && j) {
          const k = j * (cols + 1) + i;
          ids.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
        }
      }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array(ids),
      gl.STATIC_DRAW,
    );
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, k === 2 ? 2 : 3, gl.FLOAT, false, 32, k * 12);
    }
    return () => {
      gl.uniform1i(material, metal);
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, ids.length, gl.UNSIGNED_SHORT, 0);
    };
  }
  function contour(u, w, h, r) {
    const part = (u % 1) * 4,
      corner = Math.min(3, Math.floor(part));
    const angle =
      ((corner + Math.min(1, ((part - corner) * 16) / 15)) * PI) / 2;
    const x = cos(angle),
      y = sin(angle);
    return [
      (corner === 0 || corner === 3 ? 1 : -1) * (w - r) + r * x,
      (corner < 2 ? 1 : -1) * (h - r) + r * y,
      x,
      y,
    ];
  }
  function slab(w, h, r, front, back, lip, kind) {
    return surface(
      64,
      10,
      (u, v) => {
        const a = (v - 0.5) * PI;
        const d = lip * (1 - cos(a));
        const [x, y, nx, ny] = contour(u, w - d, h - d, r - d);
        return [
          [x, y, (v <= 0.5 ? back + lip : front - lip) + lip * sin(a)],
          [nx * cos(a), ny * cos(a), sin(a)],
          [u, v],
        ];
      },
      kind,
    );
  }
  function panel(w, h, r, z, kind) {
    return surface(
      64,
      1,
      (u, v) => {
        const [x, y] = contour(u, w, h, r);
        return [
          [x * v, y * v, z],
          [0, 0, 1],
          [0.5 + (x * v) / (2 * w), 0.5 - (y * v) / (2 * h)],
        ];
      },
      kind,
    );
  }
  const shell = slab(0.35, 0.73, 0.106, 0.028, -0.057, 0.012, 0);
  const border = panel(0.339, 0.719, 0.095, 0.029, 3);
  const display = panel(0.321, 0.6945, 0.078, 0.03, 1);
  const side = slab(0.006, 0.069, 0.005, 0.012, -0.017, 0.003, 0);
  const ball = surface(40, 24, (u, v) => {
    const a = u * tau,
      b = (v - 0.5) * PI,
      p = [cos(a) * cos(b), sin(a) * cos(b), sin(b)];
    return [p, p, [a, b]];
  });
  const unit = (a) => a.map((x) => x / hypot(...a));
  const diff = (a, b) => a.map((x, i) => x - b[i]);
  const cross = ([a, b, c], [d, e, f]) => [
    b * f - c * e,
    c * d - a * f,
    a * e - b * d,
  ];
  // Twisted elliptical cross-section along a bent orbit. Finite differences
  // produce the actual surface normal, including the twists at the ends.
  function orbit(radius, width, depth, kind) {
    function spine(t) {
      return [
        radius * cos(t),
        0.51 * sin(t) - 0.085 + 0.085 * sin(2 * t + 0.45),
        -0.74 * sin(t),
      ];
    }
    function point(t, s) {
      const p = spine(t),
        tangent = unit(diff(spine(t + 0.001), p));
      const axis = unit(cross(tangent, [0, 0.82, 0.57])),
        other = cross(tangent, axis);
      const roll = 1.12 + 0.78 * sin(2 * t + 0.5) + 0.52 * cos(3 * t);
      const w = width * cos(s),
        h = depth * sin(s);
      return p.map(
        (x, i) =>
          x +
          axis[i] * (w * cos(roll) - h * sin(roll)) +
          other[i] * (w * sin(roll) + h * cos(roll)),
      );
    }
    return surface(
      192,
      kind === 4 ? 6 : 36,
      (u, v) => {
        const t = u * tau,
          s = v * tau,
          p = point(t, s);
        return [
          p,
          unit(
            cross(diff(point(t + 0.001, s), p), diff(point(t, s + 0.001), p)),
          ),
          [t, s],
        ];
      },
      kind,
    );
  }
  const band = orbit(0.781, 0.148, 0.037, 2);
  const wire = orbit(0.903, 0.003, 0.003, 4);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  function image(img) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function draw(x, y, progress, time, bright) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(day, bright ? 1 : 0);
    gl.uniform1f(light, x * 0.14 + 0.055 * sin(time * 0.8));
    const a = -0.1 + 0.1 * y,
      b = 0.32 + 0.32 * x - 0.58 * progress,
      c = -0.19 + 0.03 * sin(time * 0.6) + 0.45 * progress;
    const scale = 1 - 0.12 * progress;
    const lift = 0.012 * sin(time);
    pose(a, b, c, [0, lift, 0], scale);
    shell();
    border();
    display();
    for (const pos of [0.22, 0.054]) {
      const x = -0.353;
      pose(
        a,
        b,
        c,
        [
          (cos(c) * cos(b) * x +
            (cos(c) * sin(b) * sin(a) - sin(c) * cos(a)) * pos) *
            scale,
          lift +
            (sin(c) * cos(b) * x +
              (sin(c) * sin(b) * sin(a) + cos(c) * cos(a)) * pos) *
              scale,
          (-sin(b) * x + cos(b) * sin(a) * pos) * scale,
        ],
        scale,
      );
      side();
    }
    const tilt = 0.41 + 0.06 * sin(time * 0.44) + 0.095 * x + progress * 0.27;
    pose(0.064 * y, 0.055 * x, tilt, [-0.052, 0.01, 0], 0.98);
    band();
    pose(0.07 * y + 0.08, 0.045 * x, tilt + 0.09, [-0.052, 0.055, 0], 0.97);
    wire();
    for (const [px, py, r] of [
      [-0.61, 0.48, 0.079],
      [0.74, -0.62, 0.058],
      [-0.76, 0.26, 0.02],
    ]) {
      pose(
        0,
        0,
        0,
        [px + 0.026 * x, py + 0.033 * sin(time + px * 5) + 0.032 * y, 0.06],
        r,
      );
      ball();
    }
  }
  return { image, draw };
}
