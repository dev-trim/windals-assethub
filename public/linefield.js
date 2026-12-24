// Raw WebGL 80-row perspective telemetry line field with true depth-tested curtains
(function () {
  const ROWS = 80;
  const COLS = 200;
  const WIDTH = 7.2;
  const DEPTH = 10.4;
  const MAX_RUNS = 18;

  function mat4Perspective(fov, aspect, near, far) {
    const f = 1.0 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4LookAt(eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz);
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz);
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Invert(m) {
    const inv = new Float32Array(16);
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    let det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
    if (!det) return null;
    det = 1.0 / det;
    for (let i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  }

  function unprojectGround(ndcX, ndcY, invVP) {
    function mulPoint(x, y, z) {
      const w = invVP[3]*x + invVP[7]*y + invVP[11]*z + invVP[15];
      return [
        (invVP[0]*x + invVP[4]*y + invVP[8]*z + invVP[12]) / w,
        (invVP[1]*x + invVP[5]*y + invVP[9]*z + invVP[13]) / w,
        (invVP[2]*x + invVP[6]*y + invVP[10]*z + invVP[14]) / w
      ];
    }
    const pNear = mulPoint(ndcX, ndcY, -1);
    const pFar = mulPoint(ndcX, ndcY, 1);
    const dy = pFar[1] - pNear[1];
    if (Math.abs(dy) < 1e-5) return null;
    const t = -pNear[1] / dy;
    if (t < 0) return null;
    const wx = pNear[0] + (pFar[0] - pNear[0]) * t;
    const wz = pNear[2] + (pFar[2] - pNear[2]) * t;
    const u = wx / WIDTH + 0.5;
    const r = -wz / DEPTH;
    return [u, r];
  }

  const SHARED_HEIGHT_GLSL = `
    uniform float uTime;
    uniform vec4 uRuns[${MAX_RUNS}];
    uniform vec3 uPointer;
    uniform float uWidth;
    uniform float uDepth;

    void evalField(float u, float r, out float y, out float glow, out float amberMix) {
      float wx = (u - 0.5) * uWidth;
      float wz = -r * uDepth;

      y = 0.09 * sin(wx * 1.15 + uTime * 0.45) * cos(wz * 0.42 - uTime * 0.25)
        + 0.055 * sin(wx * 2.2 - wz * 0.75 + uTime * 0.6)
        + 0.035 * cos(wz * 1.35 + uTime * 0.35);

      glow = 0.0;
      amberMix = 0.0;
      float rowIdx = r * ${ROWS.toFixed(1)};

      for (int i = 0; i < ${MAX_RUNS}; i++) {
        vec4 run = uRuns[i];
        float dr = rowIdx - run.x;
        if (abs(dr) < 1.6) {
          float du = u - run.y;
          float rowMask = exp(-(dr * dr) / 0.32);
          float spike = exp(-(du * du) / (0.04 * 0.04)) * rowMask;
          float pulse = run.z > 0.5 ? (0.85 + 0.15 * sin(uTime * 11.0)) : 1.0;
          y += 0.34 * spike * pulse;
          float g = spike * pulse;
          if (g > glow) {
            glow = g;
            amberMix = run.z;
          }
        }
      }

      if (uPointer.z > 0.001) {
        float pdu = (u - uPointer.x) * 1.4;
        float pdr = (r - uPointer.y) * 1.9;
        float lift = exp(-(pdu * pdu + pdr * pdr) / 0.028) * uPointer.z;
        y += 0.55 * lift;
        glow = max(glow, lift * 0.45);
      }
    }
  `;

  const CURTAIN_VS = `
    attribute vec3 aPos; // u, r, isBottom (0 or 1)
    uniform mat4 uVP;
    varying float vDepth;
    varying float vGlow;
    varying float vAmber;
    varying float vBottom;
    ${SHARED_HEIGHT_GLSL}
    void main() {
      float y, glow, amber;
      evalField(aPos.x, aPos.y, y, glow, amber);
      float finalY = mix(y, -2.0, aPos.z);
      vec3 world = vec3((aPos.x - 0.5) * uWidth, finalY, -aPos.y * uDepth);
      vDepth = aPos.y;
      vGlow = glow;
      vAmber = amber;
      vBottom = aPos.z;
      gl_Position = uVP * vec4(world, 1.0);
    }
  `;

  const CURTAIN_FS = `
    precision mediump float;
    varying float vDepth;
    varying float vGlow;
    varying float vAmber;
    varying float vBottom;
    void main() {
      float nearFade = 1.0 - smoothstep(0.0, 0.85, vDepth);
      float topFade = 1.0 - vBottom * 0.92;
      vec3 baseCol = vec3(0.015, 0.035, 0.085) * nearFade * topFade;
      vec3 runCol = mix(vec3(0.12, 0.30, 0.65), vec3(0.65, 0.42, 0.08), vAmber);
      vec3 col = baseCol + runCol * vGlow * 0.42 * (1.0 - vBottom * 0.8);
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const RIBBON_VS = `
    attribute vec3 aRibbon; // u, r, side (-1 or +1)
    uniform mat4 uVP;
    uniform vec2 uViewport;
    uniform float uDpr;
    varying float vDepth;
    varying float vGlow;
    varying float vAmber;
    ${SHARED_HEIGHT_GLSL}
    void main() {
      float y0, glow, amber;
      evalField(aRibbon.x, aRibbon.y, y0, glow, amber);
      float uNext = min(1.0, aRibbon.x + ${(1 / COLS).toFixed(6)});
      float y1, g1, a1;
      evalField(uNext, aRibbon.y, y1, g1, a1);

      vec4 w0 = vec4((aRibbon.x - 0.5) * uWidth, y0, -aRibbon.y * uDepth, 1.0);
      vec4 w1 = vec4((uNext - 0.5) * uWidth, y1, -aRibbon.y * uDepth, 1.0);
      // Pull slightly toward camera so ribbons sit cleanly above curtains
      w0.z += 0.006;
      w1.z += 0.006;

      vec4 c0 = uVP * w0;
      vec4 c1 = uVP * w1;
      vec2 s0 = (c0.xy / c0.w) * uViewport * 0.5;
      vec2 s1 = (c1.xy / c1.w) * uViewport * 0.5;
      vec2 dir = s1 - s0;
      float len = length(dir);
      dir = len > 0.0001 ? dir / len : vec2(1.0, 0.0);
      vec2 perp = vec2(-dir.y, dir.x);

      float pxWidth = (1.35 + glow * 1.65) * uDpr;
      vec2 offsetNdc = (perp * aRibbon.z * pxWidth * 0.5) / (uViewport * 0.5);
      c0.xy += offsetNdc * c0.w;

      vDepth = aRibbon.y;
      vGlow = glow;
      vAmber = amber;
      gl_Position = c0;
    }
  `;

  const RIBBON_FS = `
    precision mediump float;
    varying float vDepth;
    varying float vGlow;
    varying float vAmber;
    void main() {
      float distFade = mix(0.42, 0.09, smoothstep(0.0, 1.0, vDepth));
      vec3 baseLine = vec3(distFade);
      vec3 blueCol = vec3(0.302, 0.553, 1.0);
      vec3 amberCol = vec3(0.961, 0.651, 0.137);
      vec3 runCol = mix(blueCol, amberCol, vAmber);
      vec3 col = mix(baseLine, runCol * 1.25, clamp(vGlow * 1.25, 0.0, 1.0));
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function link(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  window.mountLineField = function mountLineField(canvas, fallbackEl) {
    if (!canvas) return () => {};
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, depth: true });
    if (!gl) {
      if (fallbackEl) fallbackEl.classList.remove('hidden');
      canvas.classList.add('hidden');
      return () => {};
    }

    let curtainProg, ribbonProg;
    try {
      curtainProg = link(gl, CURTAIN_VS, CURTAIN_FS);
      ribbonProg = link(gl, RIBBON_VS, RIBBON_FS);
    } catch {
      if (fallbackEl) fallbackEl.classList.remove('hidden');
      canvas.classList.add('hidden');
      return () => {};
    }

    // Build geometry buffers: 80 rows x 200 points
    const curtainVerts = new Float32Array(ROWS * COLS * 2 * 3);
    const ribbonVerts = new Float32Array(ROWS * COLS * 2 * 3);
    let ci = 0, ri = 0;
    for (let r = 0; r < ROWS; r++) {
      const rNorm = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const uNorm = c / (COLS - 1);
        curtainVerts[ci++] = uNorm; curtainVerts[ci++] = rNorm; curtainVerts[ci++] = 0;
        curtainVerts[ci++] = uNorm; curtainVerts[ci++] = rNorm; curtainVerts[ci++] = 1;

        ribbonVerts[ri++] = uNorm; ribbonVerts[ri++] = rNorm; ribbonVerts[ri++] = -1;
        ribbonVerts[ri++] = uNorm; ribbonVerts[ri++] = rNorm; ribbonVerts[ri++] = 1;
      }
    }

    const curtainBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, curtainBuf);
    gl.bufferData(gl.ARRAY_BUFFER, curtainVerts, gl.STATIC_DRAW);

    const ribbonBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ribbonVerts, gl.STATIC_DRAW);

    // Initialize 18 agent/asset telemetry runs
    const runs = Array.from({ length: MAX_RUNS }, (_, i) => ({
      row: Math.floor(Math.random() * ROWS),
      u: Math.random(),
      speed: 0.05 + Math.random() * 0.07,
      willStall: i % 3 === 0,
      stallAt: 0.32 + Math.random() * 0.36,
      stalled: false,
      stallTimer: 0
    }));

    const pointer = { u: 0.5, r: 0.5, targetLift: 0, lift: 0 };
    let vpMatrix = new Float32Array(16);
    let invVP = new Float32Array(16);

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      const proj = mat4Perspective(0.6, canvas.width / canvas.height, 0.1, 40.0);
      const view = mat4LookAt([0, 2.1, 2.3], [0, -0.5, -5.2], [0, 1, 0]);
      vpMatrix = mat4Mul(proj, view);
      invVP = mat4Invert(vpMatrix) || invVP;
    }

    function onPointerMove(e) {
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      const hit = unprojectGround(ndcX, ndcY, invVP);
      if (hit && hit[0] >= -0.1 && hit[0] <= 1.1 && hit[1] >= 0 && hit[1] <= 1.1) {
        pointer.u = hit[0];
        pointer.r = hit[1];
        pointer.targetLift = 1;
      } else {
        pointer.targetLift = 0;
      }
    }

    function onPointerLeave() {
      pointer.targetLift = 0;
    }

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', resize);
    resize();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 2.4;

    function drawFrame(now) {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (!reducedMotion) {
        elapsed += dt;
        pointer.lift += (pointer.targetLift - pointer.lift) * Math.min(1, dt * 8);
        for (const run of runs) {
          if (run.stalled) {
            run.stallTimer -= dt;
            if (run.stallTimer <= 0) {
              run.stalled = false;
              run.willStall = false;
            }
          } else {
            run.u += run.speed * dt;
            if (run.willStall && run.u >= run.stallAt) {
              run.stalled = true;
              run.stallTimer = 1.4;
            }
            if (run.u > 1.08) {
              run.u = -0.06;
              run.row = Math.floor(Math.random() * ROWS);
              run.speed = 0.05 + Math.random() * 0.07;
              run.willStall = Math.random() < 0.33;
              run.stallAt = 0.3 + Math.random() * 0.4;
              run.stalled = false;
            }
          }
        }
      }

      const runUniform = new Float32Array(MAX_RUNS * 4);
      for (let i = 0; i < MAX_RUNS; i++) {
        runUniform[i * 4 + 0] = runs[i].row;
        runUniform[i * 4 + 1] = runs[i].u;
        runUniform[i * 4 + 2] = runs[i].stalled ? 1.0 : 0.0;
        runUniform[i * 4 + 3] = 1.0;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      // 1. Draw depth-tested curtains with polygon offset
      gl.useProgram(curtainProg);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 2.0);
      gl.bindBuffer(gl.ARRAY_BUFFER, curtainBuf);
      const aPos = gl.getAttribLocation(curtainProg, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(curtainProg, 'uVP'), false, vpMatrix);
      gl.uniform1f(gl.getUniformLocation(curtainProg, 'uTime'), elapsed);
      gl.uniform4fv(gl.getUniformLocation(curtainProg, 'uRuns'), runUniform);
      gl.uniform3f(gl.getUniformLocation(curtainProg, 'uPointer'), pointer.u, pointer.r, pointer.lift);
      gl.uniform1f(gl.getUniformLocation(curtainProg, 'uWidth'), WIDTH);
      gl.uniform1f(gl.getUniformLocation(curtainProg, 'uDepth'), DEPTH);

      const rowStride = COLS * 2;
      for (let r = 0; r < ROWS; r++) {
        gl.drawArrays(gl.TRIANGLE_STRIP, r * rowStride, rowStride);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // 2. Draw ribbons
      gl.useProgram(ribbonProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuf);
      const aRib = gl.getAttribLocation(ribbonProg, 'aRibbon');
      gl.enableVertexAttribArray(aRib);
      gl.vertexAttribPointer(aRib, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(ribbonProg, 'uVP'), false, vpMatrix);
      gl.uniform2f(gl.getUniformLocation(ribbonProg, 'uViewport'), canvas.width, canvas.height);
      gl.uniform1f(gl.getUniformLocation(ribbonProg, 'uDpr'), dpr);
      gl.uniform1f(gl.getUniformLocation(ribbonProg, 'uTime'), elapsed);
      gl.uniform4fv(gl.getUniformLocation(ribbonProg, 'uRuns'), runUniform);
      gl.uniform3f(gl.getUniformLocation(ribbonProg, 'uPointer'), pointer.u, pointer.r, pointer.lift);
      gl.uniform1f(gl.getUniformLocation(ribbonProg, 'uWidth'), WIDTH);
      gl.uniform1f(gl.getUniformLocation(ribbonProg, 'uDepth'), DEPTH);

      for (let r = 0; r < ROWS; r++) {
        gl.drawArrays(gl.TRIANGLE_STRIP, r * rowStride, rowStride);
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    }

    if (reducedMotion) {
      drawFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(drawFrame);
    }

    return function cleanup() {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', resize);
    };
  };
})();
