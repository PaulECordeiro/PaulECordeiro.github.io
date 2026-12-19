(() => {
  const SUITS = [
    { symbol: "♠", name: "spades", color: "black" },
    { symbol: "♥", name: "hearts", color: "red" },
    { symbol: "♦", name: "diamonds", color: "red" },
    { symbol: "♣", name: "clubs", color: "black" },
  ];

  const RANKS = [
    { label: "A", value: 1, file: "ace" },
    { label: "2", value: 2, file: "2" },
    { label: "3", value: 3, file: "3" },
    { label: "4", value: 4, file: "4" },
    { label: "5", value: 5, file: "5" },
    { label: "6", value: 6, file: "6" },
    { label: "7", value: 7, file: "7" },
    { label: "8", value: 8, file: "8" },
    { label: "9", value: 9, file: "9" },
    { label: "10", value: 10, file: "10" },
    { label: "J", value: 11, file: "jack" },
    { label: "Q", value: 12, file: "queen" },
    { label: "K", value: 13, file: "king" },
  ];

  const RANK_BY_TOKEN = Object.fromEntries(
    RANKS.map((rank) => [rank.label, rank])
  );

  function cardImagePath(rankFile, suitName) {
    return `cards/${rankFile}_of_${suitName}.png`;
  }

  const el = {
    cards: document.getElementById("cards"),
    status: document.getElementById("status"),
    deckMeta: document.getElementById("deck-meta"),
    result: document.getElementById("result"),
    start: document.getElementById("btn-start"),
    deal: document.getElementById("btn-deal"),
    possible: document.getElementById("btn-possible"),
    solve: document.getElementById("btn-solve"),
    puzzlePanel: document.getElementById("puzzle-panel"),
    puzzleForm: document.getElementById("puzzle-form"),
    puzzleInput: document.getElementById("puzzle-input"),
    setPuzzle: document.getElementById("btn-set-puzzle"),
    puzzleError: document.getElementById("puzzle-error"),
  };

  if (!el.puzzleForm || !el.puzzleInput || !el.setPuzzle) {
    console.error("Make24: custom puzzle controls are missing from the page.");
  }

  let deck = [];
  let hand = [];
  let running = false;
  let dealIndex = 0;

  function buildDeck() {
    const cards = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          label: rank.label,
          value: rank.value,
          suit: suit.symbol,
          suitName: suit.name,
          color: suit.color,
          image: cardImagePath(rank.file, suit.name),
          id: `${rank.label}${suit.symbol}`,
        });
      }
    }
    return cards;
  }

  function shuffle(array) {
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function clearResult() {
    el.result.hidden = true;
    el.result.className = "result";
    el.result.innerHTML = "";
  }

  function setStatus(text) {
    el.status.textContent = text;
  }

  function clearPuzzleError() {
    el.puzzleError.hidden = true;
    el.puzzleError.textContent = "";
  }

  function showPuzzleError(message) {
    el.puzzleError.hidden = false;
    el.puzzleError.textContent = message;
  }

  function updateDeckMeta() {
    if (!running) {
      el.deckMeta.hidden = true;
      return;
    }
    const remaining = deck.length - dealIndex;
    const dealt = Math.floor(dealIndex / 4);
    const totalHands = Math.floor(deck.length / 4);
    el.deckMeta.hidden = false;
    el.deckMeta.textContent = `${remaining} cards left · hand ${dealt} of ${totalHands}`;
  }

  function setPuzzlePanelVisible(visible) {
    el.puzzlePanel.hidden = !visible;
    el.puzzleInput.disabled = !visible;
    el.setPuzzle.disabled = !visible;
  }

  function renderEmptyCards() {
    el.cards.innerHTML = "";
    for (let i = 0; i < 4; i++) {
      const placeholder = document.createElement("div");
      placeholder.className = "card card--empty";
      placeholder.setAttribute("role", "listitem");
      placeholder.setAttribute("aria-hidden", "true");
      el.cards.appendChild(placeholder);
    }
  }

  function renderHand(cards) {
    el.cards.innerHTML = "";
    cards.forEach((card, index) => {
      const node = document.createElement("article");
      node.className = "card card--image";
      node.setAttribute("role", "listitem");
      node.setAttribute(
        "aria-label",
        `${card.label} of ${card.suitName}, value ${card.value}`
      );
      node.style.animationDelay = `${0.02 + index * 0.06}s`;

      const img = document.createElement("img");
      img.className = "card-image";
      img.src = card.image;
      img.alt = `${card.label} of ${card.suitName}`;
      img.draggable = false;
      node.appendChild(img);

      el.cards.appendChild(node);
    });
  }

  function setHandActions(enabled) {
    el.possible.disabled = !enabled;
    el.solve.disabled = !enabled;
  }

  function setDealEnabled(enabled) {
    el.deal.disabled = !enabled;
  }

  function setStartButton() {
    if (running) {
      el.start.textContent = "Stop";
      el.start.classList.add("btn--danger");
      el.start.classList.remove("btn--primary");
    } else {
      el.start.textContent = "Start";
      el.start.classList.remove("btn--danger");
      el.start.classList.add("btn--primary");
    }
  }

  function parsePuzzleToken(raw) {
    const token = String(raw).trim().toUpperCase();
    if (!token) return { error: "empty value" };
    if (!(token in RANK_BY_TOKEN)) {
      return {
        error: `"${raw.trim()}" is not valid (use 2–10, A, J, Q, K)`,
      };
    }
    return { rank: RANK_BY_TOKEN[token] };
  }

  function parsePuzzleInput(text) {
    const parts = String(text)
      .split(/[,，;\s]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (parts.length === 0) {
      return { error: "Enter four values, e.g. 8, 8, 3, 3" };
    }
    if (parts.length !== 4) {
      return {
        error: `Need exactly four values (got ${parts.length})`,
      };
    }

    const ranks = [];
    for (const part of parts) {
      const parsed = parsePuzzleToken(part);
      if (parsed.error) return { error: parsed.error };
      ranks.push(parsed.rank);
    }
    return { ranks };
  }

  function ranksToHand(ranks) {
    return ranks.map((rank, index) => {
      const suit = SUITS[index % SUITS.length];
      return {
        label: rank.label,
        value: rank.value,
        suit: suit.symbol,
        suitName: suit.name,
        color: suit.color,
        image: cardImagePath(rank.file, suit.name),
        id: `custom-${rank.label}-${index}`,
      };
    });
  }

  function applyCustomPuzzle(event) {
    if (event) event.preventDefault();
    if (running) return false;

    clearPuzzleError();
    const parsed = parsePuzzleInput(el.puzzleInput.value);
    if (parsed.error) {
      hand = [];
      renderEmptyCards();
      setHandActions(false);
      setDealEnabled(false);
      clearResult();
      showPuzzleError(parsed.error);
      setStatus(parsed.error);
      return false;
    }

    hand = ranksToHand(parsed.ranks);
    renderHand(hand);
    clearResult();
    setHandActions(true);
    setDealEnabled(false);

    const labels = hand.map((c) => c.label).join(", ");
    const values = hand.map((c) => c.value).join(", ");
    setStatus(`Custom puzzle ${labels} → numbers ${values}. Can you make 24?`);
    return true;
  }

  // Expose for form submit / hard-refresh safety
  window.applyCustomPuzzle = applyCustomPuzzle;

  function dealNextHand() {
    if (dealIndex + 4 > deck.length) {
      setStatus("Deck exhausted. Press Start to shuffle a new deck.");
      setHandActions(false);
      setDealEnabled(false);
      updateDeckMeta();
      return false;
    }

    hand = deck.slice(dealIndex, dealIndex + 4);
    dealIndex += 4;
    renderHand(hand);
    clearResult();
    updateDeckMeta();

    const values = hand.map((c) => c.value).join(", ");
    setStatus(`Your numbers: ${values}`);
    setHandActions(true);
    setDealEnabled(dealIndex < deck.length);
    return true;
  }

  function startGame() {
    deck = shuffle(buildDeck());
    dealIndex = 0;
    running = true;
    clearPuzzleError();
    setPuzzlePanelVisible(false);
    setStartButton();
    dealNextHand();
  }

  function stopGame() {
    running = false;
    deck = [];
    hand = [];
    dealIndex = 0;
    setStartButton();
    setHandActions(false);
    setDealEnabled(false);
    renderEmptyCards();
    clearResult();
    updateDeckMeta();
    setPuzzlePanelVisible(true);
    setStatus("Press Start to shuffle a deck, or enter a custom puzzle below.");

    if (el.puzzleInput.value.trim()) {
      applyCustomPuzzle();
    }
  }

  function onStartStop() {
    if (running) {
      stopGame();
    } else {
      startGame();
    }
  }

  function onDeal() {
    if (!running) return;
    dealNextHand();
  }

  function onPossible() {
    if (hand.length !== 4) return;
    const nums = hand.map((c) => c.value);
    const possible = Make24Solver.isPossible(nums);

    el.result.hidden = false;
    el.result.className = `result ${possible ? "yes" : "no"}`;
    el.result.innerHTML = possible
      ? `<h2>Yes — possible</h2>
         <p>These four numbers can be combined with +, −, ×, / and parentheses to make 24.</p>`
      : `<h2>No — not possible</h2>
         <p>No combination of +, −, ×, / and parentheses yields exactly 24 with these numbers.</p>`;
  }

  function onSolve() {
    if (hand.length !== 4) return;
    const nums = hand.map((c) => c.value);
    const solutions = Make24Solver.solve(nums);

    el.result.hidden = false;

    if (solutions.length === 0) {
      el.result.className = "result no";
      el.result.innerHTML = `
        <h2>No solutions</h2>
        <p>There is no way to make 24 from ${nums.join(", ")}.</p>
      `;
      return;
    }

    el.result.className = "result yes";
    const items = solutions
      .map((s) => `<li>${escapeHtml(s)}</li>`)
      .join("");
    el.result.innerHTML = `
      <h2>Solutions</h2>
      <p class="solutions-count">${solutions.length} distinct way${
        solutions.length === 1 ? "" : "s"
      } to make 24:</p>
      <ul class="solutions">${items}</ul>
    `;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  el.start.addEventListener("click", onStartStop);
  el.deal.addEventListener("click", onDeal);
  el.possible.addEventListener("click", onPossible);
  el.solve.addEventListener("click", onSolve);
  el.puzzleForm.addEventListener("submit", applyCustomPuzzle);

  renderEmptyCards();
  setPuzzlePanelVisible(true);
})();
