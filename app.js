(() => {
  const canvas = document.getElementById("field");
  const cursor = document.getElementById("cursor");
  const coords = document.getElementById("coords");
  const soundToggle = document.getElementById("sound-toggle");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    mouse: { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 },
    ripple: { x: 0.5, y: 0.5, t: -10 },
    hue: 0.08,
    chaos: 0.42,
    warp: 0.55,
    glow: 0.62,
    disco: false,
    muted: false,
    soundOn: false,
    typed: "",
  };

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });

  const vertSrc = `
    attribute vec2 a_pos;
    void main() {
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const fragSrc = `
    precision highp float;
    uniform vec2 u_res;
    uniform float u_time;
    uniform vec2 u_mouse;
    uniform vec3 u_ripple;
    uniform float u_hue;
    uniform float u_chaos;
    uniform float u_warp;
    uniform float u_glow;
    uniform float u_disco;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 6; i++) {
        v += a * noise(p);
        p = p * 2.03 + vec2(1.7, 9.2);
        a *= 0.5;
      }
      return v;
    }

    vec3 palette(float t) {
      vec3 a = vec3(0.18, 0.38, 0.40);
      vec3 b = vec3(0.10, 0.16, 0.15);
      vec3 c = vec3(0.42, 0.68, 0.78);
      vec3 d = vec3(0.10, 0.24, 0.28);
      return a + b * cos(6.28318 * (c * t + d + u_hue));
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / u_res.xy;
      vec2 p = (gl_FragCoord.xy - 0.5 * u_res.xy) / min(u_res.x, u_res.y);

      vec2 m = (u_mouse - 0.5) * vec2(u_res.x / u_res.y, 1.0);
      float md = length(p - m);
      p += normalize(p - m + 0.0001) * 0.08 * u_warp / (md * 6.0 + 0.35);

      float t = u_time * (0.08 + u_disco * 0.18);
      vec2 q = p * (1.6 + u_chaos * 1.8);
      q += 0.35 * vec2(fbm(q + t), fbm(q - t + 4.2));
      q += u_warp * 0.45 * vec2(fbm(q * 1.7 + t * 0.7), fbm(q * 1.7 - t * 0.5));

      float n = fbm(q + t);
      float n2 = fbm(q * 2.2 - t * 1.3);
      float bands = sin((n * 8.0 + n2 * 3.0 + t * 2.0) * 3.14159);

      vec2 rp = (u_ripple.xy - 0.5) * vec2(u_res.x / u_res.y, 1.0);
      float rd = length(p - rp);
      float ring = sin(28.0 * rd - u_ripple.z * 10.0) * exp(-3.5 * rd) * exp(-1.8 * u_ripple.z);

      float v = n * 0.72 + bands * 0.12 + ring * 0.55;
      vec3 col = palette(v + n2 * 0.25);
      col += u_glow * 0.22 * vec3(0.42, 0.74, 0.72) * pow(max(n2, 0.0), 3.0);
      col += vec3(0.55, 0.86, 0.84) * max(ring, 0.0) * 0.42;
      col *= 0.55 + 0.45 * smoothstep(1.25, 0.15, length(p));
      col = pow(col, vec3(0.92));

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compile(type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  let program;
  let uniforms = {};
  let start = performance.now();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function initGL() {
    if (!gl) {
      canvas.style.background =
        "radial-gradient(circle at 30% 20%, #1f6f86, transparent 40%), radial-gradient(circle at 80% 70%, #7ec8c3, #071820 55%)";
      return;
    }

    const vs = compile(gl.VERTEX_SHADER, vertSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    [
      "u_res",
      "u_time",
      "u_mouse",
      "u_ripple",
      "u_hue",
      "u_chaos",
      "u_warp",
      "u_glow",
      "u_disco",
    ].forEach((name) => {
      uniforms[name] = gl.getUniformLocation(program, name);
    });
  }

  function draw(now) {
    const t = (now - start) / 1000;
    state.mouse.x += (state.mouse.tx - state.mouse.x) * 0.08;
    state.mouse.y += (state.mouse.ty - state.mouse.y) * 0.08;

    if (gl && program) {
      gl.uniform2f(uniforms.u_res, canvas.width, canvas.height);
      gl.uniform1f(uniforms.u_time, reducedMotion ? 0.0 : t);
      gl.uniform2f(uniforms.u_mouse, state.mouse.x, 1.0 - state.mouse.y);
      gl.uniform3f(
        uniforms.u_ripple,
        state.ripple.x,
        1.0 - state.ripple.y,
        reducedMotion ? 10 : t - state.ripple.t
      );
      gl.uniform1f(uniforms.u_hue, state.hue + (state.disco ? t * 0.08 : 0));
      gl.uniform1f(uniforms.u_chaos, state.disco ? Math.min(1, state.chaos + 0.35) : state.chaos);
      gl.uniform1f(uniforms.u_warp, state.warp);
      gl.uniform1f(uniforms.u_glow, state.glow);
      gl.uniform1f(uniforms.u_disco, state.disco ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    requestAnimationFrame(draw);
  }

  function setPointer(clientX, clientY) {
    state.mouse.tx = clientX / window.innerWidth;
    state.mouse.ty = clientY / window.innerHeight;
    if (cursor) {
      cursor.style.left = `${clientX}px`;
      cursor.style.top = `${clientY}px`;
    }
    if (coords) {
      coords.textContent = `x ${state.mouse.tx.toFixed(2)} · y ${state.mouse.ty.toFixed(2)}`;
    }
    tiltLetters(clientX, clientY);
  }

  function tiltLetters(x, y) {
    document.querySelectorAll(".hero-title .line").forEach((line) => {
      const rect = line.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (x - cx) / window.innerWidth;
      const dy = (y - cy) / window.innerHeight;
      line.style.transform = `translate(${dx * 18}px, ${dy * 10}px) rotate(${dx * 4}deg)`;
    });
  }

  function punch(clientX, clientY) {
    state.ripple.x = clientX / window.innerWidth;
    state.ripple.y = clientY / window.innerHeight;
    state.ripple.t = (performance.now() - start) / 1000;
  }

  const AudioEngine = {
    ctx: null,
    master: null,
    drone: null,
    freqs: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25],

    async enable() {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.18;
        this.master.connect(this.ctx.destination);
        this.startDrone();
      }
      if (this.ctx.state === "suspended") await this.ctx.resume();
      state.soundOn = true;
      state.muted = false;
      this.master.gain.setTargetAtTime(0.18, this.ctx.currentTime, 0.05);
      if (soundToggle) soundToggle.textContent = "Sound on";
    },

    startDrone() {
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      oscA.type = "sawtooth";
      oscB.type = "triangle";
      oscA.frequency.value = 55;
      oscB.frequency.value = 82.5;
      filter.type = "lowpass";
      filter.frequency.value = 240;
      gain.gain.value = 0.045;
      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      oscA.start();
      oscB.start();
      this.drone = { filter };
    },

    play(index) {
      if (!this.ctx || state.muted) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = index % 2 === 0 ? "square" : "triangle";
      osc.frequency.setValueAtTime(this.freqs[index], now);
      osc.frequency.exponentialRampToValueAtTime(this.freqs[index] * 0.98, now + 0.28);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.4);
    },

    muteToggle() {
      if (!this.ctx) return;
      state.muted = !state.muted;
      this.master.gain.setTargetAtTime(state.muted ? 0 : 0.18, this.ctx.currentTime, 0.04);
      if (soundToggle) soundToggle.textContent = state.muted ? "Sound muted" : "Sound on";
    },
  };

  function bindMixer() {
    const map = [
      ["hue", "hue"],
      ["chaos", "chaos"],
      ["warp", "warp"],
      ["glow", "glow"],
    ];
    map.forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => {
        state[key] = Number(el.value) / 100;
      });
    });
    const reset = document.getElementById("reset-mix");
    if (reset) {
      reset.addEventListener("click", () => {
        const defaults = { hue: 8, chaos: 42, warp: 55, glow: 62 };
        Object.entries(defaults).forEach(([id, value]) => {
          const el = document.getElementById(id);
          if (el) el.value = String(value);
          state[id] = value / 100;
        });
      });
    }
  }

  function bindPads() {
    const pads = document.querySelectorAll("#pads button");
    pads.forEach((pad) => {
      const fire = async () => {
        if (!state.soundOn) await AudioEngine.enable();
        const index = Number(pad.dataset.note);
        AudioEngine.play(index);
        pad.classList.add("is-down");
        punch(
          pad.getBoundingClientRect().left + pad.offsetWidth / 2,
          pad.getBoundingClientRect().top + pad.offsetHeight / 2
        );
        window.setTimeout(() => pad.classList.remove("is-down"), 120);
      };
      pad.addEventListener("pointerdown", fire);
    });
  }

  function bindKeys() {
    window.addEventListener("keydown", async (event) => {
      if (event.repeat) return;
      const key = event.key.toLowerCase();
      state.typed = (state.typed + key).slice(-8);
      if (state.typed.endsWith("funk")) {
        state.disco = !state.disco;
        document.body.classList.toggle("disco", state.disco);
        const flag = document.getElementById("disco-flag");
        if (flag) flag.hidden = !state.disco;
      }
      if (key === "m") AudioEngine.muteToggle();
      if (/^[1-8]$/.test(event.key)) {
        if (!state.soundOn) await AudioEngine.enable();
        const index = Number(event.key) - 1;
        AudioEngine.play(index);
        const pad = document.querySelector(`#pads button[data-note="${index}"]`);
        if (pad) {
          pad.classList.add("is-down");
          window.setTimeout(() => pad.classList.remove("is-down"), 120);
        }
      }
    });
  }

  window.addEventListener("pointermove", (event) => setPointer(event.clientX, event.clientY));
  window.addEventListener("pointerdown", (event) => {
    punch(event.clientX, event.clientY);
    if (cursor) cursor.classList.add("is-hot");
  });
  window.addEventListener("pointerup", () => {
    if (cursor) cursor.classList.remove("is-hot");
  });
  window.addEventListener("resize", resize);

  document.querySelectorAll("a, button, input").forEach((el) => {
    el.addEventListener("pointerenter", () => cursor && cursor.classList.add("is-hot"));
    el.addEventListener("pointerleave", () => cursor && cursor.classList.remove("is-hot"));
  });

  if (soundToggle) {
    soundToggle.addEventListener("click", async () => {
      if (!state.soundOn) await AudioEngine.enable();
      else AudioEngine.muteToggle();
    });
  }

  resize();
  initGL();
  bindMixer();
  bindPads();
  bindKeys();
  requestAnimationFrame(draw);
})();
