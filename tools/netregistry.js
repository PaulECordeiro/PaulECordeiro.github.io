(() => {
  const HOST_RE = /^[a-z0-9._-]+$/;
  const RDAP_BOOTSTRAP = "https://rdap.org/domain/";
  const DOH_RESOLVERS = [
    { name: "Cloudflare", url: "https://cloudflare-dns.com/dns-query" },
    { name: "Google", url: "https://dns.google/resolve" },
  ];
  const TYPE_NAMES = {
    1: "A",
    2: "NS",
    5: "CNAME",
    6: "SOA",
    15: "MX",
    16: "TXT",
    28: "AAAA",
    43: "DS",
    48: "DNSKEY",
    64: "SVCB",
    65: "HTTPS",
    257: "CAA",
  };

  const DNSSEC_ALGORITHMS = {
    5: "RSASHA1",
    7: "RSASHA1-NSEC3-SHA1",
    8: "RSASHA256",
    10: "RSASHA512",
    13: "ECDSAP256SHA256",
    14: "ECDSAP384SHA384",
    15: "ED25519",
    16: "ED448",
  };
  const DS_DIGESTS = { 1: "SHA-1", 2: "SHA-256", 4: "SHA-384" };
  const STATUS_NOTES = {
    clientdeleteprohibited: "registrar lock, cannot be deleted",
    clienttransferprohibited: "registrar lock, cannot be transferred",
    clientupdateprohibited: "registrar lock, cannot be updated",
    clientrenewprohibited: "registrar lock, cannot be renewed",
    clienthold: "registrar hold, not published in DNS",
    serverdeleteprohibited: "registry lock, cannot be deleted",
    servertransferprohibited: "registry lock, cannot be transferred",
    serverupdateprohibited: "registry lock, cannot be updated",
    serverrenewprohibited: "registry lock, cannot be renewed",
    serverhold: "registry hold, not published in DNS",
    pendingdelete: "pending deletion",
    pendingtransfer: "pending transfer",
    pendingupdate: "pending update",
    pendingcreate: "pending creation",
    pendingrestore: "pending restore",
    redemptionperiod: "redemption period",
    addperiod: "add grace period",
    autorenewperiod: "auto-renew grace period",
    renewperiod: "renew grace period",
    transferperiod: "transfer grace period",
    ok: "no locks or holds",
    active: "active",
    inactive: "not published in DNS",
  };
  const BAD_STATUSES = new Set([
    "clienthold",
    "serverhold",
    "pendingdelete",
    "redemptionperiod",
    "inactive",
  ]);

  class LookupError extends Error {
    constructor(message) {
      super(message);
      this.name = "LookupError";
    }
  }

  function shortError(err, limit = 240) {
    const text = String(err && err.message ? err.message : err || "")
      .replace(/\s+/g, " ")
      .trim();
    const shown = text || (err && err.name) || "request failed";
    if (shown.length > limit) return `${shown.slice(0, limit - 1)}…`;
    return shown;
  }

  function isIpAddress(host) {
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      return host.split(".").every((part) => Number(part) <= 255);
    }
    return host.includes(":");
  }

  function toAsciiHost(host) {
    const candidate = String(host || "")
      .trim()
      .replace(/^\.+|\.+$/g, "")
      .toLowerCase();
    if (!candidate) throw new LookupError("empty domain");
    if (isIpAddress(candidate)) {
      throw new LookupError("expected a domain name, not an IP address");
    }
    let ascii = "";
    try {
      ascii = new URL(`http://${candidate}`).hostname;
    } catch {
      ascii = "";
    }
    if (!ascii) {
      if (/^[\u0000-\u007f]*$/.test(candidate) && HOST_RE.test(candidate)) {
        ascii = candidate;
      } else {
        throw new LookupError(`invalid domain name: ${host}`);
      }
    }
    ascii = ascii.toLowerCase();
    if (!HOST_RE.test(ascii) || ascii.length > 253 || !ascii.includes(".")) {
      throw new LookupError(`invalid domain name: ${host}`);
    }
    const labels = ascii.split(".");
    if (labels.some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
      throw new LookupError(`invalid domain name: ${host}`);
    }
    return ascii;
  }

  function normalizeHost(value) {
    const raw = String(value || "").trim();
    if (!raw) throw new LookupError("empty domain");
    if (raw.includes("://") || raw.startsWith("//")) {
      let parsed;
      try {
        parsed = new URL(raw.includes("://") ? raw : `http:${raw}`);
      } catch {
        throw new LookupError(`could not parse a host from ${JSON.stringify(value)}`);
      }
      if (!parsed.hostname) {
        throw new LookupError(`could not parse a host from ${JSON.stringify(value)}`);
      }
      return toAsciiHost(parsed.hostname);
    }
    const token = raw.split("/")[0].trim();
    if (token.startsWith("[") && token.includes("]")) {
      return toAsciiHost(token.slice(1, token.indexOf("]")));
    }
    try {
      return toAsciiHost(token);
    } catch (err) {
      const colonCount = (token.match(/:/g) || []).length;
      if (colonCount === 1) {
        const splitAt = token.lastIndexOf(":");
        const host = token.slice(0, splitAt);
        const maybePort = token.slice(splitAt + 1);
        if (/^\d+$/.test(maybePort)) return toAsciiHost(host);
      }
      throw err;
    }
  }

  function unescapeText(value) {
    let output = "";
    let index = 0;
    while (index < value.length) {
      if (value[index] !== "\\" || index + 1 >= value.length) {
        output += value[index];
        index += 1;
        continue;
      }
      const digits = value.slice(index + 1, index + 4);
      if (digits.length === 3 && /^\d{3}$/.test(digits)) {
        output += String.fromCharCode(Number(digits));
        index += 4;
        continue;
      }
      output += value[index + 1];
      index += 2;
    }
    return output;
  }

  function txtRdata(rdata) {
    const parts = [];
    const re = /"((?:\\.|[^"\\])*)"/g;
    let match = re.exec(rdata);
    while (match) {
      parts.push(match[1]);
      match = re.exec(rdata);
    }
    if (!parts.length) return unescapeText(rdata.trim());
    return parts.map(unescapeText).join("");
  }

  function typeName(type) {
    return TYPE_NAMES[type] || `TYPE${type}`;
  }

  function recordsFromSection(section) {
    return (section || []).map((record) => ({
      owner: String(record.name || "")
        .replace(/\.+$/, "")
        .toLowerCase(),
      ttl: Number(record.TTL) || 0,
      rtype: typeName(record.type),
      rdata: String(record.data || "").trim(),
    }));
  }

  async function fetchJson(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  async function dnsQuery(name, qtype, timeoutMs) {
    let lastError = "no DNS servers could be reached";
    for (const resolver of DOH_RESOLVERS) {
      try {
        const url = new URL(resolver.url);
        url.searchParams.set("name", name);
        url.searchParams.set("type", qtype);
        const response = await fetchJson(
          url.toString(),
          { headers: { Accept: "application/dns-json" } },
          timeoutMs
        );
        if (!response.ok) {
          lastError = `HTTP ${response.status} from ${resolver.name}`;
          continue;
        }
        const payload = await response.json();
        const records = recordsFromSection(payload.Answer);
        if (String(qtype).toUpperCase() === "SOA") {
          records.push(...recordsFromSection(payload.Authority).filter((record) => record.rtype === "SOA"));
        }
        return { records, error: null, status: payload.Status };
      } catch (err) {
        lastError = err && err.name === "AbortError" ? "timed out" : shortError(err);
      }
    }
    return { records: [], error: lastError, status: null };
  }

  async function discoverApex(name, timeoutMs) {
    let current = name;
    let error = null;
    while (current.includes(".")) {
      const result = await dnsQuery(current, "SOA", timeoutMs);
      error = result.error;
      const soa = result.records.find((record) => record.rtype === "SOA");
      if (soa) return { apex: soa.owner || current, records: result.records.filter((record) => record.rtype === "SOA"), error: null };
      const parent = current.split(".").slice(1).join(".");
      if (parent === current) break;
      current = parent;
    }
    return { apex: name, records: [], error };
  }

  async function hostAddresses(host, timeoutMs) {
    if (!host || host === ".") return [];
    const [a, aaaa] = await Promise.all([
      dnsQuery(host, "A", timeoutMs),
      dnsQuery(host, "AAAA", timeoutMs),
    ]);
    const found = [];
    for (const record of [...a.records, ...aaaa.records]) {
      if ((record.rtype === "A" || record.rtype === "AAAA") && record.rdata && !found.includes(record.rdata)) {
        found.push(record.rdata);
      }
    }
    found.sort((left, right) => {
      const family = Number(left.includes(":")) - Number(right.includes(":"));
      if (family) return family;
      return left < right ? -1 : left > right ? 1 : 0;
    });
    return found;
  }

  function formatInterval(seconds) {
    let rem = seconds;
    const days = Math.floor(rem / 86400);
    rem %= 86400;
    const hours = Math.floor(rem / 3600);
    rem %= 3600;
    const minutes = Math.floor(rem / 60);
    const secs = rem % 60;
    const parts = [];
    if (days) parts.push(`${days}d`);
    if (hours) parts.push(`${hours}h`);
    if (minutes) parts.push(`${minutes}m`);
    if (secs || !parts.length) parts.push(`${secs}s`);
    return parts.join(" ");
  }

  function serialDisplay(serial) {
    const match = /^(20\d{2})(\d{2})(\d{2})(\d{2})$/.exec(serial);
    if (!match) return serial;
    const [, year, month, day, sequence] = match;
    if (!(Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31)) return serial;
    return `${serial} (${year}-${month}-${day} #${Number(sequence)})`;
  }

  function rnameToEmail(rname) {
    const name = rname.replace(/\.+$/, "");
    const dot = name.indexOf(".");
    if (dot === -1) return name;
    return `${name.slice(0, dot)}@${name.slice(dot + 1)}`;
  }

  function algorithmName(value) {
    const number = Number(value);
    if (!Number.isInteger(number)) return value;
    return DNSSEC_ALGORITHMS[number] || `algorithm ${number}`;
  }

  function digestName(value) {
    const number = Number(value);
    if (!Number.isInteger(number)) return value;
    return DS_DIGESTS[number] || `digest ${number}`;
  }

  function spfVerdict(record) {
    const matches = record.toLowerCase().match(/(?:^|\s)([+\-~?]?)all(?:\s|$)/g);
    if (!matches) return { note: "no all mechanism", bad: false };
    const last = matches[matches.length - 1];
    const qualifierMatch = /([+\-~?]?)all/.exec(last);
    const qualifier = qualifierMatch ? qualifierMatch[1] : "";
    const notes = {
      "-": "fail",
      "~": "softfail",
      "?": "neutral",
      "+": "allows any sender",
      "": "allows any sender",
    };
    return { note: notes[qualifier] || qualifier, bad: qualifier === "+" || qualifier === "" };
  }

  function dmarcPolicy(record) {
    const match = /(?:^|;)\s*p\s*=\s*([a-z]+)/i.exec(record);
    if (!match) return "no p=";
    return `p=${match[1].toLowerCase()}`;
  }

  function formatHttps(rdata) {
    return rdata || "present";
  }

  function recordsOf(records, rtype) {
    return (records || []).filter((record) => record.rtype === rtype);
  }

  function uniqueText(values) {
    const found = [];
    for (const value of values) {
      if (value && !found.includes(value)) found.push(value);
    }
    return found;
  }

  function row(label, value, options = {}) {
    return {
      label,
      value,
      error: Boolean(options.error),
      domain: Boolean(options.domain),
    };
  }

  async function endpointLine(host, missing, timeoutMs) {
    if (!host || host === ".") return { text: ".", error: false };
    const addresses = await hostAddresses(host, timeoutMs);
    if (!addresses.length) return { text: `${host} (${missing})`, error: true };
    return { text: `${host} (${addresses.join(", ")})`, error: false };
  }

  async function renderDns(apex, data, dnsError, timeoutMs) {
    const rows = [];
    const nsRecords = recordsOf(data.NS, "NS");
    const soaRecords = recordsOf(data.SOA, "SOA");
    const found = Boolean(nsRecords.length || soaRecords.length);
    if (!found) {
      rows.push(row("NS", dnsError || "not found", { error: true }));
      return { found: false, rows };
    }

    const sortedNs = [...nsRecords].sort((left, right) =>
      left.rdata.replace(/\.+$/, "").toLowerCase().localeCompare(right.rdata.replace(/\.+$/, "").toLowerCase())
    );
    if (sortedNs.length) {
      const lines = await Promise.all(
        sortedNs.map((record) => endpointLine(record.rdata.replace(/\.+$/, "").toLowerCase(), "no address", timeoutMs))
      );
      lines.forEach((line, index) => {
        rows.push(row(index === 0 ? "NS" : "", line.text, { error: line.error }));
      });
    } else {
      rows.push(row("NS", "(none)", { error: true }));
    }

    const soaParts = soaRecords[0] ? soaRecords[0].rdata.split(/\s+/) : [];
    if (soaParts.length >= 7) {
      const [mname, rname, serial, refresh, retry, expire, minimum] = soaParts;
      rows.push(row("SOA", `primary ${mname.replace(/\.+$/, "").toLowerCase()}`));
      rows.push(row("", `admin ${rnameToEmail(rname)}`));
      rows.push(row("", `serial ${serialDisplay(serial)}`));
      rows.push(
        row(
          "",
          `refresh ${formatInterval(Number(refresh))}, retry ${formatInterval(Number(retry))}, expire ${formatInterval(Number(expire))}, minimum ${formatInterval(Number(minimum))}`
        )
      );
    } else if (soaRecords.length) {
      rows.push(row("SOA", soaRecords[0].rdata));
    } else {
      rows.push(row("SOA", "(none)", { error: true }));
    }

    const addressRecords = recordsOf(data.A, "A");
    const aaaaRecords = recordsOf(data.AAAA, "AAAA");
    rows.push(row("A", uniqueText(addressRecords.map((record) => record.rdata)).join(", ") || "(none)"));
    rows.push(row("AAAA", uniqueText(aaaaRecords.map((record) => record.rdata)).join(", ") || "(none)"));

    const cnames = recordsOf(data.CNAME, "CNAME").map((record) => record.rdata.replace(/\.+$/, "").toLowerCase());
    if (cnames.length) rows.push(row("CNAME", uniqueText(cnames).join(", ")));

    const parsedMx = [];
    for (const record of recordsOf(data.MX, "MX")) {
      const parts = record.rdata.split(/\s+/, 2);
      if (parts.length !== 2) continue;
      const priority = Number(parts[0]);
      if (!Number.isInteger(priority)) continue;
      parsedMx.push([priority, parts[1].replace(/\.+$/, "").toLowerCase()]);
    }
    parsedMx.sort((left, right) => left[0] - right[0] || (left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0));
    if (!parsedMx.length) {
      rows.push(row("MX", "(none)"));
      if (addressRecords.length || aaaaRecords.length) {
        rows.push(row("", "mail would fall back to the address records"));
      }
    } else {
      const rendered = await Promise.all(
        parsedMx.map(async ([priority, exchange]) => {
          if (!exchange || exchange === ".") {
            return { text: `${priority} . (does not accept mail)`, error: false, nullMx: true };
          }
          const shown = await endpointLine(exchange, "no address", timeoutMs);
          return { text: `${priority} ${shown.text}`, error: shown.error, nullMx: false };
        })
      );
      rendered.forEach((line, index) => {
        rows.push(row(index === 0 ? "MX" : "", line.text, { error: line.error }));
      });
      const nulls = rendered.filter((line) => line.nullMx);
      if (nulls.length && nulls.length !== rendered.length) {
        rows.push(row("", "null MX is mixed with other exchangers", { error: true }));
      }
    }

    const txtValues = uniqueText(recordsOf(data.TXT, "TXT").map((record) => txtRdata(record.rdata)));
    const spf = txtValues.filter((value) => value.toLowerCase().startsWith("v=spf1"));
    if (txtValues.length) {
      txtValues.forEach((value, index) => rows.push(row(index === 0 ? "TXT" : "", value)));
    } else {
      rows.push(row("TXT", "(none)"));
    }
    if (!spf.length) {
      rows.push(row("SPF", "(none)"));
    } else {
      const multiple = spf.length > 1;
      spf.forEach((value, index) => {
        const verdict = spfVerdict(value);
        const prefix = multiple && index === 0 ? `${spf.length} records; ` : "";
        rows.push(row(index === 0 ? "SPF" : "", `${prefix}${value} (${verdict.note})`, { error: multiple || verdict.bad }));
      });
    }

    rows.push(...renderDmarc(apex, data.DMARC || []));
    rows.push(...renderNamedTxt("MTA-STS", data["MTA-STS"] || [], "v=stsv1"));
    rows.push(...renderNamedTxt("TLS-RPT", data["TLS-RPT"] || [], "v=tlsrptv1"));

    const caa = recordsOf(data.CAA, "CAA");
    if (caa.length) {
      caa.forEach((record, index) => rows.push(row(index === 0 ? "CAA" : "", record.rdata)));
    } else {
      rows.push(row("CAA", "(none) — any certificate authority may issue"));
    }

    rows.push(...renderDnssec(data.DS || [], data.DNSKEY || []));
    rows.push(...renderService("HTTPS", data.HTTPS || [], "HTTPS"));
    rows.push(...renderService("SVCB", data.SVCB || [], "SVCB"));
    return { found: true, rows };
  }

  function renderDmarc(apex, records) {
    const texts = uniqueText(
      records
        .filter((record) => record.rtype === "TXT")
        .map((record) => txtRdata(record.rdata))
        .filter(Boolean)
    );
    const policies = texts.filter((value) => value.toLowerCase().startsWith("v=dmarc1"));
    const chosen = policies.length ? policies : texts;
    let alias = null;
    const expected = `_dmarc.${apex}`;
    for (const record of records) {
      if (record.rtype === "CNAME") {
        alias = record.rdata.replace(/\.+$/, "").toLowerCase();
        break;
      }
      if (record.rtype === "TXT" && record.owner !== expected) {
        alias = record.owner;
        break;
      }
    }
    if (!chosen.length) return [row("DMARC", "(none)")];
    return chosen.map((value, index) => {
      const via = alias ? ` via ${alias}` : "";
      return row(index === 0 ? "DMARC" : "", `${dmarcPolicy(value)} — ${value}${via}`);
    });
  }

  function renderNamedTxt(label, records, prefix) {
    const values = uniqueText(
      records.filter((record) => record.rtype === "TXT").map((record) => txtRdata(record.rdata))
    );
    const chosen = values.filter((value) => value.toLowerCase().startsWith(prefix));
    const shown = chosen.length ? chosen : values;
    if (!shown.length) return [];
    return shown.map((value, index) => row(index === 0 ? label : "", value));
  }

  function renderDnssec(dsRecords, keyRecords) {
    const dsLines = [];
    for (const record of recordsOf(dsRecords, "DS")) {
      const parts = record.rdata.split(/\s+/);
      if (parts.length < 4) {
        dsLines.push(record.rdata);
        continue;
      }
      const [keytag, algorithm, digestType, ...digest] = parts;
      dsLines.push(`DS ${keytag} ${algorithmName(algorithm)} ${digestName(digestType)} ${digest.join("")}`);
    }
    const groups = new Map();
    for (const record of recordsOf(keyRecords, "DNSKEY")) {
      const parts = record.rdata.split(/\s+/);
      if (parts.length < 3) continue;
      const [flags, , algorithm] = parts;
      const kind = flags === "257" ? "KSK" : flags === "256" ? "ZSK" : `flags ${flags}`;
      const key = `${kind}\0${algorithmName(algorithm)}`;
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    const keyLines = [...groups.entries()]
      .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
      .map(([key, count]) => {
        const [kind, algorithm] = key.split("\0");
        const suffix = count > 1 ? ` ×${count}` : "";
        return `DNSKEY ${kind} ${algorithm}${suffix}`;
      });
    if (dsLines.length) {
      return [
        row("DNSSEC", "signed"),
        ...dsLines.map((line) => row("", line)),
        ...keyLines.map((line) => row("", line)),
      ];
    }
    if (keyLines.length) {
      return [row("DNSSEC", "DNSKEY published, no DS delegation"), ...keyLines.map((line) => row("", line))];
    }
    return [row("DNSSEC", "unsigned")];
  }

  function renderService(label, records, rtype) {
    const values = uniqueText(
      records.filter((record) => record.rtype === rtype || record.rtype === label).map((record) => formatHttps(record.rdata))
    );
    if (!values.length) return [];
    return values.map((value, index) => row(index === 0 ? label : "", value));
  }

  function parseTime(value) {
    const text = String(value || "").trim();
    if (!text || text.toUpperCase() === "REDACTED") return null;
    const normalized = text.endsWith("Z") ? `${text.slice(0, -1)}+00:00` : text;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed;
  }

  function formatPast(value, now) {
    const parsed = parseTime(value);
    if (!parsed) return value.length >= 10 ? value.slice(0, 10) : value;
    const days = Math.floor((now.getTime() - parsed.getTime()) / 86400000);
    const when = parsed.toISOString().slice(0, 10);
    if (days < 0) return `${when} (in the future)`;
    if (days === 0) return `${when} (today)`;
    if (days >= 365) {
      const years = Math.floor(days / 365);
      return `${when} (${years} ${years === 1 ? "year" : "years"} ago)`;
    }
    return `${when} (${days} ${days === 1 ? "day" : "days"} ago)`;
  }

  function formatExpiry(value, now) {
    const parsed = parseTime(value);
    if (!parsed) return { text: value.length >= 10 ? value.slice(0, 10) : value, urgent: false };
    const days = Math.floor((parsed.getTime() - now.getTime()) / 86400000);
    const when = parsed.toISOString().slice(0, 10);
    if (days < 0) {
      const gone = Math.abs(days);
      return { text: `${when} (expired ${gone} ${gone === 1 ? "day" : "days"} ago)`, urgent: true };
    }
    if (days === 0) return { text: `${when} (today)`, urgent: true };
    return { text: `${when} (in ${days} ${days === 1 ? "day" : "days"})`, urgent: days < 30 };
  }

  function statusKey(status) {
    return String(status || "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
  }

  function statusLine(status, reasons) {
    const key = statusKey(status);
    const note = STATUS_NOTES[key];
    let text = note ? `${status} — ${note}` : status;
    const extra = (reasons || []).filter((reason) => !note || !note.toLowerCase().includes(reason.toLowerCase()));
    if (extra.length) text = `${text} (${extra.join("; ")})`;
    return { text, bad: BAD_STATUSES.has(key) };
  }

  function isRedacted(value) {
    if (typeof value !== "string") return false;
    const text = value.trim();
    if (!text) return true;
    const upper = text.toUpperCase();
    return upper.includes("REDACTED") || upper === "DATA REDACTED" || upper === "NONE" || upper === "N/A";
  }

  function vcardFields(entity) {
    const card = entity && entity.vcardArray;
    if (!Array.isArray(card) || card.length < 2 || !Array.isArray(card[1])) return {};
    const fields = {};
    for (const item of card[1]) {
      if (Array.isArray(item) && item.length) {
        const key = String(item[0]);
        if (!(key in fields)) fields[key] = item[item.length - 1];
      }
    }
    return fields;
  }

  function* walkEntities(document) {
    function* walk(entity) {
      yield entity;
      for (const child of entity.entities || []) {
        if (child && typeof child === "object") yield* walk(child);
      }
    }
    for (const entity of (document && document.entities) || []) {
      if (entity && typeof entity === "object") yield* walk(entity);
    }
  }

  function locationParts(adr) {
    if (!Array.isArray(adr) || adr.length < 7) return [];
    const parts = [];
    for (const part of [adr[3], adr[4], adr[6]]) {
      if (typeof part === "string" && !isRedacted(part)) parts.push(part);
    }
    return parts;
  }

  function redactedLabels(documents) {
    const labels = new Set();
    for (const document of documents) {
      for (const item of document.redacted || []) {
        if (!item || typeof item !== "object") continue;
        const name = item.name;
        if (name && typeof name === "object") {
          labels.add(String(name.type || name.description || "").toLowerCase());
        } else if (typeof name === "string") {
          labels.add(name.toLowerCase());
        }
      }
    }
    return labels;
  }

  function eligibilityLines(documents) {
    const lines = [];
    for (const document of documents) {
      for (const item of document.auData_eligibility || []) {
        if (!item || typeof item !== "object") continue;
        const value = String(item.value || "").trim();
        if (!value || isRedacted(value) || lines.includes(value)) continue;
        lines.push(value);
      }
    }
    return lines;
  }

  function registrantLines(documents, hidden) {
    const lines = [];
    for (const document of documents) {
      for (const entity of walkEntities(document)) {
        const roles = new Set((entity.roles || []).map((role) => String(role).toLowerCase()));
        if (!roles.has("registrant")) continue;
        const fields = vcardFields(entity);
        const fn = typeof fields.fn === "string" ? fields.fn : "";
        const org = typeof fields.org === "string" ? fields.org : "";
        const email = typeof fields.email === "string" ? fields.email : "";
        const place = locationParts(fields.adr);
        const visible = [fn, org].map((part) => part.trim()).filter((part) => part && !isRedacted(part));
        if (visible.length === 2 && visible[0].toLowerCase() !== visible[1].toLowerCase()) {
          lines.push(`${visible[0]}, ${visible[1]}`);
        } else if (visible.length) {
          lines.push(visible[0]);
        } else if (place.length) {
          lines.push(`redacted (${place.join(", ")})`);
        } else {
          lines.push("redacted");
        }
        if (email && !isRedacted(email) && !lines.includes(email.trim())) lines.push(email.trim());
        if (visible.length && place.length) {
          const located = place.join(", ");
          if (!lines[lines.length - 1].includes(located)) lines.push(located);
        }
        break;
      }
      if (lines.length) break;
    }
    if (!lines.length && [...hidden].some((label) => label.includes("registrant"))) lines.push("redacted");
    return uniqueText(lines);
  }

  function registrationFromRdap(name, documents, sources) {
    let shown = name;
    for (const document of documents) {
      if (typeof document.ldhName === "string" && document.ldhName.includes(".")) {
        shown = document.ldhName.replace(/\.+$/, "").toLowerCase();
        break;
      }
    }
    const registration = {
      name: shown,
      sources: [...sources],
      registrar: null,
      ianaId: null,
      abuseEmail: null,
      abusePhone: null,
      created: null,
      updated: null,
      expires: null,
      registrarExpires: null,
      createdPrivate: false,
      expiresPrivate: false,
      statuses: [],
      registrant: [],
      handle: null,
      dnssecSigned: null,
      nameservers: [],
      error: null,
    };
    const events = {};
    for (const document of documents) {
      if (!registration.handle && document.handle) registration.handle = String(document.handle);
      const secure = document.secureDNS || {};
      if (secure && typeof secure === "object" && "delegationSigned" in secure) {
        const signed = Boolean(secure.delegationSigned);
        registration.dnssecSigned = registration.dnssecSigned == null ? signed : registration.dnssecSigned || signed;
      }
      for (const event of document.events || []) {
        if (!event || typeof event !== "object") continue;
        const action = String(event.eventAction || "").toLowerCase();
        if (action && typeof event.eventDate === "string" && !(action in events)) events[action] = event.eventDate;
      }
      for (const nameserver of document.nameservers || []) {
        if (nameserver && typeof nameserver === "object" && nameserver.ldhName) {
          const host = String(nameserver.ldhName).replace(/\.+$/, "").toLowerCase();
          if (!registration.nameservers.includes(host)) registration.nameservers.push(host);
        }
      }
      for (const entity of walkEntities(document)) {
        const roles = new Set((entity.roles || []).map((role) => String(role).toLowerCase()));
        const fields = vcardFields(entity);
        if (roles.has("registrar") && registration.registrar == null) {
          const nameValue = fields.fn || fields.org;
          if (typeof nameValue === "string" && !isRedacted(nameValue)) registration.registrar = nameValue.trim();
          for (const publicId of entity.publicIds || []) {
            if (!publicId || typeof publicId !== "object") continue;
            const kind = String(publicId.type || "").toLowerCase();
            if (kind.includes("registrar") && publicId.identifier) registration.ianaId = String(publicId.identifier);
          }
        }
        if (roles.has("abuse")) {
          if (typeof fields.email === "string" && !isRedacted(fields.email) && registration.abuseEmail == null) {
            registration.abuseEmail = fields.email.trim();
          }
          if (typeof fields.phone === "string" && !isRedacted(fields.phone) && registration.abusePhone == null) {
            registration.abusePhone = fields.phone.replace(/^tel:/, "").trim();
          }
          if (typeof fields.tel === "string" && !isRedacted(fields.tel) && registration.abusePhone == null) {
            registration.abusePhone = fields.tel.replace(/^tel:/, "").trim();
          }
        }
      }
    }
    const reasons = {};
    for (const document of documents) {
      for (const item of document.auData_statusReasons || []) {
        if (!item || typeof item !== "object") continue;
        const key = statusKey(item.auData_status || "");
        const extra = (item.auData_statusReason || []).map(String).filter(Boolean);
        if (!key || !extra.length) continue;
        if (!reasons[key]) reasons[key] = [];
        for (const reason of extra) {
          if (!reasons[key].includes(reason)) reasons[key].push(reason);
        }
      }
    }
    const seen = new Set();
    for (const document of documents) {
      for (const status of document.status || []) {
        const text = String(status).trim();
        const key = statusKey(text);
        if (!text || seen.has(key)) continue;
        seen.add(key);
        registration.statuses.push([text, reasons[key] || []]);
      }
    }
    const hidden = redactedLabels(documents);
    registration.created = events.registration || null;
    registration.updated = events["last changed"] || null;
    registration.expires = events["registrar expiration"] || events.expiration || null;
    if (events["registrar expiration"] && events.expiration) {
      registration.registrarExpires = events["registrar expiration"];
      const now = new Date();
      const registryDay = formatExpiry(events.expiration, now).text.slice(0, 10);
      const registrarDay = formatExpiry(events["registrar expiration"], now).text.slice(0, 10);
      if (registryDay !== registrarDay) registration.expires = events.expiration;
      else registration.registrarExpires = null;
    }
    registration.createdPrivate =
      registration.created == null && [...hidden].some((label) => label.includes("registration date"));
    registration.expiresPrivate =
      registration.expires == null && [...hidden].some((label) => label.includes("expiration date"));
    const registrant = registrantLines(documents, hidden);
    for (const line of eligibilityLines(documents)) {
      if (!registrant.includes(line)) registrant.push(line);
    }
    if (registrant.length > 1 && registrant[0] === "redacted") registrant.shift();
    registration.registrant = registrant;
    return registration;
  }

  async function httpJson(url, timeoutMs) {
    try {
      const response = await fetchJson(
        url,
        {
          headers: { Accept: "application/rdap+json, application/json" },
          redirect: "follow",
        },
        timeoutMs
      );
      if (response.status === 404) return { document: null, final: null, error: "not found" };
      if (!response.ok) return { document: null, final: null, error: `HTTP ${response.status}` };
      const payload = await response.text();
      let document;
      try {
        document = JSON.parse(payload);
      } catch (err) {
        return { document: null, final: null, error: `response was not JSON (${shortError(err)})` };
      }
      if (!document || typeof document !== "object" || Array.isArray(document)) {
        return { document: null, final: null, error: "response was not a JSON object" };
      }
      if (document.errorCode) {
        return {
          document: null,
          final: null,
          error: String(document.title || document.description || "not found"),
        };
      }
      return { document, final: response.url, error: null };
    } catch (err) {
      if (err && err.name === "AbortError") return { document: null, final: null, error: "timed out" };
      return { document: null, final: null, error: shortError(err) };
    }
  }

  function hostOf(url) {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  async function fetchRdap(name, timeoutMs) {
    const first = await httpJson(`${RDAP_BOOTSTRAP}${name}`, timeoutMs);
    if (!first.document || !first.final) return { documents: [], sources: [], error: first.error };
    const className = String(first.document.objectClassName || "").toLowerCase();
    if (className && className !== "domain") return { documents: [], sources: [], error: "not a domain" };
    const documents = [first.document];
    const sources = [hostOf(first.final)];
    const seen = new Set([first.final.replace(/\/+$/, "").toLowerCase()]);
    const related = [];
    for (const link of first.document.links || []) {
      if (!link || typeof link !== "object" || link.rel !== "related") continue;
      if (typeof link.href === "string" && link.href.toLowerCase().startsWith("https://")) related.push(link.href);
    }
    for (const href of related.slice(0, 2)) {
      const key = href.replace(/\/+$/, "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const extra = await httpJson(href, timeoutMs);
      if (!extra.document) continue;
      const extraClass = String(extra.document.objectClassName || "domain").toLowerCase();
      if (extraClass !== "domain") continue;
      documents.push(extra.document);
      if (extra.final) {
        const host = hostOf(extra.final);
        if (host && !sources.includes(host)) sources.push(host);
      }
    }
    return { documents, sources, error: null };
  }

  async function lookupRdap(apex, timeoutMs) {
    let current = apex;
    let lastError = null;
    while (current.includes(".")) {
      const found = await fetchRdap(current, timeoutMs);
      if (found.documents.length) return registrationFromRdap(current, found.documents, found.sources);
      lastError = found.error;
      if (lastError && lastError !== "not found" && !String(lastError).toLowerCase().startsWith("http 404")) break;
      const parent = current.split(".").slice(1).join(".");
      if (parent === current) break;
      current = parent;
    }
    if (lastError && lastError !== "not found") return { error: lastError };
    return null;
  }

  async function lookupRegistration(apex, timeoutMs) {
    let found = null;
    try {
      found = await lookupRdap(apex, timeoutMs);
    } catch (err) {
      found = { error: shortError(err) };
    }
    if (found && !found.error) return found;
    if (found && found.error) return found;
    return { error: "not found" };
  }

  function sameNames(left, right) {
    const normalize = (names) => new Set(names.map((name) => name.replace(/\.+$/, "").toLowerCase()));
    const a = normalize(left);
    const b = normalize(right);
    if (a.size !== b.size) return false;
    for (const name of a) if (!b.has(name)) return false;
    return true;
  }

  function renderRegistration(registration, zone, liveNameservers, liveSigned) {
    const rows = [];
    const empty =
      registration.error &&
      !registration.registrar &&
      !(registration.statuses || []).length &&
      !(registration.registrant || []).length;
    if (empty) {
      rows.push(row("Registrar", registration.error, { error: true }));
      return rows;
    }
    if (registration.name && registration.name !== zone) rows.push(row("Registered", registration.name));
    let registrar = registration.registrar || "(none)";
    if (registration.ianaId) registrar = `${registrar} (IANA ${registration.ianaId})`;
    rows.push(row("Registrar", registrar, { error: registration.registrar == null }));
    const abuse = [registration.abuseEmail, registration.abusePhone].filter(Boolean).join(", ");
    rows.push(row("Abuse", abuse || "(none)"));
    const now = new Date();
    if (registration.created) rows.push(row("Created", formatPast(registration.created, now)));
    else if (registration.createdPrivate) rows.push(row("Created", "not published"));
    if (registration.updated && (!registration.created || registration.updated !== registration.created)) {
      if (!String(registration.updated).toLowerCase().includes("rdap database")) {
        rows.push(row("Updated", formatPast(registration.updated, now)));
      }
    }
    if (registration.expires) {
      const expiry = formatExpiry(registration.expires, now);
      rows.push(row("Expires", expiry.text, { error: expiry.urgent }));
    } else if (registration.expiresPrivate) {
      rows.push(row("Expires", "not published"));
    }
    if (registration.registrarExpires && registration.expires && registration.registrarExpires !== registration.expires) {
      const expiry = formatExpiry(registration.registrarExpires, now);
      rows.push(row("Reg expiry", expiry.text, { error: expiry.urgent }));
    }
    if ((registration.statuses || []).length) {
      registration.statuses.forEach(([status, reasons], index) => {
        const shown = statusLine(status, reasons);
        rows.push(row(index === 0 ? "Status" : "", shown.text, { error: shown.bad }));
      });
    } else {
      rows.push(row("Status", "(none)"));
    }
    if ((registration.registrant || []).length) {
      registration.registrant.forEach((line, index) => rows.push(row(index === 0 ? "Registrant" : "", line)));
    } else {
      rows.push(row("Registrant", "(none)"));
    }
    if (registration.handle) rows.push(row("Handle", registration.handle));
    if (registration.dnssecSigned != null && liveSigned != null && registration.dnssecSigned !== liveSigned) {
      rows.push(row("Registry", `DNSSEC delegation ${registration.dnssecSigned ? "signed" : "unsigned"}`));
    }
    if ((registration.nameservers || []).length && liveNameservers.length && !sameNames(registration.nameservers, liveNameservers)) {
      [...registration.nameservers].sort().forEach((host, index) => {
        rows.push(row(index === 0 ? "Reg NS" : "", host));
      });
    }
    if ((registration.sources || []).length) rows.push(row("Source", registration.sources.join(", ")));
    return rows;
  }

  function liveNames(records) {
    return recordsOf(records, "NS").map((record) => record.rdata.replace(/\.+$/, "").toLowerCase());
  }

  async function lookupDomain(input, options = {}) {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 10000;
    const host = normalizeHost(input);
    const discovered = await discoverApex(host, timeoutMs);
    const apex = discovered.apex;
    const jobs = {
      NS: [apex, "NS"],
      MX: [apex, "MX"],
      TXT: [apex, "TXT"],
      A: [apex, "A"],
      AAAA: [apex, "AAAA"],
      CAA: [apex, "CAA"],
      DS: [apex, "DS"],
      DNSKEY: [apex, "DNSKEY"],
      CNAME: [apex, "CNAME"],
      HTTPS: [apex, "HTTPS"],
      SVCB: [apex, "SVCB"],
      DMARC: [`_dmarc.${apex}`, "TXT"],
      "MTA-STS": [`_mta-sts.${apex}`, "TXT"],
      "TLS-RPT": [`_smtp._tls.${apex}`, "TXT"],
    };
    const data = {};
    const errors = [];
    const [registration, ...results] = await Promise.all([
      lookupRegistration(apex, timeoutMs),
      ...Object.entries(jobs).map(async ([key, [name, qtype]]) => {
        const result = await dnsQuery(name, qtype, timeoutMs);
        return { key, ...result };
      }),
    ]);
    for (const result of results) {
      data[result.key] = result.records.filter((record) => record.rtype !== "SOA" || result.key === "SOA");
      if (result.error) errors.push(result.error);
    }
    data.SOA = discovered.records;
    if (discovered.error) errors.push(discovered.error);
    const dns = await renderDns(apex, data, errors[0] || null, timeoutMs);
    let signed = null;
    if (recordsOf(data.DS, "DS").length) signed = true;
    else if (dns.found) signed = false;
    const identity = [row("Domain", apex, { domain: true })];
    if (apex !== host) identity.push(row("Queried", host));
    return {
      domain: apex,
      queried: apex === host ? null : host,
      identity,
      sections: [
        { title: "DNS", rows: dns.rows },
        {
          title: "Registration",
          rows: renderRegistration(registration, apex, liveNames(data.NS), signed),
        },
      ],
    };
  }

  const form = document.getElementById("nr-form");
  const input = document.getElementById("nr-domain");
  const button = document.getElementById("nr-submit");
  const status = document.getElementById("nr-status");
  const results = document.getElementById("nr-results");
  if (!form || !input || !button || !status || !results) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    lookup();
  });

  async function lookup() {
    const domain = input.value.trim();
    if (!domain) return;
    button.disabled = true;
    status.hidden = false;
    status.classList.remove("nr-status--error");
    status.textContent = "Looking up…";
    results.hidden = true;
    results.replaceChildren();

    try {
      const data = await lookupDomain(domain);
      renderReport(data);
      status.hidden = true;
      status.textContent = "";
      results.hidden = false;
    } catch (err) {
      status.hidden = false;
      status.classList.add("nr-status--error");
      status.textContent = err.message || "Lookup failed";
      results.hidden = true;
    } finally {
      button.disabled = false;
    }
  }

  function renderReport(data) {
    results.replaceChildren();
    if (Array.isArray(data.identity) && data.identity.length) {
      results.append(renderTable(data.identity, null));
    }
    for (const section of data.sections || []) {
      const block = document.createElement("section");
      block.className = "nr-section";
      const title = document.createElement("h2");
      title.textContent = section.title || "";
      block.append(title, renderTable(section.rows || [], section.title));
      results.append(block);
    }
  }

  function renderTable(rows, title) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const table = document.createElement("table");
    table.className = "nr-table data-table";
    const body = document.createElement("tbody");
    for (const item of rows) {
      const tr = document.createElement("tr");
      if (item.domain) tr.className = "nr-domain";
      if (item.error) tr.classList.add("nr-error");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = item.label || "";
      const td = document.createElement("td");
      td.textContent = item.value || "";
      tr.append(th, td);
      body.append(tr);
    }
    table.append(body);
    if (title) table.setAttribute("aria-label", title);
    wrap.append(table);
    return wrap;
  }

  window.NetRegistryDebug = { lookupDomain, normalizeHost };
})();
