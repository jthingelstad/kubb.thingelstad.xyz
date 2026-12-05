// /engine/'s pieces in 3D: each kubb set's kubb, king and baton as the engine models
// them, from the file the build writes (tools/pieces.mjs: `wood.piece` and `wood.sets`
// of the newest carried engine). Plain WebGL, no library: each piece is one mesh, its
// paint (a base colour with flat areas over it) a picture on its surface. Drag to turn,
// pinch or scroll to come closer. It turns by itself only while in view, and never for
// someone whose device asks for less motion. Without WebGL or this script the section
// keeps its words and its picture's fallback text.
(() => {
  const root = document.querySelector("[data-pieces]");
  if (!root) return;
  const canvas = root.querySelector("canvas");
  const status = root.querySelector("[data-pieces-status]");
  const chips = root.querySelector("[data-pieces-sets]");
  const views = root.querySelector("[data-pieces-views]");
  const gl =
    canvas.getContext("webgl", { antialias: true, alpha: false }) || null;
  const say = (text) => {
    if (status) {
      status.textContent = text;
      status.hidden = !text;
    }
  };
  if (!gl) {
    say("This browser cannot draw the pieces in 3D.");
    return;
  }

  // ---- shaders: one for the wood (lit by a low sun and the sky), one for the ground
  const VS = `attribute vec3 p; attribute vec3 n; attribute vec2 uv;
uniform mat4 mvp; uniform mat4 model;
varying vec3 vn; varying vec2 vuv; varying vec3 vp;
void main(){ vec4 w = model * vec4(p, 1.0); vp = w.xyz;
  vn = mat3(model) * n; vuv = uv; gl_Position = mvp * w; }`;
  const FS = `precision mediump float;
varying vec3 vn; varying vec2 vuv; varying vec3 vp;
uniform sampler2D tex; uniform vec3 sun; uniform vec3 eye; uniform float lit; uniform float rough;
void main(){ vec3 c = texture2D(tex, vuv).rgb; c = pow(c, vec3(2.2));
  vec3 n = normalize(vn); float d = max(dot(n, sun), 0.0);
  float sky = 0.5 + 0.5 * n.z;
  vec3 h = normalize(sun + normalize(eye - vp));
  float s = pow(max(dot(n, h), 0.0), 40.0) * (1.0 - rough) * 0.6;
  vec3 light = vec3(1.0, 0.95, 0.86) * d * 0.95 + mix(vec3(0.20, 0.24, 0.16), vec3(0.42, 0.44, 0.46), sky);
  vec3 col = mix(c, c * light + s, lit);
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0); }`;
  const GVS = `attribute vec3 p; uniform mat4 mvp; varying vec2 g;
void main(){ g = p.xy; gl_Position = mvp * vec4(p, 1.0); }`;
  const GFS = `precision mediump float; varying vec2 g;
uniform vec3 near; uniform vec3 far; uniform vec4 blobs[17]; uniform int count;
void main(){ float r = length(g); vec3 c = mix(near, far, smoothstep(0.2, 1.6, r));
  float shade = 0.0;
  for (int i = 0; i < 17; i++) { if (i >= count) break; vec4 b = blobs[i];
    vec2 q = (g - b.xy) / b.zw; shade = max(shade, 1.0 - smoothstep(0.35, 1.0, length(q))); }
  c *= 1.0 - 0.42 * shade;
  gl_FragColor = vec4(c, 1.0); }`;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, "");
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u, a: (name) => gl.getAttribLocation(p, name) };
  };
  let wood, ground;
  try {
    wood = program(VS, FS);
    ground = program(GVS, GFS);
  } catch {
    say("This browser cannot draw the pieces in 3D.");
    return;
  }

  // ---- small matrix helpers (column major, as WebGL reads them)
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
        o[i * 4 + j] = s;
      }
    return o;
  };
  const perspective = (fovy, aspect, near, far) => {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect,
      0,
      0,
      0,
      0,
      f,
      0,
      0,
      0,
      0,
      (far + near) * nf,
      -1,
      0,
      0,
      2 * far * near * nf,
      0,
    ]);
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lookAt = (eye, at, up) => {
    const z = unit(sub(eye, at));
    const x = unit(cross(up, z));
    const y = cross(z, x);
    return new Float32Array([
      x[0],
      y[0],
      z[0],
      0,
      x[1],
      y[1],
      z[1],
      0,
      x[2],
      y[2],
      z[2],
      0,
      -dot(x, eye),
      -dot(y, eye),
      -dot(z, eye),
      1,
    ]);
  };
  // a piece's place: turned `yaw` about the vertical, lying (its long axis along x) or
  // standing, raised `lift`, at (x, y)
  const placeAt = (x, y, lift, yaw, lying) => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // lying: the engine's long axis (z) along x
    const r = lying
      ? [0, 0, -1, 0, 1, 0, 1, 0, 0]
      : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const m = new Float32Array(16);
    for (let col = 0; col < 3; col++) {
      const vx = r[col * 3];
      const vy = r[col * 3 + 1];
      m[col * 4] = c * vx - s * vy;
      m[col * 4 + 1] = s * vx + c * vy;
      m[col * 4 + 2] = r[col * 3 + 2];
    }
    m[12] = x;
    m[13] = y;
    m[14] = lift;
    m[15] = 1;
    return m;
  };

  // ---- the engine's pieces
  let data = null;
  const meshes = {};
  const hex = (n) => `#${n.toString(16).padStart(6, "0")}`;
  const upload = (kind) => {
    const m = data.meshes[kind];
    const buf = (arr, target, Type) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, new Type(arr), gl.STATIC_DRAW);
      return b;
    };
    // the triangles grouped by part (0 sides, 1 top, 2 foot), each part drawn with its
    // own picture
    const byPart = [[], [], []];
    for (let t = 0; t < m.parts.length; t++)
      byPart[m.parts[t]].push(
        m.indices[3 * t],
        m.indices[3 * t + 1],
        m.indices[3 * t + 2],
      );
    const ranges = [];
    const all = [];
    byPart.forEach((list, part) => {
      if (!list.length) return;
      ranges.push({ part, start: all.length, count: list.length });
      all.push(...list);
    });
    meshes[kind] = {
      p: buf(m.positions, gl.ARRAY_BUFFER, Float32Array),
      n: buf(m.normals, gl.ARRAY_BUFFER, Float32Array),
      uv: buf(m.uvs, gl.ARRAY_BUFFER, Float32Array),
      i: buf(all, gl.ELEMENT_ARRAY_BUFFER, Uint16Array),
      ranges,
    };
  };
  // one part's picture: its base colour, then each area [u0, u1, v0, v1, rgb] over it
  const textures = new Map();
  const picture = (part, tall) => {
    const key = JSON.stringify(part) + tall;
    if (textures.has(key)) return textures.get(key);
    const w = 512;
    const h = Math.min(1024, Math.max(64, Math.round(w * tall)));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = hex(part.base);
    g.fillRect(0, 0, w, h);
    for (const [u0, u1, v0, v1, rgb] of part.rects) {
      g.fillStyle = hex(rgb);
      g.fillRect(u0 * w, (1 - v1) * h, (u1 - u0) * w, (v1 - v0) * h);
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textures.set(key, t);
    return t;
  };

  // what is on the ground: the three pieces side by side, or a whole set as it comes
  // out of its bag (ten kubbs, the king, six batons)
  const state = { set: "usa", view: "three" };
  const layout = () => {
    const sz = data.sizes;
    const out = [];
    const stand = (kind, x, y, yaw = 0) =>
      out.push({ kind, m: placeAt(x, y, sz[kind].h / 2, yaw, false), x, y });
    const lie = (kind, x, y, yaw = 0) =>
      out.push({
        kind,
        m: placeAt(
          x,
          y,
          kind === "baton" ? sz.baton.r : sz[kind].w / 2,
          yaw,
          true,
        ),
        x,
        y,
        lying: true,
        yaw,
      });
    if (state.view === "three") {
      stand("kubb", -0.15, 0, 0.3);
      stand("king", 0, 0, 0.15);
      lie("baton", 0.17, 0.02, Math.PI / 2 - 0.25);
    } else {
      for (let i = 0; i < 10; i++)
        stand(
          "kubb",
          ((i % 5) - 2) * 0.11,
          i < 5 ? -0.26 : 0.26,
          0.2 * (i % 3),
        );
      stand("king", 0, 0, 0.2);
      for (let i = 0; i < 6; i++) lie("baton", 0.42, (i - 2.5) * 0.07, 0);
    }
    return out;
  };

  // ---- the camera: it orbits the middle; drag turns it, pinch or scroll moves it
  const cam = { yaw: -0.9, pitch: 0.42, dist: 0.85 };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let inView = false;
  let touched = 0; // when the viewer last turned it (ms): it waits before turning itself

  const draw = () => {
    if (!data) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.62, 0.78, 0.84, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    const far = state.view === "set" ? 1.55 : 1;
    const at = [
      state.view === "set" ? 0.08 : 0,
      0,
      state.view === "set" ? 0.04 : 0.1,
    ];
    // a tall, narrow stage (a phone) stands further back to keep the pieces in
    const d = cam.dist * far * Math.max(1, 1.1 / (w / h));
    const eye = [
      at[0] + d * Math.cos(cam.pitch) * Math.cos(cam.yaw),
      at[1] + d * Math.cos(cam.pitch) * Math.sin(cam.yaw),
      at[2] + d * Math.sin(cam.pitch),
    ];
    const vp = mul(
      perspective(0.6, w / h, 0.02, 20),
      lookAt(eye, at, [0, 0, 1]),
    );
    const pieces = layout();

    // the ground, with a soft shade under each piece
    gl.useProgram(ground.p);
    gl.uniformMatrix4fv(ground.u.mvp, false, vp);
    gl.uniform3f(ground.u.near, 0.37, 0.64, 0.24);
    gl.uniform3f(ground.u.far, 0.62, 0.78, 0.84);
    const blobs = new Float32Array(17 * 4);
    pieces.slice(0, 17).forEach((pc, i) => {
      const sz = data.sizes[pc.kind];
      const half = pc.kind === "baton" ? sz.length / 2 : sz.w / 2;
      const thin = pc.kind === "baton" ? sz.r : sz.w / 2;
      // the shade lies a little away from the sun, longer for the tall king
      const reach = pc.kind === "king" ? 0.05 : 0.025;
      const along = pc.lying && Math.abs(Math.cos(pc.yaw)) < 0.5;
      blobs.set(
        [
          pc.x + reach * 0.6,
          pc.y + reach * 0.8,
          (pc.lying && !along ? half : thin) * 1.7 + reach,
          (pc.lying && along ? half : thin) * 1.7 + reach,
        ],
        i * 4,
      );
    });
    gl.uniform4fv(ground.u.blobs, blobs);
    gl.uniform1i(ground.u.count, Math.min(17, pieces.length));
    const gp = ground.a("p");
    gl.bindBuffer(gl.ARRAY_BUFFER, groundQuad);
    gl.enableVertexAttribArray(gp);
    gl.vertexAttribPointer(gp, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(gp);

    // the wood
    gl.useProgram(wood.p);
    gl.uniform3fv(wood.u.sun, unit([0.55, 0.75, 1.1]));
    gl.uniform3fv(wood.u.eye, eye);
    const ap = wood.a("p");
    const an = wood.a("n");
    const auv = wood.a("uv");
    for (const pc of pieces) {
      const mesh = meshes[pc.kind];
      const paint = data.paints[state.set][pc.kind];
      const sz = data.sizes[pc.kind];
      gl.uniformMatrix4fv(wood.u.model, false, pc.m);
      gl.uniformMatrix4fv(wood.u.mvp, false, vp);
      gl.uniform1f(wood.u.lit, paint.light === "unlit" ? 0 : 1);
      gl.uniform1f(wood.u.rough, paint.roughness ?? 0.75);
      for (const [buf, loc, size] of [
        [mesh.p, ap, 3],
        [mesh.n, an, 3],
        [mesh.uv, auv, 2],
      ]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.i);
      const round = pc.kind === "baton" ? 2 * Math.PI * sz.r : 4 * sz.w;
      const tall = pc.kind === "baton" ? sz.length : sz.h;
      for (const r of mesh.ranges) {
        const part =
          r.part === 0
            ? paint.sides
            : (r.part === 1 ? paint.top : paint.foot) || paint.sides;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, picture(part, r.part ? 1 : tall / round));
        gl.uniform1i(wood.u.tex, 0);
        gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_SHORT, r.start * 2);
      }
    }
  };

  const groundQuad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, groundQuad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-4, -4, 0, 4, -4, 0, -4, 4, 0, 4, 4, 0]),
    gl.STATIC_DRAW,
  );

  let frame = 0;
  let last = 0;
  let wake = 0; // the timer that starts the turning again after a pause
  const tick = (t) => {
    frame = 0;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    const turning = inView && !reduce.matches && t - touched > 2500;
    if (turning) cam.yaw += dt * 0.25;
    draw();
    if (turning) frame = requestAnimationFrame(tick);
    else {
      last = 0;
      // paused by a touch, a key or the wheel: wake when the pause is over
      if (inView && !reduce.matches && !pointers.size) {
        clearTimeout(wake);
        wake = setTimeout(redraw, Math.max(0, 2500 - (t - touched)) + 50);
      }
    }
  };
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  // drag to turn, two fingers or the wheel to come closer; on a touch screen an up or
  // down swipe still scrolls the page (touch-action: pan-y), sideways turns
  const pointers = new Map();
  let pinch = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    touched = performance.now();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
    touched = performance.now();
    redraw();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointermove", (e) => {
    const was = pointers.get(e.pointerId);
    if (!was) return;
    touched = performance.now();
    if (pointers.size === 1) {
      cam.yaw -= (e.clientX - was[0]) * 0.008;
      cam.pitch = Math.min(
        1.3,
        Math.max(0.08, cam.pitch + (e.clientY - was[1]) * 0.006),
      );
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const span = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch)
        cam.dist = Math.min(2.4, Math.max(0.3, cam.dist * (pinch / span)));
      pinch = span;
    }
    redraw();
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      touched = performance.now();
      cam.dist = Math.min(
        2.4,
        Math.max(0.3, cam.dist * Math.exp(e.deltaY * 0.001)),
      );
      redraw();
    },
    { passive: false },
  );
  // the keyboard turns it too
  canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -0.15, ArrowRight: 0.15 }[e.key];
    if (step == null) return;
    e.preventDefault();
    touched = performance.now();
    cam.yaw += step;
    redraw();
  });

  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) redraw();
  }).observe(canvas);
  reduce.addEventListener("change", redraw);
  new ResizeObserver(redraw).observe(canvas);

  const press = (box, attr, value) => {
    for (const b of box.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.dataset[attr] === value));
  };
  chips.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-set]");
    if (!b) return;
    state.set = b.dataset.set;
    press(chips, "set", state.set);
    redraw();
  });
  views?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (!b) return;
    state.view = b.dataset.view;
    press(views, "view", state.view);
    redraw();
  });

  fetch(root.dataset.pieces)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((j) => {
      data = j;
      if (!data.paints[state.set]) state.set = data.sets[0].id;
      press(chips, "set", state.set);
      for (const kind of Object.keys(data.meshes)) upload(kind);
      say("");
      redraw();
    })
    .catch(() => say("The pieces did not load."));
})();
