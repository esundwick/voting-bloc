/* Voting Bloc front-end: render tiles from ballot.json, shuffle per visitor,
   flip on click/Enter/Space, POST votes, show current vote. */
(() => {
  const grid = document.getElementById("grid");
  const status = document.getElementById("status");

  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  let currentVote = null;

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
        btn.disabled = false;
        btn.textContent = "Vote for this project";
      }
    }
  };

  const flip = (tile) => tile.classList.toggle("flipped");

  const vote = async (tile) => {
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

  const build = (projects) => {
    for (const p of shuffle(projects.slice())) {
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
    const { projects } = await fetch("/ballot.json").then((r) => r.json());
    build(projects);
    try {
      const cur = await fetch("/api/vote").then((r) => r.json());
      if (cur.projectId) markVote(cur.projectId);
    } catch { /* first visit / API unavailable */ }
  };

  init().catch((err) => {
    status.textContent = `Failed to load the ballot: ${err.message}`;
  });
})();