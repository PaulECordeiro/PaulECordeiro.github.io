(() => {
  const SIZES = {
    small: { rows: 5, cols: 5 },
    "small-wide": { rows: 3, cols: 15 },
    normal: { rows: 7, cols: 7 },
    "normal-wide": { rows: 7, cols: 11 },
    large: { rows: 9, cols: 9 },
    "large-wide": { rows: 7, cols: 15 },
    huge: { rows: 11, cols: 11 },
  };

  const N = 1;
  const E = 2;
  const S = 4;
  const W = 8;
  const DIRS = [
    { bit: N, dr: -1, dc: 0, opp: S },
    { bit: E, dr: 0, dc: 1, opp: W },
    { bit: S, dr: 1, dc: 0, opp: N },
    { bit: W, dr: 0, dc: -1, opp: E },
  ];

  const boardEl = document.getElementById("board");
  const boardWrapEl = document.getElementById("board-wrap");
  const statusEl = document.getElementById("status");
  const statusTextEl = document.getElementById("status-text");
  const sizeEl = document.getElementById("size");
  const startEl = document.getElementById("start");
  const formEl = document.getElementById("controls");
  const setupEl = document.getElementById("setup");
  const actionBtn = document.getElementById("action-btn");

  const state = {
    phase: "setup",
    rows: 7,
    cols: 7,
    startRow: 3,
    startCol: 3,
    tiles: [],
    live: new Set(),
    moves: 0,
    won: false,
  };

  function key(row, col) {
    return `${row},${col}`;
  }

  function inBounds(row, col) {
    return row >= 0 && col >= 0 && row < state.rows && col < state.cols;
  }

  function rotateMask(mask) {
    return ((mask << 1) | (mask >> 3)) & 0b1111;
  }

  function randomInt(max) {
    return Math.floor(Math.random() * max);
  }

  function neighbors(row, col) {
    return DIRS.map((dir) => ({
      ...dir,
      row: row + dir.dr,
      col: col + dir.dc,
    })).filter((item) => inBounds(item.row, item.col));
  }

  function chooseStart(mode) {
    if (mode === "random") {
      return {
        row: randomInt(state.rows),
        col: randomInt(state.cols),
      };
    }
    return {
      row: Math.floor(state.rows / 2),
      col: Math.floor(state.cols / 2),
    };
  }

  function buildSolvedNetwork() {
    const tiles = Array.from({ length: state.rows }, () =>
      Array.from({ length: state.cols }, () => 0)
    );
    const connected = new Set([key(state.startRow, state.startCol)]);
    const frontier = [{ row: state.startRow, col: state.startCol }];

    while (connected.size < state.rows * state.cols) {
      const from = frontier[randomInt(frontier.length)];
      const open = neighbors(from.row, from.col).filter(
        (item) => !connected.has(key(item.row, item.col))
      );

      if (!open.length) {
        const index = frontier.findIndex(
          (cell) => cell.row === from.row && cell.col === from.col
        );
        if (index >= 0) frontier.splice(index, 1);
        continue;
      }

      const to = open[randomInt(open.length)];
      tiles[from.row][from.col] |= to.bit;
      tiles[to.row][to.col] |= to.opp;
      connected.add(key(to.row, to.col));
      frontier.push({ row: to.row, col: to.col });
    }

    return tiles;
  }

  function scramble(tiles) {
    let solved = true;
    for (let row = 0; row < state.rows; row += 1) {
      for (let col = 0; col < state.cols; col += 1) {
        const turns = randomInt(4);
        for (let i = 0; i < turns; i += 1) {
          tiles[row][col] = rotateMask(tiles[row][col]);
        }
        if (turns !== 0) solved = false;
      }
    }
    if (solved) {
      tiles[state.startRow][state.startCol] = rotateMask(
        tiles[state.startRow][state.startCol]
      );
    }
    return tiles;
  }

  function flood() {
    const live = new Set();
    const queue = [{ row: state.startRow, col: state.startCol }];
    live.add(key(state.startRow, state.startCol));

    while (queue.length) {
      const cell = queue.pop();
      const mask = state.tiles[cell.row][cell.col];
      DIRS.forEach((dir) => {
        if ((mask & dir.bit) === 0) return;
        const row = cell.row + dir.dr;
        const col = cell.col + dir.dc;
        if (!inBounds(row, col)) return;
        if ((state.tiles[row][col] & dir.opp) === 0) return;
        const id = key(row, col);
        if (live.has(id)) return;
        live.add(id);
        queue.push({ row, col });
      });
    }

    state.live = live;
    state.won = live.size === state.rows * state.cols;
  }

  const DRY_RAMP = [
    [192, 0, 0],
    [208, 0, 0],
    [211, 0, 0],
    [212, 4, 4],
    [214, 12, 12],
    [204, 12, 12],
    [185, 4, 4],
    [168, 0, 0],
    [152, 0, 0],
    [134, 0, 0],
    [115, 0, 0],
    [94, 0, 0],
    [69, 0, 0],
    [44, 0, 0],
    [38, 0, 0],
    [38, 0, 0],
  ];
  const LIVE_RAMP = [
    [57, 192, 38],
    [62, 208, 41],
    [63, 211, 42],
    [66, 212, 45],
    [72, 214, 52],
    [69, 204, 50],
    [58, 185, 40],
    [50, 168, 34],
    [45, 152, 30],
    [40, 134, 26],
    [34, 115, 23],
    [28, 94, 18],
    [20, 69, 13],
    [13, 44, 8],
    [11, 38, 7],
    [11, 38, 7],
  ];
  const TILE = 48;
  const tileCache = new Map();
  const LIGHT = (() => {
    const v = [-0.42, -0.68, 0.6];
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  })();
  const HALF = (() => {
    const v = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  })();

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function rampAt(ramp, t) {
    const clamped = clamp(t, 0, 15);
    const index = Math.floor(clamped);
    const frac = clamped - index;
    if (index >= 15) return ramp[15];
    return ramp[index].map((channel, i) => channel + (ramp[index + 1][i] - channel) * frac);
  }

  function addSpec(rgb, spec) {
    if (spec <= 0) return rgb;
    return rgb.map((channel) => clamp(channel + (255 - channel) * spec, 0, 255));
  }

  function shadeMul(rgb, amount) {
    return rgb.map((channel) => clamp(channel * amount, 0, 255));
  }

  function specRgb(base, nx, ny, nz, k, shin, thresh) {
    const ndoth = Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]);
    const spec = k * ndoth ** shin;
    return addSpec(base, spec > thresh ? spec : 0);
  }

  function shadeAwayCap(base, tip, dist, floorRgb, darken) {
    const mul = darken
      ? clamp(1.0 - 1.14 * tip, 0.12, 1)
      : clamp(1.01 - 0.99 * tip, 0.16, 1);
    const rgb = shadeMul(base, mul);
    if (dist >= 7.4) return rgb;
    return rgb.map((channel, i) => Math.max(channel, Math.min(base[i], floorRgb[i])));
  }

  function drawPipe(data, mask, live) {
    const ramp = live ? LIVE_RAMP : DRY_RAMP;
    const north = Boolean(mask & N);
    const east = Boolean(mask & E);
    const south = Boolean(mask & S);
    const west = Boolean(mask & W);
    const count = north + east + south + west;
    const isElbow = count === 2 && !((north && south) || (east && west));
    const isEnd = count === 1;

    function put(x, y, rgb, alpha = 1) {
      if (x < 0 || y < 0 || x >= TILE || y >= TILE) return;
      const i = (y * TILE + x) * 4;
      const color = rgb.map((channel) => Math.round(clamp(channel, 0, 255)));
      if (alpha >= 0.999) {
        data[i] = color[0];
        data[i + 1] = color[1];
        data[i + 2] = color[2];
        data[i + 3] = 255;
      } else if (alpha > 0.01) {
        data[i] = Math.round(data[i] * (1 - alpha) + color[0] * alpha);
        data[i + 1] = Math.round(data[i + 1] * (1 - alpha) + color[1] * alpha);
        data[i + 2] = Math.round(data[i + 2] * (1 - alpha) + color[2] * alpha);
        data[i + 3] = 255;
      }
    }

    if (isEnd) {
      const pr = 8;
      for (let y = 0; y < TILE; y += 1) {
        for (let x = 0; x < TILE; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          if (north || south) {
            if (x < 16 || x > 31) continue;
            if (north && py <= 24) {
              put(x, y, ramp[x - 16]);
              continue;
            }
            if (south && py >= 24) {
              put(x, y, ramp[x - 16]);
              continue;
            }
            const dx = px - 24;
            const dy = py - 24;
            const dist = Math.hypot(dx, dy);
            if (dist > pr + 0.62) continue;
            if (north && py < 24) continue;
            if (south && py > 24) continue;
            const nz = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (pr * pr)));
            let rgb;
            if (north) {
              rgb = shadeAwayCap(ramp[x - 16], Math.max(0, dy / pr), dist, ramp[15], !live);
            } else {
              rgb = shadeMul(ramp[x - 16], 0.42 + 0.58 * nz);
              rgb = specRgb(rgb, dx / pr, dy / pr, nz, 1.15, 18, 0.08);
            }
            put(x, y, rgb, clamp(pr + 0.55 - dist, 0, 1));
          } else {
            if (y < 16 || y > 31) continue;
            if (east && px >= 24) {
              put(x, y, ramp[y - 16]);
              continue;
            }
            if (west && px <= 24) {
              put(x, y, ramp[y - 16]);
              continue;
            }
            const dx = px - 24;
            const dy = py - 24;
            const dist = Math.hypot(dx, dy);
            if (dist > pr + 0.62) continue;
            const nz = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (pr * pr)));
            let rgb;
            if (west) {
              rgb = shadeAwayCap(ramp[y - 16], Math.max(0, dx / pr), dist, ramp[15], !live);
            } else {
              rgb = shadeMul(ramp[y - 16], 0.42 + 0.58 * nz);
              rgb = specRgb(rgb, dx / pr, dy / pr, nz, 1.15, 18, 0.08);
            }
            put(x, y, rgb, clamp(pr + 0.55 - dist, 0, 1));
          }
        }
      }
      return;
    }

    if (isElbow) {
      let cx;
      let cy;
      if (north && east) {
        cx = 37;
        cy = 11;
      } else if (east && south) {
        cx = 37;
        cy = 37;
      } else if (south && west) {
        cx = 11;
        cy = 37;
      } else {
        cx = 11;
        cy = 11;
      }
      const radius = 13;
      const pr = 8;

      function onArc(ang) {
        if (north && east) return ang >= Math.PI / 2 - 0.06 && ang <= Math.PI + 0.06;
        if (east && south) return ang <= -Math.PI / 2 + 0.06 || ang >= Math.PI - 0.06;
        if (south && west) return ang >= -Math.PI / 2 - 0.06 && ang <= 0.06;
        return ang >= -0.06 && ang <= Math.PI / 2 + 0.06;
      }

      function arcT(ang) {
        if (north && east) return (Math.PI - ang) / (Math.PI / 2);
        if (east && south) {
          const a = ang >= 0 ? ang : ang + 2 * Math.PI;
          return (a - Math.PI) / (Math.PI / 2);
        }
        if (south && west) return ang <= 0 ? -ang / (Math.PI / 2) : 0;
        return ang / (Math.PI / 2);
      }

      let outer0;
      let outer1;
      let flip;
      if (north && east) {
        outer0 = true;
        outer1 = false;
        flip = true;
      } else if (south && west) {
        outer0 = false;
        outer1 = true;
        flip = true;
      } else if (west && north) {
        outer0 = false;
        outer1 = false;
        flip = false;
      } else {
        outer0 = true;
        outer1 = true;
        flip = false;
      }
      const litElbow = (west && north) || (east && south);

      function curveColor(radial, t) {
        const shade = (outerBright) => {
          const u = outerBright ? -radial / pr : radial / pr;
          return rampAt(ramp, ((u + 1) * 15) / 2);
        };
        if (!flip) return shade(outer0);
        const c0 = shade(outer0);
        const c1 = shade(outer1);
        const flipT = north && east ? 0.4 : 0.58;
        const blend = 0.32;
        if (t <= flipT - blend) return c0;
        if (t >= flipT + blend) return c1;
        const w = (t - (flipT - blend)) / (2 * blend);
        return c0.map((channel, i) => channel * (1 - w) + c1[i] * w);
      }

      for (let y = 0; y < TILE; y += 1) {
        for (let x = 0; x < TILE; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          let best = null;

          if (north) {
            const qy = clamp(py, 0, cy);
            best = { d: Math.hypot(px - 24, py - qy), kind: "v", extra: null };
          }
          if (south) {
            const qy = clamp(py, cy, 48);
            const d = Math.hypot(px - 24, py - qy);
            if (!best || d < best.d) best = { d, kind: "v", extra: null };
          }
          if (east) {
            const qx = clamp(px, cx, 48);
            const d = Math.hypot(px - qx, py - 24);
            if (!best || d < best.d) best = { d, kind: "h", extra: null };
          }
          if (west) {
            const qx = clamp(px, 0, cx);
            const d = Math.hypot(px - qx, py - 24);
            if (!best || d < best.d) best = { d, kind: "h", extra: null };
          }

          const dx = px - cx;
          const dy = py - cy;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          if (dist > 1e-6 && onArc(ang)) {
            const d = Math.abs(dist - radius);
            if (!best || d < best.d - 0.08) {
              best = { d, kind: "arc", extra: { dx, dy, dist, ang } };
            }
          }

          if (!best) continue;
          const inner = best.kind === "arc" && best.extra && best.extra.dist < radius;
          const limit = pr + (inner ? 0.62 : 0.28);
          if (best.d > limit) continue;
          const alpha = best.d <= pr - 0.15 ? 1 : clamp(limit - best.d, 0, 1);

          if (best.kind === "v") {
            if (x < 16 || x > 31) continue;
            let rgb = ramp[x - 16];
            const near = (north && py > cy - 3) || (south && py < cy + 3);
            if (near && dist > 1e-6 && onArc(ang)) {
              const curve = curveColor(dist - radius, clamp(arcT(ang), 0, 1));
              const w = clamp((3 - Math.abs(py - cy)) / 3, 0, 1) * 0.55;
              rgb = rgb.map((channel, i) => channel * (1 - w) + curve[i] * w);
            }
            put(x, y, rgb, alpha);
            continue;
          }

          if (best.kind === "h") {
            if (y < 16 || y > 31) continue;
            let rgb = ramp[y - 16];
            const near = (east && px < cx + 3) || (west && px > cx - 3);
            if (near && dist > 1e-6 && onArc(ang)) {
              const curve = curveColor(dist - radius, clamp(arcT(ang), 0, 1));
              const w = clamp((3 - Math.abs(px - cx)) / 3, 0, 1) * 0.55;
              rgb = rgb.map((channel, i) => channel * (1 - w) + curve[i] * w);
            }
            put(x, y, rgb, alpha);
            continue;
          }

          const radial = best.extra.dist - radius;
          const base = curveColor(radial, clamp(arcT(best.extra.ang), 0, 1));
          const rx = best.extra.dx / best.extra.dist;
          const ry = best.extra.dy / best.extra.dist;
          const s = clamp(radial / pr, -1, 1);
          const nz = Math.sqrt(Math.max(0, 1 - s * s));
          const rgb = litElbow
            ? specRgb(base, rx * s, ry * s, nz, 0.78, 22, 0.16)
            : base;
          put(x, y, rgb, alpha);
        }
      }
      return;
    }

    for (let y = 0; y < TILE; y += 1) {
      for (let x = 0; x < TILE; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        let vHere = false;
        if (north && south) vHere = x >= 16 && x <= 31;
        else if (north) vHere = x >= 16 && x <= 31 && y <= 31;
        else if (south) vHere = x >= 16 && x <= 31 && y >= 16;
        let hHere = false;
        if (east && west) hHere = y >= 16 && y <= 31;
        else if (east) hHere = y >= 16 && y <= 31 && x >= 16;
        else if (west) hHere = y >= 16 && y <= 31 && x <= 31;
        if (!vHere && !hHere) continue;
        if (vHere && !hHere) {
          put(x, y, ramp[x - 16]);
          continue;
        }
        if (hHere && !vHere) {
          put(x, y, ramp[y - 16]);
          continue;
        }
        const adx = Math.abs(px - 24);
        const ady = Math.abs(py - 24);
        const hSide = (west || px >= 24) && (east || px <= 24);
        const vSide = (north || py >= 24) && (south || py <= 24);
        if (vSide && !hSide) put(x, y, ramp[x - 16]);
        else if (hSide && !vSide) put(x, y, ramp[y - 16]);
        else if (adx <= ady) put(x, y, ramp[x - 16]);
        else put(x, y, ramp[y - 16]);
      }
    }
  }

  function pipeCanvas(mask, live) {
    const key = `${mask}:${live ? 1 : 0}`;
    if (!tileCache.has(key)) {
      const canvas = document.createElement("canvas");
      canvas.width = TILE;
      canvas.height = TILE;
      const ctx = canvas.getContext("2d");
      const image = ctx.createImageData(TILE, TILE);
      for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
      drawPipe(image.data, mask, live);
      ctx.putImageData(image, 0, 0);
      tileCache.set(key, canvas);
    }
    const canvas = document.createElement("canvas");
    canvas.width = TILE;
    canvas.height = TILE;
    canvas.setAttribute("aria-hidden", "true");
    canvas.getContext("2d").drawImage(tileCache.get(key), 0, 0);
    return canvas;
  }

  function describePipe(row, col, mask, live) {
    const names = [];
    if (mask & N) names.push("north");
    if (mask & E) names.push("east");
    if (mask & S) names.push("south");
    if (mask & W) names.push("west");
    const flow = live ? "filled" : "dry";
    const start =
      row === state.startRow && col === state.startCol ? ", water source" : "";
    return `Pipe row ${row + 1} column ${col + 1}, ${flow}, opens ${names.join(
      " "
    )}${start}`;
  }

  function render() {
    boardEl.style.setProperty("--cols", String(state.cols));
    boardEl.style.gridTemplateColumns = `repeat(${state.cols}, minmax(0, 1fr))`;
    boardEl.replaceChildren();

    for (let row = 0; row < state.rows; row += 1) {
      for (let col = 0; col < state.cols; col += 1) {
        const mask = state.tiles[row][col];
        const live = state.live.has(key(row, col));
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pipe";
        if (live) button.classList.add("is-live");
        button.setAttribute("aria-label", describePipe(row, col, mask, live));
        button.append(pipeCanvas(mask, live));
        button.addEventListener("click", () => rotateTile(row, col));
        boardEl.append(button);
      }
    }

    const filled = state.live.size;
    const total = state.rows * state.cols;
    statusEl.classList.toggle("is-won", state.won);
    if (state.won) {
      state.phase = "solved";
      actionBtn.textContent = "Restart";
      statusTextEl.textContent = `Solved in ${state.moves} turn${
        state.moves === 1 ? "" : "s"
      }.`;
    } else {
      statusTextEl.textContent = `${filled} of ${total} pipes have water. ${state.moves} turn${
        state.moves === 1 ? "" : "s"
      }.`;
    }
  }

  function rotateTile(row, col) {
    if (state.won || state.phase !== "playing") return;
    state.tiles[row][col] = rotateMask(state.tiles[row][col]);
    state.moves += 1;
    flood();
    render();
  }

  function showSetup() {
    state.phase = "setup";
    state.won = false;
    setupEl.hidden = false;
    statusEl.hidden = true;
    boardWrapEl.hidden = true;
    actionBtn.textContent = "Start";
    boardEl.replaceChildren();
  }

  function newGame() {
    const size = SIZES[sizeEl.value] || SIZES.normal;
    state.rows = size.rows;
    state.cols = size.cols;
    const start = chooseStart(startEl.value);
    state.startRow = start.row;
    state.startCol = start.col;
    state.tiles = scramble(buildSolvedNetwork());
    state.moves = 0;
    state.won = false;
    state.phase = "playing";
    flood();
    if (state.won) {
      state.tiles[state.startRow][state.startCol] = rotateMask(
        state.tiles[state.startRow][state.startCol]
      );
      flood();
    }
    setupEl.hidden = true;
    statusEl.hidden = false;
    boardWrapEl.hidden = false;
    actionBtn.textContent = "Stop";
    render();
  }

  formEl.addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.phase === "setup") newGame();
    else showSetup();
  });

  showSetup();
})();
