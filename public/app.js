/* Voting Bloc front-end: render tiles from ballot.json, shuffle per visitor,
   flip on click/Enter/Space, POST votes, show current vote.
   When the ballot is closed, render the results above the grid and lock voting. */
(() => {
  const grid = document.getElementById("grid");
  const status = document.getElementById("status");
  const results = document.getElementById("results");
  const pageTitle = document.getElementById("page-title");
  const intro = document.getElementById("intro");

  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  let currentVote = null;
  let ballotClosed = false;
  let projects = [];

  const markVote = (slug) => {
    currentVote = slug;
    for (const tile of grid.querySelectorAll(".tile")) {
      const btn = tile.querySelector(".vote-btn");
      const mine = tile.dataset.slug === slug;
      const wasVoted = btn.classList.contains("voted");
      if (mine && !wasVoted) {
        btn.classList.add("voted");
        btn.disabled = true;
        btn.textContent = "Voted ✓";
      } else if (!mine && wasVoted) {
        btn.classList.remove("voted");
        btn.disabled = ballotClosed;
        btn.textContent = ballotClosed ? "Voting closed" : "Vote for this project";
      }
    }
  };

  const lockTiles = () => {
    for (const tile of grid.querySelectorAll(".tile")) {
      const btn = tile.querySelector(".vote-btn");
      if (btn.classList.contains("voted")) {
        btn.disabled = true;
        btn.textContent = "Voted ✓";
      } else {
        btn.disabled = true;
        btn.textContent = "Voting closed";
      }
    }
  };

  const flip = (tile) => tile.classList.toggle("flipped");

  const vote = async (tile) => {
    if (ballotClosed) return;
    const btn = tile.querySelector(".vote-btn");
    btn.disabled = true;
    status.textContent = "Logging your vote…";
    try {
      const res = await fetch("/api/vote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: tile.dataset.slug }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      markVote(tile.dataset.slug);
      status.textContent = "Vote logged. You can switch it to another project anytime.";
    } catch (err) {
      status.textContent = `Could not log the vote (${err.message}). Try again.`;
      if (!btn.classList.contains("voted")) btn.disabled = false;
    }
  };

  // Closed state: results section above the grid — winner block plus a
  // compact 2nd/3rd list. Ties are ordered by count desc, then ballot order.
  const renderResults = (ballot) => {
    const order = new Map(projects.map((p, i) => [p.slug, i]));
    const bySlug = new Map(projects.map((p) => [p.slug, p]));
    const ranked = (ballot.results || [])
      .slice()
      .sort((a, b) => b.votes - a.votes || order.get(a.projectId) - order.get(b.projectId));
    if (!ranked.length) return;

    const [winner, ...rest] = ranked;
    const w = bySlug.get(winner.projectId);
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    // 2nd and 3rd place: split ties for a place across both rank slots.
    let place = 2;
    const runners = [];
    let idx = 0;
    while (place <= 3 && idx < rest.length) {
      const votes = rest[idx].votes;
      while (idx < rest.length && rest[idx].votes === votes && place <= 3) {
        runners.push({ place, ...rest[idx] });
        place++;
        idx++;
      }
      if (idx < rest.length && rest[idx].votes === votes) break;
    }

    results.innerHTML = `
      <div class="winner-block" style="--accent:${w.color}">
        <p class="winner-label">Winner — ${esc(ballot.question)}</p>
        <h2 class="winner-title">${esc(w.title)}</h2>
        <p class="winner-desc">${w.description}</p>
        <p class="winner-count"><strong>${winner.votes}</strong> votes</p>
      </div>
      ${runners.length ? `<ol class="runner-list">${runners.map((r) => {
        const p = bySlug.get(r.projectId);
        return `<li class="runner-row" style="--accent:${p.color}">
          <span class="runner-place">${ordinal(r.place)}</span>
          <span class="runner-name">${esc(p.title)}</span>
          <span class="runner-count">${r.votes} votes</span>
        </li>`;
      }).join("")}</ol>` : ""}
    `;
    results.hidden = false;
  };

  const ordinal = (n) => (n === 2 ? "2nd" : "3rd");

  const build = (projs) => {
    projects = projs;
    for (const p of shuffle(projs.slice())) {
      // div role=button (not a real <button>, so the vote <button> can nest)
      const tile = document.createElement("div");
      tile.className = "tile";
      tile.dataset.slug = p.slug;
      tile.setAttribute("role", "button");
      tile.tabIndex = 0;
      tile.setAttribute("aria-label", `${p.title} — show description`);
      tile.innerHTML = `
        <span class="tile-inner">
          <span class="face face-front" style="background-color:${p.color}">
            <h2>${p.title}</h2>
          </span>
          <span class="face face-back">
            <p>${p.description}</p>
            <button type="button" class="vote-btn">Vote for this project</button>
          </span>
        </span>`;
      tile.addEventListener("click", (e) => {
        if (e.target.closest(".vote-btn")) {
          e.stopPropagation();
          vote(tile);
          return;
        }
        flip(tile);
      });
      tile.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          flip(tile);
        }
      });
      grid.appendChild(tile);
    }
  };

  const init = async () => {
    const data = await fetch("/ballot.json").then((r) => r.json());
    const { title, intro: introText, projects: projs } = data;
    // Header text (h1 + intro) and document title come from the ballot markdown.
    if (title) {
      pageTitle.textContent = title;
      document.title = title;
    }
    if (introText) intro.textContent = introText;
    build(projs);

    let ballot = null;
    try {
      ballot = await fetch("/api/ballot").then((r) => r.json());
    } catch { /* API unavailable */ }

    try {
      const cur = await fetch("/api/vote").then((r) => r.json());
      if (cur.projectId) markVote(cur.projectId);
    } catch { /* first visit / API unavailable */ }

    if (ballot && ballot.question && title) document.title = `${title} — ${ballot.question}`;

    if (ballot && ballot.status === "closed") {
      ballotClosed = true;
      renderResults(ballot);
      lockTiles();
    }
  };

  init().catch((err) => {
    status.textContent = `Failed to load the ballot: ${err.message}`;
  });
})();
