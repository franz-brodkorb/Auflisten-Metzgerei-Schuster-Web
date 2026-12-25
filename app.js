(() => {
  "use strict";
  const unlockPanel = document.querySelector("#unlock-panel");
  const unlockForm = document.querySelector("#unlock-form");
  const unlockPassword = document.querySelector("#unlock-password");
  const unlockSubmit = document.querySelector("#unlock-submit");
  const unlockMessage = document.querySelector("#unlock-message");
  const appContent = document.querySelector("#app-content");
  const search = document.querySelector("#name-search");
  const clearButton = document.querySelector("#clear-search");
  const hint = document.querySelector("#search-hint");
  const suggestions = document.querySelector("#suggestions");
  const resultCard = document.querySelector("#result-card");
  const places = document.querySelector("#places");
  const expiryLabel = document.querySelector("#expiry");
  const mapEmpty = document.querySelector("#map-empty");
  const svgNs = "http://www.w3.org/2000/svg";
  const kdfIterations = 600000;
  let published = null;
  let expiryTimer = 0;
  const normalize = value => value.normalize("NFC").trim().toLocaleLowerCase("de-DE");

  function showExpired() {
    window.clearTimeout(expiryTimer);
    published = null;
    appContent.hidden = true;
    unlockPanel.hidden = false;
    unlockForm.hidden = true;
    unlockMessage.textContent = "Diese Projektansicht ist nicht mehr verfügbar. Bitte frage in der Metzgerei nach.";
    if (expiryLabel) expiryLabel.textContent = "Diese Ansicht ist abgelaufen.";
    if (places) places.replaceChildren();
    if (mapEmpty) mapEmpty.hidden = false;
  }

  function decodeBase64(value) {
    if (typeof value !== "string") throw new Error("Die verschlüsselten Daten sind ungültig.");
    const binary = atob(value);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  }

  async function decryptEnvelope(envelope, password) {
    if (!globalThis.crypto?.subtle) throw new Error("Dieser Browser unterstützt keine sichere Entschlüsselung.");
    if (envelope.schemaVersion !== 2 || envelope.algorithm !== "AES-256-GCM" ||
        envelope.kdf !== "PBKDF2-HMAC-SHA-256" || envelope.iterations !== kdfIterations) {
      throw new Error("Das Format der verschlüsselten Daten wird nicht unterstützt.");
    }

    const salt = decodeBase64(envelope.salt);
    const iv = decodeBase64(envelope.iv);
    const ciphertext = decodeBase64(envelope.ciphertext);
    if (salt.length !== 16 || iv.length !== 12 || ciphertext.length <= 16) {
      throw new Error("Die verschlüsselten Daten sind unvollständig.");
    }

    const passwordKey = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: kdfIterations, hash: "SHA-256" },
      passwordKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, tagLength: 128 }, key, ciphertext);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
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
      group.setAttribute("class", "place");
      group.setAttribute("id", `place-${place.id}`);
      group.setAttribute("transform", `translate(${place.x} ${place.y})`);
      const content = document.createElementNS(svgNs, "g");
      content.setAttribute("transform", "rotate(180 44 28)");
      const rect = document.createElementNS(svgNs, "rect");
      const occupied = published.entries.some(entry => entry.placeId === place.id);
      const boxClass = !place.ranges.length ? "" : occupied ? " occupied" : " has-boxes";
      rect.setAttribute("class", `place-box${boxClass}`);
      rect.setAttribute("x", "0");
      rect.setAttribute("y", "0");
      rect.setAttribute("width", "88");
      rect.setAttribute("height", "56");
      rect.setAttribute("rx", "3");
      content.append(rect);
      addSvgText(content, place.id, "place-name", 18);
      const ranges = place.ranges.map(range => range.first === range.last
        ? String(range.first) : `${range.first}–${range.last}`).join(", ") || "—";
      addSvgText(content, ranges, "place-range", 34);
      if (place.ranges.length) {
        const height = place.ranges.reduce((total, range) => total + range.last - range.first + 1, 0);
        addSvgText(content, String(height), "place-range", 49);
      }
      const highlight = document.createElementNS(svgNs, "rect");
      highlight.setAttribute("class", "search-highlight");
      highlight.setAttribute("width", "88");
      highlight.setAttribute("height", "56");
      highlight.setAttribute("rx", "3");
      content.append(highlight);
      group.append(content);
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
    hint.textContent = place
      ? "Kiste gefunden. Der Platz blinkt im Lagerplan."
      : "Kiste gefunden, aber keinem Lagerplatz zugeordnet.";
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

  unlockForm.addEventListener("submit", async event => {
    event.preventDefault();
    unlockSubmit.disabled = true;
    unlockPassword.disabled = true;
    unlockMessage.textContent = "Daten werden entschlüsselt …";
    try {
      const response = await fetch(`data.json?v=${Date.now()}`, { cache: "no-store", credentials: "omit" });
      if (!response.ok) throw new Error("Die Projektdatei konnte nicht geladen werden. Bitte versuche es erneut.");
      const envelope = await response.json();
      const envelopeExpiry = Date.parse(envelope.expiresAt);
      if (!envelope.expiresAt || !Number.isFinite(envelopeExpiry) || envelopeExpiry <= Date.now()) {
        showExpired();
        return;
      }

      const data = await decryptEnvelope(envelope, unlockPassword.value);
      const expiresAt = Date.parse(data.expiresAt);
      if (data.schemaVersion !== 1 || !Number.isFinite(expiresAt) ||
          !Array.isArray(data.entries) || !Array.isArray(data.places)) {
        throw new Error("Die entschlüsselten Projektdaten haben ein ungültiges Format.");
      }
      if (expiresAt <= Date.now()) {
        showExpired();
        return;
      }

      published = data;
      renderPlaces();
      expiryLabel.textContent = `Verfügbar bis ${new Date(expiresAt).toLocaleString("de-DE", {
        dateStyle: "medium", timeStyle: "short"
      })}`;
      expiryTimer = window.setTimeout(showExpired, Math.max(1, expiresAt - Date.now()));
      unlockPanel.hidden = true;
      appContent.hidden = false;
      search.focus();
    } catch (error) {
      unlockMessage.textContent = error instanceof DOMException && error.name === "OperationError"
        ? "Passwort falsch oder verschlüsselte Daten beschädigt."
        : error instanceof Error ? error.message : "Die Daten konnten nicht entschlüsselt werden.";
    } finally {
      unlockPassword.value = "";
      unlockPassword.disabled = false;
      unlockSubmit.disabled = false;
    }
  });

  unlockPassword.focus();
})();
