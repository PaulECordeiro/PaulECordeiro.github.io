(() => {
  const script = document.currentScript;
  const root = new URL(".", script.src);

  const catalog = {
    tools: [
      {
        href: "tools/scan-qr.html",
        label: "ScanQR",
        blurb: "Scan a QR code or decode an image, then inspect every field.",
      },
      {
        href: "tools/gen-qr.html",
        label: "Gen QR",
        blurb: "Generate text, URL, Wi-Fi, contact, and other QR codes.",
      },
      {
        href: "tools/funky-qr.html",
        label: "Funky QR",
        blurb: "Turn a URL and a picture into a scannable artistic QR code.",
      },
      {
        href: "tools/network-calc.html",
        label: "NetCalc",
        blurb: "Work out IPv4 subnet details from an address and prefix.",
      },
      {
        href: "tools/saml-decode.html",
        label: "SAML",
        blurb: "Decode a SAML request or response and inspect its fields.",
      },
      {
        href: "tools/dig-interface.html",
        label: "DIG",
        blurb: "Look up DNS records over HTTPS from the browser.",
      },
      {
        href: "tools/netregistry.html",
        label: "NetRegistry",
        blurb: "Look up DNS records and registration details for a domain.",
      },
    ],
    games: [
      {
        href: "apps/make24/",
        label: "Make 24",
        blurb: "Four cards, one target. Combine them to make 24.",
      },
      {
        href: "apps/countdown/",
        label: "Countdown",
        blurb: "Letters, numbers, and a clock. Play the studio rounds.",
      },
      {
        href: "apps/plumber/",
        label: "Plumber",
        blurb: "Rotate the pipes so water from the source reaches every tile.",
      },
    ],
  };

  const sections = [
    { id: "tools", label: "Tools", href: "tools/", items: catalog.tools },
    { id: "games", label: "Games", href: "apps/", items: catalog.games },
  ];

  function normalizePath(pathname) {
    return pathname.replace(/\/index\.html$/i, "/");
  }

  function relativeHref(path) {
    const target = new URL(path, root);
    const from = new URL(location.href);
    const fromDir = from.pathname.endsWith("/")
      ? from.pathname
      : from.pathname.replace(/\/[^/]*$/, "/");
    const fromSegs = fromDir.split("/").filter(Boolean);
    const toSegs = target.pathname.split("/").filter(Boolean);
    let i = 0;
    while (i < fromSegs.length && i < toSegs.length && fromSegs[i] === toSegs[i]) {
      i += 1;
    }
    const up = fromSegs.length - i;
    const down = toSegs.slice(i).join("/");
    const prefix = up ? "../".repeat(up) : "./";
    const href = `${prefix}${down}` || "./";
    return target.pathname.endsWith("/") && !href.endsWith("/") ? `${href}/` : href;
  }

  function isHome() {
    const here = normalizePath(location.pathname);
    const home = normalizePath(new URL("index.html", root).pathname);
    const rootPath = normalizePath(root.pathname);
    return here === home || here === rootPath;
  }

  function isCurrent(path) {
    const here = normalizePath(location.pathname);
    const there = normalizePath(new URL(path, root).pathname);
    return here === there;
  }

  function sectionIsCurrent(section) {
    return isCurrent(section.href) || section.items.some((item) => isCurrent(item.href));
  }

  function link(path, label, current) {
    const a = document.createElement("a");
    a.href = relativeHref(path);
    a.textContent = label;
    if (current) a.setAttribute("aria-current", "page");
    return a;
  }

  function closeMenus(except) {
    document.querySelectorAll(".nav-group.is-open").forEach((group) => {
      if (group === except) return;
      group.classList.remove("is-open");
      const trigger = group.querySelector(".nav-trigger");
      if (trigger) trigger.setAttribute("aria-expanded", "false");
    });
  }

  function bindMenus(nav) {
    nav.querySelectorAll(".nav-group").forEach((group) => {
      const trigger = group.querySelector(".nav-trigger");
      if (!trigger) return;
      trigger.addEventListener("click", (event) => {
        event.preventDefault();
        const open = !group.classList.contains("is-open");
        closeMenus(group);
        group.classList.toggle("is-open", open);
        trigger.setAttribute("aria-expanded", String(open));
      });
    });

    document.addEventListener("click", (event) => {
      if (!nav.contains(event.target)) closeMenus();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMenus();
    });
  }

  function renderNav(nav) {
    const homeSections = nav.hasAttribute("data-home-sections");
    nav.replaceChildren();

    if (homeSections && isHome()) {
      [
        ["#signal", "Signal"],
        ["#lab", "Lab"],
        ["#transmit", "Transmit"],
      ].forEach(([href, label]) => {
        const a = document.createElement("a");
        a.href = href;
        a.textContent = label;
        nav.append(a);
      });
    } else {
      nav.append(link("index.html", "Home", isHome()));
    }

    sections.forEach((section) => {
      const group = document.createElement("div");
      group.className = "nav-group";
      if (sectionIsCurrent(section)) group.classList.add("is-current");

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "nav-trigger";
      trigger.textContent = section.label;
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-haspopup", "true");

      const menu = document.createElement("div");
      menu.className = "nav-menu";
      menu.append(link(section.href, `All ${section.label.toLowerCase()}`, isCurrent(section.href)));
      section.items.forEach((item) => {
        menu.append(link(item.href, item.label, isCurrent(item.href)));
      });

      group.append(trigger, menu);
      nav.append(group);
    });

    nav.append(link("rk/", "RK", isCurrent("rk/") || isCurrent("rk/index.html")));

    bindMenus(nav);
  }

  function renderCatalog(host) {
    const key = host.getAttribute("data-catalog");
    const items = catalog[key];
    if (!items) return;
    host.replaceChildren();
    items.forEach((item) => {
      const card = document.createElement("a");
      card.className = "card";
      card.href = relativeHref(item.href);
      const label = document.createElement("p");
      label.className = "card-label";
      label.textContent = key === "games" ? "game" : "tool";
      const title = document.createElement("h3");
      title.textContent = item.label;
      const blurb = document.createElement("p");
      blurb.textContent = item.blurb;
      card.append(label, title, blurb);
      host.append(card);
    });
  }

  document.querySelectorAll("[data-site-nav]").forEach(renderNav);
  document.querySelectorAll("[data-catalog]").forEach(renderCatalog);
})();
