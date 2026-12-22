(() => {
  "use strict";
  const search = document.querySelector("#name-search");
  const clearButton = document.querySelector("#clear-search");
  const hint = document.querySelector("#search-hint");
  const suggestions = document.querySelector("#suggestions");
  const resultCard = document.querySelector("#result-card");
  const places = document.querySelector("#places");
  const expiryLabel = document.querySelector("#expiry");
  const mapEmpty = document.querySelector("#map-empty");
  const svgNs = "http://www.w3.org/2000/svg";
  let published = null;
  let expiryTimer = 0;
  const normalize = value => value.normalize("NFC").trim().toLocaleLowerCase("de-DE");

  function showExpired() {
    window.clearTimeout(expiryTimer);
    published = null;
    search.disabled = true;
    search.placeholder = "Veröffentlichung abgelaufen";
    clearButton.hidden = true;
    hint.textContent = "Diese Projektansicht ist nicht mehr verfügbar. Bitte frage in der Metzgerei nach.";
    suggestions.hidden = true;
    resultCard.hidden = true;
    places.replaceChildren();
    mapEmpty.hidden = false;
    expiryLabel.textContent = "Diese Ansicht ist abgelaufen.";
  }

  function addSvgText(group, text, className, y) {
    const element = document.createElementNS(svgNs, "text");
    element.setAttribute("class", className);
    element.setAttribute("x", "44");
    element.setAttribute("y", String(y));
    element.textContent = text;
    group.append(element);
  }

  function renderPlaces() {
    places.replaceChildren();
    for (const place of published.places) {
      const group = document.createElementNS(svgNs, "g");
      group.setAttribute("class", "place upright-place");
      group.setAttribute("id", `place-${place.id}`);
      group.setAttribute("transform", `translate(${place.x} ${place.y})`);
      const rect = document.createElementNS(svgNs, "rect");
      rect.setAttribute("class", `place-box${place.ranges.length ? " has-boxes" : ""}`);
      rect.setAttribute("x", "0");
      rect.setAttribute("y", "0");
      rect.setAttribute("width", "88");
      rect.setAttribute("height", "56");
      rect.setAttribute("rx", "8");
      group.append(rect);
      addSvgText(group, place.id, "place-name", 18);
      const ranges = place.ranges.map(range => range.first === range.last
        ? String(range.first) : `${range.first}–${range.last}`).join(", ") || "—";
      addSvgText(group, ranges, "place-range", 34);
      places.append(group);
    }
    mapEmpty.hidden = published.places.length > 0;
  }

  function clearResult() {
    resultCard.hidden = true;
    places.querySelector(".target")?.classList.remove("target");
  }

  function selectEntry(entry) {
    const place = published.places.find(item => item.id === entry.placeId);
    document.querySelector("#result-name").textContent = entry.name;
    document.querySelector("#result-box").textContent = String(entry.boxNumber);
    document.querySelector("#result-location").textContent = place
      ? `${place.id} · ${place.areaName}`
      : "Kein Lagerplatz für diese Kiste eingetragen";
    resultCard.hidden = false;
    suggestions.hidden = true;
    search.setAttribute("aria-expanded", "false");
    hint.textContent = "Kiste gefunden. Der Platz blinkt im Lagerplan.";
    places.querySelector(".target")?.classList.remove("target");
    if (place) document.getElementById(`place-${place.id}`)?.classList.add("target");
    resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderResults() {
    const query = normalize(search.value);
    clearButton.hidden = !search.value;
    clearResult();
    suggestions.replaceChildren();
    if (!query) {
      suggestions.hidden = true;
      search.setAttribute("aria-expanded", "false");
      hint.textContent = "Tippe einen Namen ein, um passende Vorschläge zu sehen.";
      return;
    }
    const matches = published.entries
      .filter(entry => normalize(entry.name).includes(query))
      .sort((left, right) => {
        const a = normalize(left.name), b = normalize(right.name);
        const score = name => name === query ? 0 : name.startsWith(query) ? 1 : 2;
        return score(a) - score(b) || a.localeCompare(b, "de-DE") || left.boxNumber - right.boxNumber;
      }).slice(0, 12);
    if (!matches.length) {
      suggestions.hidden = true;
      search.setAttribute("aria-expanded", "false");
      hint.textContent = "Kein passender Name in diesem Projekt. Prüfe die Schreibweise.";
      return;
    }
    for (const [index, entry] of matches.entries()) {
      const item = document.createElement("li");
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "suggestion";
      button.dataset.index = String(index);
      const name = document.createElement("span");
      name.className = "suggestion-name";
      name.textContent = entry.name;
      const box = document.createElement("span");
      box.className = "suggestion-box";
      box.textContent = `Kiste ${entry.boxNumber}`;
      button.append(name, box);
      button.addEventListener("click", () => selectEntry(entry));
      item.append(button);
      suggestions.append(item);
    }
    suggestions.hidden = false;
    search.setAttribute("aria-expanded", "true");
    hint.textContent = matches.length === 1 ? "1 passender Vorschlag." : `${matches.length} passende Vorschläge.`;
  }

  search.addEventListener("input", renderResults);
  clearButton.addEventListener("click", () => {
    search.value = "";
    search.focus();
    renderResults();
  });
  search.addEventListener("keydown", event => {
    const items = [...suggestions.querySelectorAll(".suggestion")];
    if (event.key === "Escape") {
      search.value = "";
      renderResults();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length) {
      event.preventDefault();
      const index = items.indexOf(document.activeElement);
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    } else if (event.key === "Enter" && !suggestions.hidden) {
      const exact = published.entries.find(entry => normalize(entry.name) === normalize(search.value));
      if (exact) {
        event.preventDefault();
        selectEntry(exact);
      }
    }
  });

  async function loadPublishedData() {
    try {
      const response = await fetch(`data.json?v=${Date.now()}`, { cache: "no-store", credentials: "omit" });
      if (!response.ok) throw new Error("unavailable");
      const data = await response.json();
      const expiresAt = Date.parse(data.expiresAt);
      if (data.schemaVersion !== 1 || !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
          !Array.isArray(data.entries) || !Array.isArray(data.places)) {
        showExpired();
        return;
      }
      published = data;
      renderPlaces();
      expiryLabel.textContent = `Verfügbar bis ${new Date(expiresAt).toLocaleString("de-DE", {
        dateStyle: "medium", timeStyle: "short"
      })}`;
      expiryTimer = window.setTimeout(showExpired, Math.max(1, expiresAt - Date.now()));
    } catch {
      showExpired();
    }
  }
  loadPublishedData();
})();
