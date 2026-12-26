(() => {
  const ECC_NAMES = {
    0: "M (about 15% recovery)",
    1: "L (about 7% recovery)",
    2: "H (about 30% recovery)",
    3: "Q (about 25% recovery)",
  };
  const MASK_NAMES = {
    0: "0 ((row + column) mod 2)",
    1: "1 (row mod 2)",
    2: "2 (column mod 3)",
    3: "3 ((row + column) mod 3)",
    4: "4 ((row div 2 + column div 3) mod 2)",
    5: "5 ((row × column) mod 2 + (row × column) mod 3)",
    6: "6 (((row × column) mod 2 + (row × column) mod 3) mod 2)",
    7: "7 (((row × column) mod 3 + (row + column) mod 2) mod 2)",
  };
  const WIFI_SECURITY = {
    WPA: "WPA / WPA2 / WPA3",
    WPA2: "WPA2",
    WPA3: "WPA3",
    WEP: "WEP",
    nopass: "Open",
    NONE: "Open",
  };
  const G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
  const G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);
  const SCAN_INTERVAL_MS = 140;
  const MAX_STILL_SIDE = 1800;
  const MAX_FRAME_SIDE = 1280;

  const video = document.getElementById("scan-video");
  const canvas = document.getElementById("scan-canvas");
  const preview = document.getElementById("scan-preview");
  const emptyEl = document.getElementById("scan-empty");
  const viewport = document.getElementById("scan-viewport");
  const startBtn = document.getElementById("scan-start");
  const stopBtn = document.getElementById("scan-stop");
  const fileInput = document.getElementById("scan-file");
  const clearBtn = document.getElementById("scan-clear");
  const cameraField = document.querySelector(".scan-camera-field");
  const cameraSelect = document.getElementById("scan-camera");
  const statusEl = document.getElementById("scan-status");
  const errorEl = document.getElementById("scan-error");
  const resultsEl = document.getElementById("scan-results");
  const fieldsBody = document.querySelector("#scan-fields-table tbody");

  const work = document.createElement("canvas");
  const workCtx = work.getContext("2d", { willReadFrequently: true });

  let stream = null;
  let scanTimer = 0;
  let scanning = false;
  let lastImage = null;
  let previewUrl = "";

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function showError(message) {
    errorEl.hidden = false;
    errorEl.textContent = message;
  }

  function clearError() {
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function hideResults() {
    resultsEl.hidden = true;
    fieldsBody.replaceChildren();
  }

  function pointText(point) {
    if (!point) return "";
    return `${Math.round(point.x)}, ${Math.round(point.y)}`;
  }

  function hexBytes(bytes) {
    return Array.from(bytes || [])
      .map((b) => Number(b).toString(16).padStart(2, "0"))
      .join(" ");
  }

  function visibleText(value) {
    return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (ch) => {
      return `\\x${ch.charCodeAt(0).toString(16).padStart(2, "0")}`;
    });
  }

  function pushRow(rows, field, value) {
    if (value == null) return;
    const text = typeof value === "string" ? value : String(value);
    if (text === "") return;
    rows.push({ field, value: text });
  }

  function bchDigit(data) {
    let digit = 0;
    let value = data;
    while (value !== 0) {
      digit += 1;
      value >>>= 1;
    }
    return digit;
  }

  function encodeFormatBits(data) {
    let d = data << 10;
    while (bchDigit(d) - bchDigit(G15) >= 0) {
      d ^= G15 << (bchDigit(d) - bchDigit(G15));
    }
    return ((data << 10) | d) ^ G15_MASK;
  }

  function hamming15(a, b) {
    let bits = (a ^ b) & 0x7fff;
    let count = 0;
    while (bits) {
      count += bits & 1;
      bits >>>= 1;
    }
    return count;
  }

  function decodeFormatBits(raw) {
    let best = null;
    for (let data = 0; data < 32; data += 1) {
      const dist = hamming15(encodeFormatBits(data), raw);
      if (!best || dist < best.dist) best = { data, dist };
    }
    if (!best || best.dist > 3) return null;
    return {
      errorCorrection: best.data >> 3,
      mask: best.data & 7,
      distance: best.dist,
    };
  }

  function luminanceAt(image, x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= image.width || iy >= image.height) return null;
    const i = (iy * image.width + ix) * 4;
    const r = image.data[i];
    const g = image.data[i + 1];
    const b = image.data[i + 2];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function mapModule(location, dimension, col, row, mode) {
    const x = col + 0.5;
    const y = row + 0.5;
    if (mode === "affine" && location.topLeftFinderPattern && location.topRightFinderPattern && location.bottomLeftFinderPattern) {
      const tl = location.topLeftFinderPattern;
      const tr = location.topRightFinderPattern;
      const bl = location.bottomLeftFinderPattern;
      const u = (x - 3.5) / (dimension - 7);
      const v = (y - 3.5) / (dimension - 7);
      return {
        x: tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x),
        y: tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y),
      };
    }
    const u = x / dimension;
    const v = y / dimension;
    const top = {
      x: location.topLeftCorner.x + u * (location.topRightCorner.x - location.topLeftCorner.x),
      y: location.topLeftCorner.y + u * (location.topRightCorner.y - location.topLeftCorner.y),
    };
    const bottom = {
      x: location.bottomLeftCorner.x + u * (location.bottomRightCorner.x - location.bottomLeftCorner.x),
      y: location.bottomLeftCorner.y + u * (location.bottomRightCorner.y - location.bottomLeftCorner.y),
    };
    return {
      x: top.x + v * (bottom.x - top.x),
      y: top.y + v * (bottom.y - top.y),
    };
  }

  function sampleModules(image, location, dimension, mode) {
    const samples = [];
    for (let row = 0; row < dimension; row += 1) {
      const line = [];
      for (let col = 0; col < dimension; col += 1) {
        const point = mapModule(location, dimension, col, row, mode);
        const lum = luminanceAt(image, point.x, point.y);
        if (lum == null) return null;
        line.push(lum);
      }
      samples.push(line);
    }
    const flat = samples.flat().slice().sort((a, b) => a - b);
    const threshold = (flat[0] + flat[flat.length - 1]) / 2;
    return samples.map((line) => line.map((lum) => lum < threshold));
  }

  function readFormatCopy(modules, positions) {
    let bits = 0;
    for (let i = 0; i < 15; i += 1) {
      const [row, col] = positions[i];
      if (modules[row][col]) bits |= 1 << i;
    }
    return bits;
  }

  function formatPositions(dimension) {
    const copy1 = [];
    const copy2 = [];
    for (let i = 0; i < 15; i += 1) {
      if (i < 6) copy1.push([i, 8]);
      else if (i < 8) copy1.push([i + 1, 8]);
      else copy1.push([dimension - 15 + i, 8]);

      if (i < 8) copy2.push([8, dimension - i - 1]);
      else if (i < 9) copy2.push([8, 15 - i - 1 + 1]);
      else copy2.push([8, 15 - i - 1]);
    }
    return { copy1, copy2 };
  }

  function readSymbolFormat(image, decoded) {
    if (!decoded || !decoded.location || !decoded.version) return null;
    const dimension = decoded.version * 4 + 17;
    const positions = formatPositions(dimension);
    for (const mode of ["affine", "bilinear"]) {
      const modules = sampleModules(image, decoded.location, dimension, mode);
      if (!modules) continue;
      const inverted = modules.map((line) => line.map((dark) => !dark));
      for (const grid of [modules, inverted]) {
        const first = decodeFormatBits(readFormatCopy(grid, positions.copy1));
        const second = decodeFormatBits(readFormatCopy(grid, positions.copy2));
        const chosen = [first, second]
          .filter(Boolean)
          .sort((a, b) => a.distance - b.distance)[0];
        if (chosen) return chosen;
      }
    }
    return null;
  }

  function unescapeLabeled(value) {
    return String(value || "").replace(/\\([\\;,:\"])/g, "$1");
  }

  function parseLabeledFields(body) {
    const fields = [];
    let current = "";
    let escaped = false;
    for (const ch of body) {
      if (escaped) {
        current += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        current += ch;
        escaped = true;
        continue;
      }
      if (ch === ";") {
        if (current) fields.push(current);
        current = "";
        continue;
      }
      current += ch;
    }
    if (current) fields.push(current);
    return fields
      .map((part) => {
        const split = part.indexOf(":");
        if (split === -1) return null;
        return {
          key: part.slice(0, split).trim().toUpperCase(),
          value: unescapeLabeled(part.slice(split + 1)),
        };
      })
      .filter(Boolean);
  }

  function parseWifi(text) {
    if (!/^WIFI:/i.test(text)) return null;
    const fields = parseLabeledFields(text.slice(5));
    const map = {};
    fields.forEach((item) => {
      map[item.key] = item.value;
    });
    return {
      type: "Wi-Fi",
      rows: [
        ["Network name", map.S],
        ["Security", WIFI_SECURITY[map.T] || map.T],
        ["Password", map.P],
        ["Hidden", map.H ? (/^(true|1|yes)$/i.test(map.H) ? "Yes" : "No") : ""],
        ["Identity", map.I],
        ["Anonymous identity", map.A],
        ["EAP method", map.E],
        ["Phase 2", map.PH2],
      ],
    };
  }

  function parseMeCard(text) {
    if (!/^MECARD:/i.test(text)) return null;
    const labels = {
      N: "Name",
      SOUND: "Phonetic name",
      TEL: "Telephone",
      TELAV: "Video phone",
      EMAIL: "Email",
      NOTE: "Note",
      BDAY: "Birthday",
      ADR: "Address",
      URL: "URL",
      NICKNAME: "Nickname",
    };
    return {
      type: "MECARD",
      rows: parseLabeledFields(text.slice(7)).map((item) => [labels[item.key] || item.key, item.value]),
    };
  }

  function parseMatmsg(text) {
    if (!/^MATMSG:/i.test(text)) return null;
    const labels = { TO: "To", SUB: "Subject", BODY: "Body" };
    return {
      type: "Email message",
      rows: parseLabeledFields(text.slice(7)).map((item) => [labels[item.key] || item.key, item.value]),
    };
  }

  function unfoldLines(text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/\n[ \t]/g, "")
      .split("\n")
      .map((line) => line.trimEnd())
      .filter(Boolean);
  }

  function parseVcard(text) {
    if (!/^BEGIN:VCARD/im.test(text)) return null;
    const rows = [];
    unfoldLines(text).forEach((line) => {
      if (/^(BEGIN|END):VCARD$/i.test(line)) return;
      const split = line.indexOf(":");
      if (split === -1) return;
      const rawKey = line.slice(0, split);
      const value = line.slice(split + 1);
      const [name, ...params] = rawKey.split(";");
      const label = params.length ? `${name} (${params.join("; ")})` : name;
      rows.push([label, value.replace(/\\n/g, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";")]);
    });
    return { type: "vCard", rows };
  }

  function parseVevent(text) {
    if (!/^BEGIN:VEVENT/im.test(text) && !/^BEGIN:VCALENDAR/im.test(text)) return null;
    const rows = [];
    unfoldLines(text).forEach((line) => {
      if (/^(BEGIN|END):(VEVENT|VCALENDAR|VTIMEZONE)$/i.test(line)) {
        rows.push([line.split(":")[0], line.split(":")[1]]);
        return;
      }
      const split = line.indexOf(":");
      if (split === -1) return;
      rows.push([line.slice(0, split), line.slice(split + 1)]);
    });
    return { type: "Calendar", rows };
  }

  function parseUrlLike(text) {
    let url;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    const rows = [
      ["Scheme", url.protocol.replace(/:$/, "")],
      ["Host", url.hostname],
      ["Port", url.port],
      ["Path", url.pathname === "/" && !url.search && !url.hash ? "/" : url.pathname],
      ["Query", url.search ? url.search.slice(1) : ""],
      ["Fragment", url.hash ? url.hash.slice(1) : ""],
      ["Username", url.username],
    ];
    url.searchParams.forEach((value, key) => {
      rows.push([`Query · ${key}`, value]);
    });
    if (url.protocol === "mailto:") {
      rows.push(["Email", decodeURIComponent(url.pathname)]);
    }
    if (url.protocol === "otpauth:") {
      rows.push(["OTP type", url.hostname]);
      rows.push(["OTP label", decodeURIComponent(url.pathname.replace(/^\//, ""))]);
    }
    return { type: url.protocol === "http:" || url.protocol === "https:" ? "URL" : url.protocol.replace(/:$/, "").toUpperCase(), rows };
  }

  function parseSms(text) {
    const smsto = text.match(/^SMSTO:([^:]*):([\s\S]*)$/i);
    if (smsto) {
      return {
        type: "SMS",
        rows: [
          ["Number", smsto[1]],
          ["Message", smsto[2]],
        ],
      };
    }
    if (/^sms:/i.test(text) || /^smsto:/i.test(text)) return parseUrlLike(text);
    return null;
  }

  function parseGeo(text) {
    const match = text.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(-?\d+(?:\.\d+)?))?(?:\?(.*))?$/i);
    if (!match) return null;
    const rows = [
      ["Latitude", match[1]],
      ["Longitude", match[2]],
      ["Altitude", match[3] || ""],
    ];
    if (match[4]) {
      new URLSearchParams(match[4]).forEach((value, key) => {
        rows.push([`Query · ${key}`, value]);
      });
    }
    return { type: "Location", rows };
  }

  function parseTel(text) {
    if (!/^tel:/i.test(text)) return null;
    return { type: "Telephone", rows: [["Number", text.slice(4)]] };
  }

  function flattenJson(value, prefix, rows) {
    if (value == null) {
      rows.push([prefix || "(value)", ""]);
      return;
    }
    if (typeof value !== "object") {
      rows.push([prefix || "(value)", String(value)]);
      return;
    }
    if (Array.isArray(value)) {
      if (!value.length) rows.push([prefix || "(array)", "[]"]);
      value.forEach((item, index) => flattenJson(item, `${prefix}[${index}]`, rows));
      return;
    }
    const keys = Object.keys(value);
    if (!keys.length) rows.push([prefix || "(object)", "{}"]);
    keys.forEach((key) => flattenJson(value[key], prefix ? `${prefix}.${key}` : key, rows));
  }

  function parseJson(text) {
    const trimmed = text.trim();
    if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return null;
    try {
      const parsed = JSON.parse(trimmed);
      const rows = [];
      flattenJson(parsed, "", rows);
      return { type: "JSON", rows };
    } catch {
      return null;
    }
  }

  function parsePayload(text) {
    const raw = String(text || "");
    return (
      parseWifi(raw) ||
      parseMeCard(raw) ||
      parseMatmsg(raw) ||
      parseVcard(raw) ||
      parseVevent(raw) ||
      parseSms(raw) ||
      parseGeo(raw) ||
      parseTel(raw) ||
      parseJson(raw) ||
      parseUrlLike(raw) || { type: "Text", rows: [] }
    );
  }

  function chunkLabel(chunk, index) {
    const n = index + 1;
    if (chunk.type === "eci") return [`Chunk ${n} · ECI assignment`, String(chunk.assignmentNumber)];
    if (chunk.type === "byte" || chunk.type === "kanji") {
      return [
        [`Chunk ${n} · Mode`, chunk.type],
        [`Chunk ${n} · Text`, visibleText(chunk.text || "")],
        [`Chunk ${n} · Bytes`, hexBytes(chunk.bytes || [])],
      ];
    }
    return [
      [`Chunk ${n} · Mode`, chunk.type],
      [`Chunk ${n} · Text`, visibleText(chunk.text || "")],
    ];
  }

  function buildRows(decoded, image, source) {
    const rows = [];
    const payload = decoded.data || "";
    const parsed = parsePayload(payload);
    const format = image ? readSymbolFormat(image, decoded) : null;
    const dimension = decoded.version ? decoded.version * 4 + 17 : "";
    const modes = (decoded.chunks || [])
      .filter((chunk) => chunk.type !== "eci")
      .map((chunk) => chunk.type)
      .filter((value, index, list) => list.indexOf(value) === index);

    pushRow(rows, "Source", source);
    pushRow(rows, "Format", "QR Code");
    pushRow(rows, "Version", decoded.version);
    pushRow(rows, "Modules", dimension ? `${dimension} × ${dimension}` : "");
    if (format) {
      pushRow(rows, "Error correction", ECC_NAMES[format.errorCorrection] || String(format.errorCorrection));
      pushRow(rows, "Mask pattern", MASK_NAMES[format.mask] || String(format.mask));
    }
    pushRow(rows, "Encoding modes", modes.join(", "));
    pushRow(rows, "Content type", parsed.type);
    pushRow(rows, "Character count", payload.length);
    pushRow(rows, "Byte count", (decoded.binaryData || []).length);
    pushRow(rows, "Raw payload", visibleText(payload));
    parsed.rows.forEach(([field, value]) => pushRow(rows, field, visibleText(value)));
    (decoded.chunks || []).forEach((chunk, index) => {
      const entries = chunkLabel(chunk, index);
      if (Array.isArray(entries[0])) entries.forEach(([field, value]) => pushRow(rows, field, value));
      else pushRow(rows, entries[0], entries[1]);
    });
    pushRow(rows, "Binary data", hexBytes(decoded.binaryData || []));
    if (decoded.location) {
      pushRow(rows, "Top-left corner", pointText(decoded.location.topLeftCorner));
      pushRow(rows, "Top-right corner", pointText(decoded.location.topRightCorner));
      pushRow(rows, "Bottom-left corner", pointText(decoded.location.bottomLeftCorner));
      pushRow(rows, "Bottom-right corner", pointText(decoded.location.bottomRightCorner));
      pushRow(rows, "Top-left finder", pointText(decoded.location.topLeftFinderPattern));
      pushRow(rows, "Top-right finder", pointText(decoded.location.topRightFinderPattern));
      pushRow(rows, "Bottom-left finder", pointText(decoded.location.bottomLeftFinderPattern));
      pushRow(rows, "Bottom-right alignment", pointText(decoded.location.bottomRightAlignmentPattern));
    }
    return rows;
  }

  function fillTable(rows) {
    fieldsBody.replaceChildren();
    rows.forEach((row) => {
      const tr = document.createElement("tr");
      const fieldTd = document.createElement("td");
      const valueTd = document.createElement("td");
      fieldTd.textContent = row.field;
      if (row.field === "Raw payload" && /^https?:\/\//i.test(row.value)) {
        const link = document.createElement("a");
        link.href = row.value;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = row.value;
        valueTd.appendChild(link);
      } else {
        valueTd.textContent = row.value;
      }
      tr.append(fieldTd, valueTd);
      fieldsBody.appendChild(tr);
    });
  }

  function showDecoded(decoded, image, source) {
    const rows = buildRows(decoded, image, source);
    fillTable(rows);
    resultsEl.hidden = false;
    clearError();
    setStatus(`Decoded a version ${decoded.version} QR code.`);
    resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
    return rows;
  }

  async function loadImageSource(file) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    }
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("That image could not be opened."));
        img.src = url;
      });
      return { source: image, width: image.naturalWidth, height: image.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function drawToWork(source, width, height, maxSide) {
    if (!width || !height) {
      throw new Error("The image has no size yet.");
    }
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    work.width = w;
    work.height = h;
    workCtx.drawImage(source, 0, 0, w, h);
    return workCtx.getImageData(0, 0, w, h);
  }

  function decodeImageData(imageData, inversionAttempts) {
    if (typeof jsQR !== "function") {
      throw new Error("The QR reader failed to load.");
    }
    try {
      return jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: inversionAttempts || "attemptBoth",
      });
    } catch (err) {
      return null;
    }
  }

  function decodeCanvasSource(source, width, height, sourceLabel, inversionAttempts) {
    const attempts = [
      { maxSide: MAX_STILL_SIDE, inversion: inversionAttempts || "attemptBoth" },
      { maxSide: Math.max(width, height), inversion: inversionAttempts || "attemptBoth" },
    ];
    let lastError = null;
    for (const attempt of attempts) {
      try {
        const image = drawToWork(source, width, height, attempt.maxSide);
        const decoded = decodeImageData(image, attempt.inversion);
        if (decoded) {
          lastImage = image;
          return { decoded, image };
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) throw lastError;
    return null;
  }

  function showPreviewImage(url) {
    preview.src = url;
    preview.hidden = false;
    video.hidden = true;
    canvas.hidden = true;
    emptyEl.hidden = true;
  }

  function resetPreview() {
    preview.hidden = true;
    preview.removeAttribute("src");
    video.hidden = true;
    canvas.hidden = true;
    emptyEl.hidden = false;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = "";
    }
  }

  async function decodeFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/") && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name || "")) {
      showError("Choose an image file.");
      return;
    }
    stopCamera();
    clearError();
    hideResults();
    setStatus("Reading image…");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    showPreviewImage(previewUrl);
    try {
      const bitmap = await loadImageSource(file);
      const result = decodeCanvasSource(bitmap.source, bitmap.width, bitmap.height, file.name || "Image", "attemptBoth");
      if (bitmap.close) bitmap.close();
      if (!result) {
        showError("No QR code was found in that image.");
        setStatus("Ready.");
        return;
      }
      showDecoded(result.decoded, result.image, file.name || "Image");
    } catch (err) {
      showError(err.message || "That image could not be decoded.");
      setStatus("Ready.");
    }
  }

  function stopScanLoop() {
    scanning = false;
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = 0;
    }
  }

  function stopCamera() {
    stopScanLoop();
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    video.srcObject = null;
    startBtn.disabled = false;
    stopBtn.disabled = true;
    startBtn.textContent = "Start camera";
  }

  function scanFrame() {
    if (!scanning || !stream) return;
    if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
      try {
        const image = drawToWork(video, video.videoWidth, video.videoHeight, MAX_FRAME_SIDE);
        const decoded = decodeImageData(image, "dontInvert") || decodeImageData(image, "onlyInvert");
        if (decoded) {
          canvas.width = image.width;
          canvas.height = image.height;
          canvas.getContext("2d").putImageData(image, 0, 0);
          canvas.hidden = false;
          video.hidden = true;
          emptyEl.hidden = true;
          stopCamera();
          showDecoded(decoded, image, "Camera");
          return;
        }
      } catch (err) {
        // A single unreadable frame should not stop the camera.
      }
    }
    scanTimer = setTimeout(scanFrame, SCAN_INTERVAL_MS);
  }

  async function listCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
    cameraSelect.replaceChildren();
    devices.forEach((device, index) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = device.label || `Camera ${index + 1}`;
      cameraSelect.appendChild(option);
    });
    cameraField.hidden = devices.length < 2;
  }

  function waitForVideoFrame(media, ms) {
    if (media.readyState >= 2 && media.videoWidth && media.videoHeight) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("The camera opened, but no picture arrived. Choose an image instead."));
      }, ms);
      function onReady() {
        if (media.videoWidth && media.videoHeight) {
          cleanup();
          resolve();
        }
      }
      function cleanup() {
        clearTimeout(timer);
        media.removeEventListener("loadeddata", onReady);
        media.removeEventListener("loadedmetadata", onReady);
        media.removeEventListener("playing", onReady);
      }
      media.addEventListener("loadeddata", onReady);
      media.addEventListener("loadedmetadata", onReady);
      media.addEventListener("playing", onReady);
    });
  }

  async function openCameraStream() {
    const attempts = [];
    if (cameraSelect.value) {
      attempts.push({ deviceId: { exact: cameraSelect.value } });
    } else {
      attempts.push({
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
      attempts.push(true);
    }
    let lastError = null;
    for (const videoConstraint of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraint });
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error("The camera could not be started.");
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError("This browser cannot open a camera. Choose an image instead.");
      return;
    }
    stopCamera();
    clearError();
    hideResults();
    resetPreview();
    setStatus("Requesting camera…");
    try {
      stream = await openCameraStream();
      video.srcObject = stream;
      video.hidden = false;
      emptyEl.hidden = true;
      startBtn.disabled = true;
      stopBtn.disabled = false;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {});
      }
      await waitForVideoFrame(video, 10000);
      await listCameras();
      scanning = true;
      setStatus("Point the camera at a QR code.");
      scanFrame();
    } catch (err) {
      stopCamera();
      resetPreview();
      const denied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
      showError(denied ? "Camera permission was denied. Choose an image instead." : err.message || "The camera could not be started.");
      setStatus("Ready.");
    }
  }

  function clearAll() {
    stopCamera();
    resetPreview();
    hideResults();
    clearError();
    fileInput.value = "";
    lastImage = null;
    setStatus("Ready.");
  }

  startBtn.addEventListener("click", startCamera);
  stopBtn.addEventListener("click", () => {
    stopCamera();
    resetPreview();
    setStatus("Camera stopped.");
  });
  clearBtn.addEventListener("click", clearAll);
  fileInput.addEventListener("change", () => {
    decodeFile(fileInput.files && fileInput.files[0]);
  });
  cameraSelect.addEventListener("change", () => {
    if (stream) startCamera();
  });

  ["dragenter", "dragover"].forEach((name) => {
    viewport.addEventListener(name, (event) => {
      event.preventDefault();
      viewport.classList.add("is-drop");
    });
  });
  ["dragleave", "drop"].forEach((name) => {
    viewport.addEventListener(name, (event) => {
      event.preventDefault();
      viewport.classList.remove("is-drop");
    });
  });
  viewport.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    decodeFile(file);
  });

  document.addEventListener("paste", (event) => {
    const items = event.clipboardData && event.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        event.preventDefault();
        decodeFile(item.getAsFile());
        return;
      }
    }
  });

  window.addEventListener("pagehide", stopCamera);

  window.ScanQRDebug = {
    decodeImageData,
    parsePayload,
    buildRows,
    decodeCanvasSource,
    readSymbolFormat,
  };
})();
