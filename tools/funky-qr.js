(() => {
  const loading = document.getElementById("loading");
  const empty = document.getElementById("funky-empty");
  const errorBox = document.getElementById("err-output");
  const urlInput = document.getElementById("url");
  const download = document.getElementById("img-download");
  const output = document.getElementById("img-output");

  function showError(message) {
    errorBox.textContent = message;
  }

  function normalizeUrl() {
    const value = urlInput.value.trim();
    if (!value) return;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
      urlInput.value = `https://${value}`;
    }
  }

  function syncPreview() {
    const ready = Boolean(output.getAttribute("src"));
    empty.hidden = ready;
    download.classList.toggle("is-disabled", !download.getAttribute("href"));
    const form = document.getElementById("wasm2");
    if (loading && form && form.style.display === "block") {
      loading.hidden = true;
    }
  }

  download.classList.add("is-disabled");

  let urlTimer = 0;
  urlInput.addEventListener("change", normalizeUrl);
  urlInput.addEventListener("input", () => {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      normalizeUrl();
      urlInput.dispatchEvent(new Event("change"));
    }, 250);
  });
  urlInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      window.clearTimeout(urlTimer);
      normalizeUrl();
      urlInput.dispatchEvent(new Event("change"));
    }
  });

  const previewObserver = new MutationObserver(syncPreview);
  previewObserver.observe(output, { attributes: true, attributeFilter: ["src"] });
  previewObserver.observe(download, { attributes: true, attributeFilter: ["href"] });
  previewObserver.observe(document.getElementById("wasm2"), { attributes: true, attributeFilter: ["style"] });

  if (typeof Go !== "function") {
    loading.hidden = true;
    showError("The QR engine failed to load.");
    return;
  }

  const go = new Go();
  fetch("main.wasm")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the QR engine.");
      return response.arrayBuffer();
    })
    .then((bytes) => WebAssembly.instantiate(bytes, go.importObject))
    .then((result) => go.run(result.instance))
    .then(() => {
      syncPreview();
    })
    .catch((error) => {
      loading.hidden = true;
      showError(error && error.message ? error.message : "Could not start Funky QR.");
    });
})();
