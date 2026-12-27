(() => {
  const tabs = Array.from(document.querySelectorAll('#gen-tabs [role="tab"]'));
  const panels = Array.from(document.querySelectorAll(".gen-panel"));
  const form = document.getElementById("gen-form");
  const eccEl = document.getElementById("gen-ecc");
  const errorEl = document.getElementById("gen-error");
  const emptyEl = document.getElementById("gen-empty");
  const canvas = document.getElementById("gen-qr");
  const payloadEl = document.getElementById("gen-payload");
  const downloadBtn = document.getElementById("gen-download");
  const printBtn = document.getElementById("gen-print");
  const copyBtn = document.getElementById("gen-copy");
  const netnameEl = document.getElementById("gen-netname");
  const metaEl = document.getElementById("gen-meta");
  const wifiSecurityGroup = document.getElementById("wifi-security");
  const wifiSecurityRadios = Array.from(wifiSecurityGroup.querySelectorAll("[data-security]"));
  const wifiPassword = document.getElementById("wifi-password");
  const wifiReveal = document.getElementById("wifi-reveal");
  const wifiPassHint = document.getElementById("wifi-pass-hint");
  const wifiSecurityHint = document.getElementById("wifi-security-hint");
  const wifiWarn = document.getElementById("wifi-warn");
  const noteEl = document.getElementById("gen-note");

  const DEFAULT_NOTE = "Everything stays in this browser session. The generator runs locally, so the page works without a backend.";
  const WIFI_NOTE = "Everything stays in this browser session. Nothing is uploaded. iPhone and Android cameras read this code and offer to join. The password is stored in the image, so share it only with people who should be on your network.";

  const SECURITY_LABEL = {
    WPA: "WPA / WPA2 / WPA3",
    WEP: "WEP",
    nopass: "Open network",
  };

  const titleTouched = {};

  let currentType = "text";
  let currentPayload = "";
  let currentQr = null;
  let currentSsid = "";
  let currentCaption = "";

  qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];

  function value(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || "").trim() : "";
  }

  function rawValue(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || "") : "";
  }

  function escapeWifi(text) {
    return String(text || "").replace(/[\\;,:\"]/g, (ch) => `\\${ch}`);
  }

  function cleanWifi(text) {
    return String(text || "").replace(/[\r\n]/g, "");
  }

  function wifiSsid() {
    return cleanWifi(rawValue("wifi-ssid"));
  }

  function wifiSecurity() {
    const selected = wifiSecurityRadios.find((radio) => radio.getAttribute("aria-checked") === "true");
    return selected ? selected.getAttribute("data-security") : "WPA";
  }

  function setWifiSecurity(kind) {
    wifiSecurityRadios.forEach((radio) => {
      radio.setAttribute("aria-checked", radio.getAttribute("data-security") === kind ? "true" : "false");
    });
  }

  function defaultCaption(type) {
    if (type === "wifi") return wifiSsid().trim();
    if (type === "location") return value("geo-query");
    if (type === "contact") return value("contact-name");
    if (type === "event") return value("event-title");
    return "";
  }

  function captionField(type) {
    return document.getElementById(`caption-${type}`);
  }

  function syncCaptionField(type) {
    const field = captionField(type);
    if (!field || titleTouched[type]) return;
    const source = defaultCaption(type);
    if (source || type === "wifi" || type === "location" || type === "contact" || type === "event") {
      field.value = source;
    }
  }

  function currentTitle(type) {
    const field = captionField(type);
    return field ? String(field.value || "").trim() : "";
  }

  function byteLength(text) {
    if (window.TextEncoder) return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  function wepKeyValid(pass) {
    return /^([\x20-\x7e]{5}|[\x20-\x7e]{13}|[0-9a-fA-F]{10}|[0-9a-fA-F]{26})$/.test(pass);
  }

  function wpaPasswordValid(pass) {
    return (pass.length >= 8 && pass.length <= 63) || /^[0-9a-fA-F]{64}$/.test(pass);
  }

  function wifiRequirementsMet(ssid) {
    if (!ssid.trim()) return false;
    const kind = wifiSecurity();
    const pass = wifiPassword.value;
    if (kind === "WPA") return wpaPasswordValid(pass);
    if (kind === "WEP") return wepKeyValid(pass);
    return true;
  }

  function updateWifiWarning(ssid) {
    const kind = wifiSecurity();
    const pass = wifiPassword.value;
    let message = "";
    if (!ssid.trim()) {
      wifiWarn.textContent = "";
      return;
    }
    if (byteLength(ssid) > 32) {
      message = "Network names are limited to 32 bytes. Some phones will reject a longer one.";
    } else if (kind === "WPA" && !pass) {
      message = "This security type needs a password. Choose Open if the network has none.";
    } else if (kind === "WPA" && pass.length < 8) {
      message = "WPA passwords are usually at least 8 characters.";
    } else if (kind === "WPA" && !wpaPasswordValid(pass)) {
      message = "Use 8–63 characters, or exactly 64 hexadecimal digits.";
    } else if (kind === "WEP" && !pass) {
      message = "WEP networks need a key. Choose Open if the network has none.";
    } else if (kind === "WEP" && !wepKeyValid(pass)) {
      message = "WEP keys are usually 5 or 13 characters, or 10 or 26 hex digits.";
    }
    wifiWarn.textContent = message;
  }

  function escapeVcard(text) {
    return String(text || "")
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  function digits(text) {
    return String(text || "").replace(/[^\d+]/g, "");
  }

  function icsStamp(localValue) {
    if (!localValue) return "";
    const date = new Date(localValue);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return (
      date.getUTCFullYear() +
      pad(date.getUTCMonth() + 1) +
      pad(date.getUTCDate()) +
      "T" +
      pad(date.getUTCHours()) +
      pad(date.getUTCMinutes()) +
      pad(date.getUTCSeconds()) +
      "Z"
    );
  }

  function normalizeUrl(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  }

  function buildPayload(type) {
    if (type === "text") return rawValue("text-value").replace(/\s+$/, "");
    if (type === "url") return normalizeUrl(value("url-value"));
    if (type === "wifi") {
      const ssid = wifiSsid();
      if (!ssid.trim()) return "";
      const security = wifiSecurity();
      const parts = [`WIFI:T:${security}`, `S:${escapeWifi(ssid)}`];
      if (security !== "nopass") parts.push(`P:${escapeWifi(cleanWifi(rawValue("wifi-password")))}`);
      if (document.getElementById("wifi-hidden").checked) parts.push("H:true");
      return `${parts.join(";")};;`;
    }
    if (type === "email") {
      const to = value("email-to");
      if (!to) return "";
      const params = new URLSearchParams();
      if (value("email-subject")) params.set("subject", value("email-subject"));
      if (rawValue("email-body").trim()) params.set("body", rawValue("email-body"));
      const query = params.toString();
      return `mailto:${to}${query ? `?${query}` : ""}`;
    }
    if (type === "phone") {
      const number = digits(value("phone-number"));
      return number ? `tel:${number}` : "";
    }
    if (type === "sms") {
      const number = digits(value("sms-number"));
      if (!number) return "";
      return `SMSTO:${number}:${rawValue("sms-message")}`;
    }
    if (type === "contact") {
      const name = value("contact-name");
      if (!name) return "";
      const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${escapeVcard(name)}`, `N:${escapeVcard(name)};;;;`];
      if (value("contact-org")) lines.push(`ORG:${escapeVcard(value("contact-org"))}`);
      if (value("contact-title")) lines.push(`TITLE:${escapeVcard(value("contact-title"))}`);
      if (value("contact-phone")) lines.push(`TEL:${escapeVcard(value("contact-phone"))}`);
      if (value("contact-email")) lines.push(`EMAIL:${escapeVcard(value("contact-email"))}`);
      if (value("contact-url")) lines.push(`URL:${escapeVcard(normalizeUrl(value("contact-url")))}`);
      if (rawValue("contact-address").trim()) lines.push(`ADR:;;${escapeVcard(rawValue("contact-address").trim())};;;;`);
      lines.push("END:VCARD");
      return lines.join("\n");
    }
    if (type === "location") {
      const lat = value("geo-lat");
      const lon = value("geo-lon");
      if (!lat || !lon) return "";
      if (!/^-?\d+(\.\d+)?$/.test(lat) || !/^-?\d+(\.\d+)?$/.test(lon)) {
        throw new Error("Latitude and longitude need to be decimal numbers.");
      }
      const query = value("geo-query");
      return query ? `geo:${lat},${lon}?q=${encodeURIComponent(query)}` : `geo:${lat},${lon}`;
    }
    if (type === "event") {
      const title = value("event-title");
      const start = icsStamp(value("event-start"));
      if (!title || !start) return "";
      const lines = ["BEGIN:VEVENT", `SUMMARY:${escapeVcard(title)}`, `DTSTART:${start}`];
      const end = icsStamp(value("event-end"));
      if (end) lines.push(`DTEND:${end}`);
      if (value("event-location")) lines.push(`LOCATION:${escapeVcard(value("event-location"))}`);
      if (rawValue("event-details").trim()) lines.push(`DESCRIPTION:${escapeVcard(rawValue("event-details").trim())}`);
      lines.push("END:VEVENT");
      return lines.join("\n");
    }
    if (type === "whatsapp") {
      const number = digits(value("wa-number")).replace(/^\+/, "");
      if (!number) return "";
      const message = rawValue("wa-message").trim();
      return message ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : `https://wa.me/${number}`;
    }
    return "";
  }

  function wrapCaption(ctx, text, maxWidth) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let line = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const next = `${line} ${words[i]}`;
      if (ctx.measureText(next).width <= maxWidth) line = next;
      else {
        lines.push(line);
        line = words[i];
      }
    }
    lines.push(line);
    if (lines.length <= 2) return lines;
    return [lines[0], ellipsize(ctx, lines.slice(1).join(" "), maxWidth)];
  }

  function captionLayout(ctx, caption, width) {
    const text = String(caption || "").trim();
    if (!text) return { lines: [], fontSize: 0, lineHeight: 0, block: 0 };
    let fontSize = 22;
    const maxWidth = Math.max(40, width - 32);
    let lines = [];
    while (fontSize >= 14) {
      ctx.font = `600 ${fontSize}px "Avenir Next", "Segoe UI", sans-serif`;
      lines = wrapCaption(ctx, text, maxWidth);
      if (lines.every((line) => ctx.measureText(line).width <= maxWidth)) break;
      fontSize -= 1;
    }
    ctx.font = `600 ${fontSize}px "Avenir Next", "Segoe UI", sans-serif`;
    lines = wrapCaption(ctx, text, maxWidth);
    if (lines.length) lines[lines.length - 1] = ellipsize(ctx, lines[lines.length - 1], maxWidth);
    const lineHeight = fontSize + 6;
    return {
      lines,
      fontSize,
      lineHeight,
      block: 16 + lines.length * lineHeight + 18,
    };
  }

  function paintCaption(ctx, layout, width, top) {
    if (!layout.lines.length) return;
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#0c1f1a";
    ctx.font = `600 ${layout.fontSize}px "Avenir Next", "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    let y = top + 12;
    layout.lines.forEach((line) => {
      ctx.fillText(line, width / 2, y);
      y += layout.lineHeight;
    });
  }

  function drawQr(qr, caption) {
    const cell = 10;
    const quiet = cell * 4;
    const n = qr.getModuleCount();
    const size = n * cell + quiet * 2;
    const measure = canvas.getContext("2d");
    const layout = captionLayout(measure, caption, size);
    canvas.width = size;
    canvas.height = size + layout.block;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000000";
    for (let row = 0; row < n; row += 1) {
      for (let col = 0; col < n; col += 1) {
        if (qr.isDark(row, col)) {
          ctx.fillRect(quiet + col * cell, quiet + row * cell, cell, cell);
        }
      }
    }
    paintCaption(ctx, layout, size, size);
  }

  function clearPreview() {
    currentQr = null;
    currentPayload = "";
    currentSsid = "";
    currentCaption = "";
    canvas.hidden = true;
    canvas.width = 0;
    canvas.height = 0;
    emptyEl.hidden = false;
    payloadEl.hidden = true;
    payloadEl.textContent = "";
    netnameEl.hidden = true;
    netnameEl.textContent = "";
    metaEl.hidden = true;
    metaEl.textContent = "";
    downloadBtn.disabled = true;
    printBtn.disabled = true;
    copyBtn.disabled = true;
  }

  function syncWifiPassword() {
    const open = wifiSecurity() === "nopass";
    wifiPassword.disabled = open;
    wifiReveal.disabled = open;
    if (open) {
      wifiPassword.value = "";
      wifiPassword.type = "password";
      wifiReveal.textContent = "Show";
      wifiReveal.setAttribute("aria-pressed", "false");
      wifiPassHint.textContent = "Not used for an open network.";
      wifiSecurityHint.textContent = "Open networks have no password.";
    } else if (wifiSecurity() === "WEP") {
      wifiPassHint.textContent = "Usually 5 or 13 characters, or 10 or 26 hex digits.";
      wifiSecurityHint.textContent = "WEP is an older option. Use it only when the router requires it.";
    } else {
      wifiPassHint.textContent = "8–63 characters, or 64 hexadecimal digits. WPA3 personal uses this same setting.";
      wifiSecurityHint.textContent = "Use WPA / WPA2 for WPA, WPA2, and WPA3 personal networks.";
    }
  }

  function drawModules(ctx, qr, originX, originY, cell) {
    const n = qr.getModuleCount();
    ctx.fillStyle = "#000000";
    for (let row = 0; row < n; row += 1) {
      for (let col = 0; col < n; col += 1) {
        if (qr.isDark(row, col)) {
          ctx.fillRect(originX + col * cell, originY + row * cell, cell, cell);
        }
      }
    }
  }

  function fitFont(ctx, text, maxWidth) {
    let size = 32;
    while (size > 16) {
      ctx.font = `600 ${size}px "Avenir Next", "Segoe UI", sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) return size;
      size -= 1;
    }
    return 16;
  }

  function ellipsize(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let clipped = text;
    while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
      clipped = clipped.slice(0, -1);
    }
    return `${clipped}…`;
  }

  function paintWifiPoster(target, qr, caption) {
    const cell = 16;
    const quiet = cell * 4;
    const n = qr.getModuleCount();
    const qrSize = n * cell;
    const side = 56;
    const width = qrSize + quiet * 2 + side * 2;
    const top = 48;
    const captionText = String(caption || "").trim();
    let nameSize = 32;
    const gap = 28;
    const bottom = 52;
    const height = top + quiet + qrSize + quiet + gap + (captionText ? nameSize + 28 : 0) + 28 + bottom;
    target.width = width;
    target.height = height;
    const ctx = target.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    drawModules(ctx, qr, side + quiet, top + quiet, cell);

    const maxText = width - side * 2;
    let cursorY = top + quiet + qrSize + quiet + gap;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (captionText) {
      nameSize = fitFont(ctx, captionText, maxText);
      ctx.font = `600 ${nameSize}px "Avenir Next", "Segoe UI", sans-serif`;
      ctx.fillStyle = "#0c1f1a";
      ctx.fillText(ellipsize(ctx, captionText, maxText), width / 2, cursorY);
      cursorY += nameSize + 10;
    }
    ctx.font = '500 16px "Avenir Next", "Segoe UI", sans-serif';
    ctx.fillStyle = "#2a4a40";
    ctx.fillText("Scan to join Wi-Fi", width / 2, cursorY);
  }

  function wifiFileName(ssid) {
    let base = ssid.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim();
    if (!base) base = "wifi";
    if (base.length > 48) base = base.slice(0, 48).trim();
    return `${base} Wi-Fi QR.png`;
  }

  function render() {
    errorEl.textContent = "";
    syncCaptionField(currentType);
    if (currentType === "wifi") updateWifiWarning(wifiSsid());
    else wifiWarn.textContent = "";
    let payload = "";
    try {
      payload = buildPayload(currentType);
    } catch (err) {
      clearPreview();
      errorEl.textContent = err.message || "Those details could not be encoded.";
      return;
    }
    if (!payload) {
      clearPreview();
      return;
    }
    try {
      const qr = qrcode(0, eccEl.value || "M");
      qr.addData(payload);
      qr.make();
      currentQr = qr;
      currentPayload = payload;
      currentCaption = currentTitle(currentType);
      drawQr(qr, currentCaption);
      canvas.hidden = false;
      canvas.setAttribute(
        "aria-label",
        currentCaption
          ? `QR code for ${currentCaption}`
          : currentType === "wifi"
            ? `QR code for ${wifiSsid()}`
            : `QR code for ${currentType}`
      );
      emptyEl.hidden = true;
      netnameEl.hidden = true;
      netnameEl.textContent = "";
      if (currentType === "wifi") {
        currentSsid = wifiSsid();
        const bits = [SECURITY_LABEL[wifiSecurity()] || wifiSecurity()];
        if (document.getElementById("wifi-hidden").checked) bits.push("Hidden");
        metaEl.hidden = false;
        metaEl.textContent = bits.join("  ·  ");
        payloadEl.hidden = true;
        payloadEl.textContent = "";
        const ready = wifiRequirementsMet(currentSsid);
        downloadBtn.disabled = !ready;
        printBtn.disabled = !ready;
        copyBtn.disabled = !ready;
      } else {
        metaEl.hidden = true;
        metaEl.textContent = "";
        payloadEl.hidden = false;
        payloadEl.textContent = payload;
        downloadBtn.disabled = false;
        printBtn.disabled = true;
        copyBtn.disabled = false;
      }
    } catch (err) {
      clearPreview();
      errorEl.textContent = "Those details are too long to fit in a QR code.";
    }
  }

  function selectTab(type) {
    currentType = type;
    tabs.forEach((tab) => {
      const selected = tab.id === `tab-${type}`;
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    });
    panels.forEach((panel) => {
      panel.hidden = panel.id !== `panel-${type}`;
    });
    printBtn.hidden = type !== "wifi";
    noteEl.textContent = type === "wifi" ? WIFI_NOTE : DEFAULT_NOTE;
    render();
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function download() {
    if (!currentQr || downloadBtn.disabled) return;
    if (currentType === "wifi") {
      const poster = document.createElement("canvas");
      paintWifiPoster(poster, currentQr, currentCaption);
      poster.toBlob((blob) => downloadBlob(blob, wifiFileName(currentCaption || currentSsid)), "image/png");
      return;
    }
    canvas.toBlob((blob) => downloadBlob(blob, `gen-qr-${currentType}.png`), "image/png");
  }

  async function copyPayload() {
    if (!currentPayload) return;
    try {
      await navigator.clipboard.writeText(currentPayload);
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = "Copy payload";
      }, 1200);
    } catch {
      errorEl.textContent = "The payload could not be copied.";
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => selectTab(tab.id.replace(/^tab-/, "")));
  });

  document.getElementById("gen-tabs").addEventListener("keydown", (event) => {
    const index = tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    if (next === index) return;
    event.preventDefault();
    tabs[next].focus();
    selectTab(tabs[next].id.replace(/^tab-/, ""));
  });

  form.addEventListener("input", (event) => {
    if (event.target && String(event.target.id || "").startsWith("caption-")) {
      titleTouched[currentType] = true;
    }
    render();
  });
  form.addEventListener("change", render);
  form.addEventListener("submit", (event) => event.preventDefault());
  wifiSecurityRadios.forEach((radio) => {
    radio.addEventListener("click", () => {
      setWifiSecurity(radio.getAttribute("data-security"));
      syncWifiPassword();
      render();
    });
  });
  wifiSecurityGroup.addEventListener("keydown", (event) => {
    let dir = 0;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") dir = 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") dir = -1;
    if (!dir) return;
    event.preventDefault();
    const index = wifiSecurityRadios.findIndex((radio) => radio.getAttribute("aria-checked") === "true");
    const next = (index + dir + wifiSecurityRadios.length) % wifiSecurityRadios.length;
    wifiSecurityRadios[next].click();
    wifiSecurityRadios[next].focus();
  });
  wifiReveal.addEventListener("click", () => {
    const showing = wifiPassword.type === "password";
    wifiPassword.type = showing ? "text" : "password";
    wifiReveal.textContent = showing ? "Hide" : "Show";
    wifiReveal.setAttribute("aria-pressed", showing ? "true" : "false");
  });
  downloadBtn.addEventListener("click", download);
  printBtn.addEventListener("click", () => {
    if (printBtn.disabled || !currentQr || currentType !== "wifi") return;
    window.print();
  });
  copyBtn.addEventListener("click", copyPayload);

  syncWifiPassword();
  selectTab("text");

  window.GenQRDebug = { buildPayload, selectTab, render, currentTitle };
})();
