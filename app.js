import { supportsInvestigator, describeFactionChoice, revisedCoreImageFallback, octgnId, sortDeckEntries, eligibleCards, eligibleWeakness, isDiscipline, sample, addCard, applyTaboo, upgradeCost, requiredSignatureCount, gameDeckExport, arkhamBuildDeckExport, newValidationViolations } from "./engine.js?v=20261216-10";
import { collectionKey, availableCollectionPacks, readCollection } from "./collection-store.js?v=20261216-7";
import { grimoireBaseCopies, grimoireCardKey, grimoireStock, grimoireStorageKey, readGrimoireProgress } from "./grimoire-rules.js?v=3";
import { createCardList } from "./card-list.js?v=1";

const $ = id => document.getElementById(id);
const classes = { guardian: "Gardien", seeker: "Chercheur", rogue: "Truand", mystic: "Mystique", survivor: "Survivant", neutral: "Neutre" };
const choiceLabels = { blessed: "Béni", cursed: "Maudit", both: "Béni et Maudit", improvised: "Improvisé", gambit: "Stratagème", fortune: "Chance" };
let cards = [], availablePacks = [], investigators = [], taboos = [], current, deck = [], special = [], removed = [];
let imported = null, spent = 0, selections = {}, stageSettings = [], startSize = 30;
let history = [], activeImport = false, freeSlots = 0, draftId;
let validator, validatedTarget = null;
let collection = { packs: [], secondCore: true };
let englishOctgnIds = new Map(), englishOctgnState = "pending";
let cardsByCode = new Map();
const grimoireMode = new URLSearchParams(location.search).get("source") === "grimoire";
const draftStorageKey = grimoireMode ? "portail-arkham-grimoire-deck-v1" : "portail-arkham-draft-v1";
let grimoireProgress, grimoireCopies = new Map(), manualSearchTimer;
let restoringDraft = false, draftSaveFailed = false, draftRevision = null;
const resolveOctgnId = card => octgnId(card, englishOctgnIds, cardsByCode);
const openDeckCards = new Set();
let deckListSort = null, deckListDescending = false;

function message(text, isError = false, target = "message") {
  $(target).textContent = text;
  $(target).className = isError ? "error" : "";
}

function saveDraft() {
  if (restoringDraft || $("draft").hidden) return;
  const codes = list => list.map(card => card.code);
  const fields = ["operation", "mode", "taboo", "choices", "myriad", "xp", "weighting", "deck-sort", "deck-view", "replacement"];
  try {
    const previous = localStorage.getItem(draftStorageKey);
    if (previous !== null && JSON.parse(previous).revision !== draftRevision) {
      throw new Error("Le draft a été modifié dans un autre onglet");
    }
    const revision = `${Date.now()}-${Math.random()}`;
    localStorage.setItem(draftStorageKey, JSON.stringify({
      version: 1, revision, investigator: current.code, collection, selections, stageSettings, startSize,
      fields: Object.fromEntries(fields.map(id => [id, $(id).value])),
      confirmation: $("confirmation").checked,
      deck: codes(deck), special: codes(special), removed: codes(removed), spent, freeSlots,
      history: history.map(item => ({ ...item, deck: codes(item.deck), removed: codes(item.removed) })),
      activeImport, original: activeImport ? imported?.original : null, draftId,
      specialFields: [...$("specials").querySelectorAll("select, input")].map(input => input.value),
      offers: [...$("offers").querySelectorAll(".octgn-warning")].map(item => item.dataset.cardCode),
      ...(grimoireMode ? { grimoireProgress } : {}),
    }));
    draftRevision = revision;
    draftSaveFailed = false;
  } catch (error) {
    draftSaveFailed = true;
    message(`Sauvegarde locale impossible : ${error.message}. Exportez votre deck avant de fermer la page.`, true, "draft-message");
  }
}

function restoreDraft() {
  const raw = localStorage.getItem(draftStorageKey);
  if (raw === null) return;
  const saved = JSON.parse(raw);
  if (saved?.version !== 1 || !Array.isArray(saved.collection?.packs) ||
      typeof saved.collection.secondCore !== "boolean" || !saved.fields ||
      !Array.isArray(saved.deck) || !Array.isArray(saved.special) || !Array.isArray(saved.removed) ||
      !Array.isArray(saved.history) || !Array.isArray(saved.specialFields) || !Array.isArray(saved.offers) ||
      !Array.isArray(saved.stageSettings) || !saved.selections) {
    throw new Error("La sauvegarde locale du draft est invalide.");
  }
  const investigator = investigators.find(card => card.code === saved.investigator);
  if (!investigator || !supportsInvestigator(investigator)) throw new Error("L'investigateur du draft n'est plus disponible.");
  for (const code of [...saved.deck, ...saved.special, ...saved.removed, ...saved.offers,
    ...saved.history.flatMap(item => [...item.deck, ...item.removed])]) {
    if (!cardsByCode.has(code)) throw new Error(`Carte du draft absente des données : ${code}.`);
  }
  restoringDraft = true;
  try {
    collection = saved.collection;
    if (grimoireMode) {
      grimoireProgress = readGrimoireProgress(JSON.stringify(saved.grimoireProgress));
      grimoireCopies = grimoireBaseCopies(cards, cardsByCode, collection);
    }
    refreshPacks();
    for (const [id, value] of Object.entries(saved.fields)) {
      if ($(id) && id !== "replacement") $(id).value = value;
    }
    $("investigator").value = investigator.code;
    refreshInvestigator();
    selections = saved.selections;
    for (const select of $("options").querySelectorAll("select[data-rule-index]")) {
      select.value = selections[select.dataset.ruleIndex];
      if (!select.value) throw new Error("Une option de construction sauvegardée n'est plus disponible.");
    }
    $("confirmation").checked = saved.confirmation;
    stageSettings = saved.stageSettings;
    startSize = saved.startSize;
    activeImport = saved.activeImport;
    imported = activeImport ? { original: saved.original } : null;
    const resolve = list => list.map(code => applyTaboo(cardsByCode.get(code), selectedTaboo()));
    deck = resolve(saved.deck); special = resolve(saved.special); removed = resolve(saved.removed);
    spent = saved.spent; freeSlots = saved.freeSlots; draftId = saved.draftId;
    history = saved.history.map(item => ({ ...item, deck: resolve(item.deck), removed: resolve(item.removed) }));
    validatedTarget = null;
    $("draft-title").textContent = current.name;
    showInvestigatorFaces(current);
    $("configuration").hidden = true; $("draft").hidden = false;
    prepareSpecials();
    const controls = [...$("specials").querySelectorAll("select, input")];
    if (controls.length !== saved.specialFields.length) throw new Error("Les cartes particulières du draft ont changé.");
    controls.forEach((input, index) => {
      if (input.tagName === "SELECT") {
        input.value = saved.specialFields[index];
        if (input.value !== saved.specialFields[index]) throw new Error("Une carte particulière sauvegardée n'est plus disponible.");
        input.dispatchEvent(new Event("change"));
      }
    });
    controls.forEach((input, index) => { if (input.tagName === "INPUT") input.value = saved.specialFields[index]; });
    renderDeck();
    $("replacement").value = saved.fields.replacement;
    $("offers").replaceChildren();
    const before = checkLegality();
    for (const code of saved.offers) {
      const card = applyTaboo(cardsByCode.get(code), selectedTaboo());
      const preview = previewChoice(card, $("mode").value === "stages" ? stageForDeck() : null);
      if (!preview || newValidationViolations(before, checkLegality(preview.deck)).length) {
        throw new Error(`La proposition « ${card.name} » n'est plus valide.`);
      }
      renderOffer(card);
    }
    draftRevision = saved.revision;
    if (grimoireMode) renderManualOffers();
    message(grimoireMode ? "Deck du Grimoire restauré depuis ce navigateur." : "Draft restauré depuis ce navigateur.", false, "draft-message");
  } finally {
    restoringDraft = false;
  }
}

function option(value, text) {
  const result = document.createElement("option");
  result.value = value;
  result.textContent = text;
  return result;
}

function factionClass(card) {
  return Object.hasOwn(classes, card.faction_code) ? card.faction_code : "neutral";
}

function factionIcon(faction) {
  const icon = document.createElement("i");
  icon.className = `game-icon icon-${faction}`;
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function loadCardImage(image, card, code, onFailure, suffix = "") {
  const fallback = revisedCoreImageFallback(card, cards);
  image.onerror = () => {
    if (fallback && image.dataset.fallback !== fallback) {
      image.dataset.fallback = fallback;
      image.src = `cartes/${encodeURIComponent(fallback + suffix)}.avif`;
    } else onFailure();
  };
  delete image.dataset.fallback;
  image.src = `cartes/${encodeURIComponent(code)}.avif`;
}

function investigatorEntry(card) {
  const content = document.createElement("span");
  content.className = `investigator-entry faction-${factionClass(card)}`;
  const portrait = document.createElement("span");
  portrait.className = "investigator-portrait";
  const image = document.createElement("img");
  image.alt = "";
  image.loading = "lazy";
  loadCardImage(image, card, card.code, () => { image.hidden = true; });
  portrait.append(image);
  const text = document.createElement("span");
  text.className = "investigator-entry-text";
  const name = document.createElement("strong");
  name.textContent = card.name;
  const details = document.createElement("small");
  details.textContent = [classes[factionClass(card)], card.subname, card.pack_name, card.code].filter(Boolean).join(" · ");
  text.append(name, details);
  content.append(portrait, factionIcon(factionClass(card)), text);
  return content;
}

function renderInvestigatorPicker() {
  const query = $("investigator-search").value.trim().toLocaleLowerCase("fr");
  const visible = availableInvestigators().filter(card =>
    [card.name, card.subname, card.pack_name, card.code, classes[factionClass(card)]]
      .filter(Boolean).join(" ").toLocaleLowerCase("fr").includes(query));
  $("investigator-results").replaceChildren(...visible.map(card => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "investigator-choice";
    button.setAttribute("aria-pressed", String(card.code === $("investigator").value));
    button.append(investigatorEntry(card));
    button.addEventListener("click", () => {
      $("investigator").value = card.code;
      $("investigator").dispatchEvent(new Event("change"));
      $("investigator-results").closest("details").open = false;
      $("investigator-results").closest("details").querySelector("summary").focus();
    });
    return button;
  }));
  $("investigator-no-results").textContent = availableInvestigators().length ?
    "Aucun investigateur trouvé." : "Aucun investigateur dans la collection sélectionnée.";
  $("investigator-no-results").hidden = visible.length > 0;
}

function selectedPacks() {
  const known = new Set(availablePacks.map(pack => pack.code));
  return new Set(collection.packs.filter(code => known.has(code)));
}

function availableInvestigators() {
  const selected = selectedPacks();
  const unlocked = new Set(grimoireProgress?.unlocked || []);
  const base = new Set(investigators.filter(card => selected.has(card.pack_code) &&
    ["core", "rcore", "core_2026"].includes(card.pack_code)).map(card => card.duplicate_of_code || card.code));
  return investigators.filter(card => selected.has(card.pack_code) &&
    (!grimoireMode || base.has(card.duplicate_of_code || card.code) || unlocked.has(card.duplicate_of_code || card.code)));
}

function refreshAvailableInvestigators() {
  const available = availableInvestigators();
  const previous = $("investigator").value;
  $("investigator").replaceChildren(...available.map(card => option(card.code, card.name)));
  if (available.some(card => card.code === previous)) $("investigator").value = previous;
  else {
    const first = available.find(supportsInvestigator) || available[0];
    if (first) $("investigator").value = first.code;
    if (imported) {
      imported = null;
      message("Import supprimé : son investigateur n'est plus dans la collection.", false, "import-status");
    }
  }
  $("random-investigator").disabled = !available.some(supportsInvestigator);
  if (current && current.code === $("investigator").value) {
    $("start").disabled = !supportsInvestigator(current);
    renderInvestigatorPicker();
  }
  else refreshInvestigator();
}

function selectedTaboo() {
  return taboos.find(item => String(item.id) === $("taboo").value)?.changes || new Map();
}

function refreshPacks() {
  const selected = selectedPacks();
  $("pack-count").textContent = `${selected.size} extension${selected.size > 1 ? "s" : ""} sélectionnée${selected.size > 1 ? "s" : ""}`;
  refreshAvailableInvestigators();
}

function deckSize() {
  let size = current.deck_requirements?.size || 30;
  for (const [index, rule] of current.deck_options.entries()) {
    if (rule.deck_size_select) size = Number(selections[index]);
    if (rule.option_select) size += rule.option_select.find(item => item.id === selections[index])?.size || 0;
  }
  return size;
}

function targetDeckSize() {
  return validatedTarget ?? (startSize + deck.filter(card => card.code === "06167").length * 5 -
    (deck.some(card => card.code === "08046") ? 5 : 0));
}

function freeLevelZero(card) {
  const effective = applyTaboo(card, selectedTaboo());
  return freeSlots > 0 && buildCount() < targetDeckSize() && !card.permanent &&
    card.xp === 0 && (effective.taboo_xp || 0) <= 0;
}

function refreshInvestigator() {
  const raw = investigators.find(card => card.code === $("investigator").value);
  if (!raw) {
    current = null;
    $("investigator-current").textContent = "Sélectionnez une collection contenant un investigateur";
    $("options").replaceChildren();
    $("start").disabled = true;
    renderInvestigatorPicker();
    updateStages();
    return;
  }
  current = applyTaboo(raw, selectedTaboo());
  $("investigator-current").replaceChildren(investigatorEntry(current));
  renderInvestigatorPicker();
  selections = {};
  $("options").replaceChildren();
  const supported = supportsInvestigator(current);
  if (!supported) {
    message("Cet investigateur utilise des contraintes de construction qui ne sont pas encore prises en charge.", true, "options");
    $("start").disabled = true;
    return;
  }
  const factionChoices = current.deck_options.filter(rule => rule.faction_select).length;
  let factionNumber = 0;
  for (const [index, rule] of current.deck_options.entries()) {
    const choices = rule.faction_select || rule.deck_size_select || rule.option_select;
    if (!choices) continue;
    const field = document.createElement("div");
    field.className = "construction-option";
    const label = document.createElement("label");
    label.textContent = rule.deck_size_select ? "Taille du deck" :
      rule.faction_select ? `${rule.name === "Secondary Class" ? "Classe secondaire" : "Classe au choix"}${factionChoices > 1 ? ` ${++factionNumber}` : ""}` : "Option de construction";
    const select = document.createElement("select");
    select.dataset.ruleIndex = String(index);
    for (const item of choices) {
      const value = typeof item === "string" ? item : item.id;
      const title = typeof item === "string" ? (classes[item] || item) : (choiceLabels[item.id] || item.name);
      select.append(option(value, title));
    }
    selections[index] = select.value;
    select.addEventListener("change", () => { selections[index] = select.value; updateStages(); });
    label.append(select);
    field.append(label);
    if (rule.faction_select) {
      const description = document.createElement("p");
      description.id = `option-description-${index}`;
      description.textContent = describeFactionChoice(current, rule);
      select.setAttribute("aria-describedby", description.id);
      field.append(description);
    }
    $("options").append(field);
  }
  $("options").className = "";
  $("start").disabled = false;
  updateStages();
}

function updateStages() {
  const descriptions = {
    simple: "À chaque tour, plusieurs cartes sont proposées : choisissez celle à ajouter à votre deck.",
    chaos: "Une carte admissible est tirée au hasard et ajoutée automatiquement. Pour un deck importé, vous confirmez la carte et son éventuel remplacement.",
    stages: "Répartissez le draft en trois étapes, chacune avec son nombre de cartes et de propositions et ses règles de tirage.",
  };
  const size = current && supportsInvestigator(current) ? deckSize() : 30;
  const first = Math.floor(size / 3), second = Math.floor((size - first) / 2);
  [first, second, size - first - second].forEach((value, i) => { $(`stage-count-${i}`).value = value; });
  $("stages").hidden = $("mode").value !== "stages" || $("operation").value !== "build";
  $("upgrade-settings").hidden = $("operation").value !== "upgrade";
  $("mode").querySelector('option[value="stages"]').disabled = $("operation").value === "upgrade";
  if ($("operation").value === "upgrade" && $("mode").value === "stages") $("mode").value = "simple";
  $("mode-help").textContent = descriptions[$("mode").value];
}

function grouped(list, key = card => card.code) {
  const counts = new Map();
  for (const card of list) {
    const id = key(card);
    const entry = counts.get(id) || { card, count: 0 };
    entry.count++;
    counts.set(id, entry);
  }
  return [...counts.values()].sort((a, b) => a.card.name.localeCompare(b.card.name, "fr"));
}

function cardIdentity(card, count) {
  const identity = document.createElement("span");
  const multiclass = [card.faction2_code, card.faction3_code].some(code => Object.hasOwn(classes, code));
  identity.className = `card-identity faction-${multiclass ? "multiclass" : factionClass(card)}`;
  if (["asset", "event"].includes(card.type_code)) {
    const cost = document.createElement("span");
    cost.className = "card-cost";
    cost.textContent = card.cost == null ? "X" : String(card.cost);
    cost.setAttribute("aria-label", `Coût : ${cost.textContent}`);
    identity.append(cost);
  }
  const body = document.createElement("span");
  body.className = "card-identity-body";
  const name = document.createElement("strong");
  name.textContent = card.name;
  body.append(name);
  if (count != null) {
    const quantity = document.createElement("span");
    quantity.className = "card-quantity";
    quantity.textContent = ` ×${count}`;
    body.append(quantity);
  }
  const metadata = document.createElement("span");
  metadata.className = "card-metadata";
  metadata.append(factionIcon(factionClass(card)));
  for (const faction of [card.faction2_code, card.faction3_code]) {
    if (Object.hasOwn(classes, faction)) metadata.append(factionIcon(faction));
  }
  for (const skill of ["willpower", "intellect", "combat", "agility", "wild"]) {
    for (let i = 0; i < (card[`skill_${skill}`] || 0); i++) metadata.append(factionIcon(skill));
  }
  if (card.xp > 0) {
    const level = document.createElement("span");
    level.textContent = `${card.xp} XP`;
    metadata.append(level);
  }
  body.append(metadata);
  identity.append(body);
  return identity;
}

function buildCount() {
  return deck.filter(card => !card.permanent).length;
}

function renderDeck() {
  const validation = checkLegality();
  validatedTarget = validation.targetSize;
  $("progress").textContent = $("operation").value === "upgrade" ?
    `${spent} / ${$("xp").value} XP dépensés — ${buildCount()} / ${targetDeckSize()} cartes` :
    `${buildCount()} / ${targetDeckSize()} cartes`;
  $("removed").textContent = removed.length ? `Cartes retirées : ${removed.map(card => card.name).join(", ")}` : "";
  $("replacement-container").hidden = $("operation").value !== "upgrade" || !activeImport;
  const previous = $("replacement").value;
  $("replacement").replaceChildren(option("", "Choisir une carte à retirer"),
    ...grouped(deck.filter(card => !card.permanent)).map(({ card }) => option(card.code, `${card.name} (${card.xp || 0} XP)`)));
  if ([...$("replacement").options].some(item => item.value === previous)) $("replacement").value = previous;
  renderLegality(validation);
}

function renderDeckCards() {
  const imageView = $("deck-view").value === "images";
  if (!deckListSort) deckListSort = $("deck-sort").value;
  $("deck").classList.toggle("deck-images", imageView);
  const entries = sortDeckEntries(grouped(deck.concat(selectedSpecials())), $("deck-sort").value);
  if (!imageView) {
    const makeImage = card => {
      const wrapper = document.createElement("span");
      const image = document.createElement("img");
      image.alt = card.name;
      image.loading = "lazy";
      loadCardImage(image, card, card.code, () => {
        image.hidden = true;
        wrapper.textContent = `Image indisponible : ${card.name}`;
      });
      wrapper.append(image);
      return wrapper;
    };
    const makeActions = card => {
      if (!grimoireMode || !deck.some(item => item.code === card.code)) return [];
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "manual-remove";
      remove.textContent = "Retirer un exemplaire";
      remove.addEventListener("click", () => {
        const index = deck.findIndex(item => item.code === card.code);
        if (index < 0) return;
        history.push({ deck: deck.slice(), removed: removed.slice(), spent, freeSlots });
        deck.splice(index, 1);
        draw(false);
      });
      return [remove];
    };
    const li = document.createElement("li");
    li.className = "deck-list-container";
    li.append(createCardList({
      entries, field: deckListSort, descending: deckListDescending, openCards: openDeckCards, makeImage, makeActions,
      onSort: field => {
        deckListDescending = deckListSort === field ? !deckListDescending : false;
        deckListSort = field;
        if (["name", "faction", "cost", "type"].includes(field)) $("deck-sort").value = field;
        renderDeckCards();
        $("deck").querySelector(`[data-sort="${field}"]`)?.focus({ preventScroll: true });
      },
    }));
    $("deck").replaceChildren(li);
    return;
  }
  $("deck").replaceChildren(...entries.map(({ card, count }) => {
    const li = document.createElement("li");
    if (grimoireMode && deck.some(item => item.code === card.code)) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "manual-remove";
      remove.textContent = "Retirer un exemplaire";
      remove.addEventListener("click", () => {
        const index = deck.findIndex(item => item.code === card.code);
        if (index < 0) return;
        history.push({ deck: deck.slice(), removed: removed.slice(), spent, freeSlots });
        deck.splice(index, 1);
        draw(false);
      });
      li.append(remove);
    }
    const image = document.createElement("img");
    image.alt = card.name;
    image.loading = "lazy";
    const notice = document.createElement("p");
    notice.className = "deck-image-error";
    notice.textContent = `Image indisponible : ${card.name}`;
    notice.hidden = true;
    loadCardImage(image, card, card.code, () => { image.hidden = true; notice.hidden = false; });
    if (imageView) {
      const quantity = document.createElement("span");
      quantity.className = "deck-image-quantity";
      quantity.textContent = `×${count}`;
      quantity.setAttribute("aria-label", `${count} exemplaire${count > 1 ? "s" : ""}`);
      li.append(image, quantity, notice);
    } else {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.append(cardIdentity(card, count));
      if (card.type_name) {
        const type = document.createElement("span");
        type.className = "deck-card-type";
        type.textContent = card.type_name;
        summary.append(type);
      }
      details.open = openDeckCards.has(card.code);
      details.addEventListener("toggle", () => {
        if (details.open) openDeckCards.add(card.code);
        else openDeckCards.delete(card.code);
      });
      details.append(summary, image, notice);
      li.append(details);
    }
    return li;
  }));
}

function specialsComplete() {
  if (activeImport) return true;
  return [...$("specials").querySelectorAll("select")].every(select => {
    if (!select.value) return select.dataset.optional === "true";
    if (!cards.some(card => card.code === select.value)) return false;
    const quantity = select.dataset.signature ? select.closest(".special-row").querySelector('input[type="number"]') : null;
    return !quantity || Boolean(quantity.value && quantity.checkValidity());
  });
}

function refreshOctgnState() {
  const missing = grouped([current, ...deck, ...selectedSpecials()].filter(card => !resolveOctgnId(card)));
  $("export-octgn").hidden = missing.length > 0 || !specialsComplete();
  for (const notice of $("offers").querySelectorAll(".octgn-warning")) {
    const card = cards.find(item => item.code === notice.dataset.cardCode);
    const missingId = !resolveOctgnId(card);
    notice.hidden = !missingId;
    notice.textContent = englishOctgnState === "pending" ? "Vérification de la compatibilité OCTGN…" :
      englishOctgnState === "error" ? "Identifiant OCTGN absent des données françaises ; vérification anglaise indisponible." :
      "Identifiant OCTGN introuvable dans les données ArkhamDB.";
  }
  return missing;
}

function selectedSpecials(strict = false) {
  if (activeImport) return special.slice();
  const selected = [];
  for (const select of $("specials").querySelectorAll("select")) {
    const card = cards.find(item => item.code === select.value);
    if (!card) {
      if (select.dataset.optional === "true" && !select.value) continue;
      if (strict) throw new Error("Choisissez toutes les cartes signature et faiblesses avant l'export.");
      continue;
    }
    const input = select.dataset.signature ? select.closest(".special-row").querySelector('input[type="number"]') : null;
    if (input && (!input.checkValidity() || !input.value)) {
      if (strict) throw new Error(`Quantité invalide pour ${card.name}.`);
      continue;
    }
    selected.push(...Array(input ? Number(input.value) : 1).fill(card));
  }
  return selected;
}

function constructionSelections() {
  return current.deck_options.flatMap((rule, index) => {
    const key = rule.deck_size_select ? "deck_size_selected" :
      rule.faction_select ? (rule.id || "faction_selected") :
      rule.option_select ? (rule.id || "option_selected") : null;
    return key ? [{ key, value: selections[index] }] : [];
  });
}

function checkLegality(mainDeck = deck) {
  const slots = {};
  for (const card of mainDeck.concat(selectedSpecials())) slots[card.code] = (slots[card.code] || 0) + 1;
  const result = validator.validateArkhamDeck({
    investigator: current.code, slots, selections: constructionSelections(),
    tabooId: $("taboo").value ? Number($("taboo").value) : null,
    packs: [...selectedPacks()], secondCore: collection.secondCore,
    initial: !grimoireMode && $("operation").value === "build", original: activeImport ? imported.original : undefined,
  });
  const collectionErrors = grimoireMode ? grimoireStockErrors(mainDeck) : result.collectionErrors;
  return {
    ...result,
    collectionErrors,
    structuredErrors: result.errors,
    errors: result.errors.map(error => formatValidationError(error, result.names)).concat(collectionErrors),
    warnings: ["L’historique de campagne, les choix et les dépenses d’expérience doivent être renseignés et vérifiés."],
  };
}

function grimoireStockErrors(list) {
  const groups = new Map();
  for (const card of list) {
    const key = grimoireCardKey(card, cardsByCode);
    if (!groups.has(key)) groups.set(key, { card, count: 0 });
    groups.get(key).count++;
  }
  return [...groups.values()].flatMap(({ card, count }) => {
    const owned = grimoireStock(current, card, card.deck_limit, grimoireProgress.stocks,
      collection, cardsByCode, grimoireCopies, grimoireProgress.golden);
    return count > owned ? [`${card.name} : ${count} exemplaires, ${owned} dans le Grimoire.`] : [];
  });
}

function manualCandidates() {
  return eligibleCards(cards, current, selectedPacks(), deck, {
    selections, taboo: selectedTaboo(), allowExperience: true, ignoreCollectionQuantities: true,
    secondCore: collection.secondCore, targetSize: targetDeckSize(),
  }).filter(card => {
    const used = deck.filter(item => grimoireCardKey(item, cardsByCode) === grimoireCardKey(card, cardsByCode)).length;
    const owned = grimoireStock(current, card, card.deck_limit, grimoireProgress.stocks,
      collection, cardsByCode, grimoireCopies, grimoireProgress.golden);
    const sameName = deck.filter(item => (item.real_name || item.name) === (card.real_name || card.name));
    const limit = Math.min(card.deck_limit, ...sameName.map(item => item.deck_limit));
    return used < owned && sameName.length < limit && (card.permanent || buildCount() < targetDeckSize());
  });
}

function renderManualOffers() {
  const query = $("manual-search").value.trim().toLocaleLowerCase("fr");
  const candidates = manualCandidates().filter(card => card.name.toLocaleLowerCase("fr").includes(query));
  const before = checkLegality();
  const available = [];
  for (const card of candidates) {
    const next = addCard(deck, card, 1, targetDeckSize());
    if (!newValidationViolations(before, checkLegality(next)).length) available.push(card);
  }
  $("offers").replaceChildren(...available.slice(0, 100).map(card => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "manual-offer";
    button.textContent = `${card.name}${card.xp ? ` · ${card.xp} XP` : ""} · Ajouter`;
    button.addEventListener("click", () => selectCard(card));
    return button;
  }));
  $("manual-count").textContent = `${available.length} carte${available.length > 1 ? "s" : ""} disponible${available.length > 1 ? "s" : ""}` +
    (available.length > 100 ? " ; affinez la recherche pour toutes les voir." : ".");
}

function formatValidationError(error, names) {
  const details = error.details;
  const name = code => names[code] || code;
  switch (error.type) {
    case "TOO_FEW_CARDS":
    case "TOO_MANY_CARDS":
      return `${details.target === "extraSlots" ? "Deck supplémentaire" : "Taille du deck"} : ${details.count} / ${details.countRequired} cartes.`;
    case "INVALID_CARD_COUNT":
      return `Limites dépassées : ${details.map(item => `${name(item.code)} (${item.quantity}/${item.limit})`).join(", ")}.`;
    case "DECK_REQUIREMENTS_NOT_MET":
      return `Cartes requises : ${details.map(item => `${name(item.code)} (${item.quantity}/${item.required})`).join(", ")}.`;
    case "FORBIDDEN":
      return `Cartes interdites : ${details.map(item => name(item.code)).join(", ")}.`;
    case "CARD_NOT_IN_LIMITED_POOL":
      return `Cartes hors collection autorisée : ${details.map(item => name(item.code)).join(", ")}.`;
    case "INVALID_DECK_OPTION":
      return `Contrainte de construction non respectée ${details.count || ""} : ${details.error}`;
    case "INVALID_INVESTIGATOR":
      return "Configuration de l'investigateur invalide.";
    default:
      return `Règle de validation non reconnue : ${error.type}.`;
  }
}

function renderLegality(validation) {
  renderDeckCards();
  const missingOctgn = refreshOctgnState();
  if (!validation) {
    try { validation = checkLegality(); }
    catch (error) {
      const notice = document.createElement("p");
      notice.className = "error";
      notice.textContent = `Validation impossible : ${error.message}`;
      $("legality").replaceChildren(notice);
      return;
    }
  }
  const { errors, warnings } = validation;
  const heading = document.createElement("h3");
  heading.textContent = errors.length ? "Deck incomplet ou non conforme — Arkham.build" : "Contrôles Arkham.build réussis";
  const list = document.createElement("ul");
  for (const text of errors.concat(warnings)) {
    const item = document.createElement("li");
    item.textContent = text;
    if (errors.includes(text)) item.className = "error";
    list.append(item);
  }
  $("legality").replaceChildren(heading, list);
  if (missingOctgn.length) {
    const notice = document.createElement("p");
    notice.className = "octgn-warning";
    const reason = englishOctgnState === "pending" ? "vérification des données anglaises en cours" :
      englishOctgnState === "error" ? "identifiant français absent et vérification anglaise indisponible" :
      "identifiant absent des données françaises et anglaises";
    notice.textContent = `Export OCTGN indisponible : ${reason} pour ${missingOctgn.map(({ card }) => card.name).join(", ")}. L'export JSON reste disponible.`;
    $("legality").append(notice);
  } else if (!specialsComplete()) {
    const notice = document.createElement("p");
    notice.className = "octgn-warning";
    notice.textContent = "Export OCTGN indisponible : choisissez les cartes particulières et leurs quantités.";
    $("legality").append(notice);
  }
}

function stageForDeck() {
  let total = 0;
  for (const [index, stage] of stageSettings.entries()) {
    total += stage.count;
    if (buildCount() < total) return { ...stage, index };
  }
  return null;
}

function draw(auto = true) {
  if (restoringDraft) return;
  try {
    if (grimoireMode) { renderDeck(); renderManualOffers(); }
    else drawOffers(auto);
  }
  catch (error) {
    $("offers").replaceChildren();
    message(`Impossible de poursuivre le draft : ${error.message}`, true, "draft-message");
  }
  saveDraft();
}

function drawOffers(auto) {
  renderDeck();
  $("offers").replaceChildren();
  const upgrading = $("operation").value === "upgrade";
  const remainingXP = Number($("xp").value) - spent;
  if ((!upgrading && buildCount() >= targetDeckSize()) ||
      (upgrading && remainingXP <= 0 && !(freeSlots > 0 && buildCount() < targetDeckSize()))) {
    message(upgrading ? "Budget d'expérience épuisé." : "Draft terminé. Consultez les contrôles de légalité.", false, "draft-message");
    return;
  }
  const stage = $("mode").value === "stages" ? stageForDeck() : null;
  const availableDeck = upgrading && activeImport && buildCount() >= targetDeckSize() && $("replacement").value ?
    deck.filter((card, index) => index !== deck.findIndex(item => item.code === $("replacement").value)) : deck;
  const candidates = eligibleCards(cards, current, selectedPacks(), availableDeck, {
    selections, taboo: selectedTaboo(), upgrade: upgrading, remainingXP,
    includeLimited: stage?.includeLimited, pricingDeck: deck, secondCore: collection.secondCore,
    targetSize: targetDeckSize(), freeLevelZero: freeSlots > 0 && buildCount() < targetDeckSize(),
  });
  if (!candidates.length) {
    message(upgrading ? "Aucune amélioration admissible pour le budget restant." :
      "Plus aucune carte admissible : modifiez la collection ou recommencez.", true, "draft-message");
    return;
  }
  const count = $("mode").value === "chaos" ? 1 : (stage ? stage.choices : Number($("choices").value));
  const before = checkLegality();
  const pool = candidates.slice(), offers = [];
  while (pool.length && offers.length < count) {
    const card = sample(pool, 1, Math.random, upgrading ? $("weighting").value : "default")[0];
    pool.splice(pool.indexOf(card), 1);
    const preview = previewChoice(card, stage);
    if (!preview) continue;
    if (!newValidationViolations(before, checkLegality(preview.deck)).length) offers.push(card);
  }
  if (!offers.length) {
    message(upgrading && activeImport && buildCount() >= targetDeckSize() && !$("replacement").value ?
      "Choisissez une carte à retirer pour voir les améliorations compatibles." :
      "Aucune proposition ne respecte les contraintes vérifiées par Arkham.build.", true, "draft-message");
    return;
  }
  message(stage ? `Étape ${stage.index + 1} sur 3` : "", false, "draft-message");
  if ($("mode").value === "chaos") {
    if ((upgrading && activeImport) || !auto) {
      renderOffer(offers[0]);
    } else {
      selectCard(offers[0]);
    }
    return;
  }
  for (const card of offers) renderOffer(card);
}

function renderOffer(card) {
  const panel = document.createElement("article");
  panel.className = "card";
  const choice = document.createElement("button");
  choice.type = "button";
  choice.className = "card-select";
  choice.setAttribute("aria-label", `Choisir ${card.name}`);
  choice.addEventListener("click", () => selectCard(card));
  const image = document.createElement("img");
  image.alt = card.name;
  loadCardImage(image, card, card.code, () => {
    image.hidden = true;
    const notice = document.createElement("p");
    notice.textContent = "Image locale indisponible.";
    choice.append(notice);
  });
  const title = cardIdentity(card);
  choice.append(image, title);
  panel.append(choice);
  const notice = document.createElement("p");
  notice.className = "octgn-warning";
  notice.dataset.cardCode = card.code;
  notice.hidden = true;
  panel.append(notice);
  if (card.taboo_text) {
    const note = document.createElement("p");
    const text = new DOMParser().parseFromString(card.taboo_text, "text/html").body.textContent;
    note.textContent = `Tabou : ${text}`;
    panel.append(note);
  }
  if ($("operation").value === "upgrade") {
    const old = deck.find(item => item.real_name === card.real_name && item.xp < card.xp);
    const cost = document.createElement("p");
    cost.textContent = `Coût : ${freeLevelZero(card) ? 0 : upgradeCost(card, old, selectedTaboo())} XP${card.taboo_text ? " (Tabou)" : ""}`;
    panel.append(cost);
  }
  $("offers").append(panel);
  refreshOctgnState();
}

function previewChoice(card, stage) {
  if (grimoireMode) {
    if (!manualCandidates().some(item => item.code === card.code)) return null;
    return { deck: addCard(deck, card, 1, targetDeckSize()), removed: removed.slice(), spent, freeSlots };
  }
  const upgrading = $("operation").value === "upgrade";
  let nextDeck = deck.slice(), nextRemoved = removed.slice(), nextSpent = spent, nextFreeSlots = freeSlots;
  if (upgrading) {
    const oldIndex = deck.findIndex(item => item.real_name === card.real_name && item.xp < card.xp);
    let removeIndex = oldIndex;
    if (activeImport && !card.permanent && removeIndex < 0 && buildCount() >= targetDeckSize()) {
      removeIndex = deck.findIndex(item => item.code === $("replacement").value);
    }
    if (activeImport && !card.permanent && removeIndex < 0 && buildCount() >= targetDeckSize()) {
      return null;
    }
    const old = oldIndex < 0 ? null : deck[oldIndex];
    const cost = freeLevelZero(card) ? 0 : upgradeCost(card, old, selectedTaboo());
    if (cost > Number($("xp").value) - spent) return null;
    const removedCard = removeIndex >= 0 ? nextDeck.splice(removeIndex, 1)[0] : null;
    const valid = eligibleCards(cards, current, selectedPacks(), nextDeck, {
      selections, taboo: selectedTaboo(), upgrade: true, remainingXP: Number($("xp").value) - spent,
      pricingDeck: deck, secondCore: collection.secondCore, targetSize: targetDeckSize(),
      freeLevelZero: freeSlots > 0 && buildCount() < targetDeckSize(),
    }).some(item => item.code === card.code);
    if (!valid) return null;
    nextDeck = addCard(nextDeck, card, 1, Number.MAX_SAFE_INTEGER);
    if (card.code === "06167") nextFreeSlots += 5;
    if (!card.permanent && !removedCard && nextFreeSlots > 0) nextFreeSlots--;
    if (removedCard) nextRemoved.push(removedCard);
    nextSpent += cost;
  } else {
    let amount = card.myriad ? Number($("myriad").value) : 1;
    if (stage && !card.permanent) amount = Math.min(amount, stageSettings.slice(0, stage.index + 1).reduce((sum, item) => sum + item.count, 0) - buildCount());
    for (let i = 0; i < amount; i++) {
      const legal = eligibleCards(cards, current, selectedPacks(), nextDeck, {
        selections, taboo: selectedTaboo(), includeLimited: stage?.includeLimited, secondCore: collection.secondCore, targetSize: targetDeckSize(),
      }).some(item => (item.real_name || item.name) === (card.real_name || card.name));
      if (!legal) break;
      nextDeck = addCard(nextDeck, card, 1, targetDeckSize());
    }
  }
  if (nextDeck.length === deck.length && nextDeck.every((item, index) => item === deck[index])) return null;
  return { deck: nextDeck, removed: nextRemoved, spent: nextSpent, freeSlots: nextFreeSlots };
}

function selectCard(card) {
  if ($("mode").value !== "chaos" && $("confirmation").checked && !confirm(`Ajouter « ${card.name} » ?`)) return;
  let before, next, violations;
  try {
    before = checkLegality();
    next = previewChoice(card, $("mode").value === "stages" ? stageForDeck() : null);
    if (!next) { message("Cette carte n'est plus admissible avec le remplacement choisi.", true, "draft-message"); return; }
    violations = newValidationViolations(before, checkLegality(next.deck));
  }
  catch (error) {
    message(`Vérification impossible : ${error.message}`, true, "draft-message");
    return;
  }
  if (violations.length) {
    draw(false);
    message(`Choix interdit par Arkham.build : ${violations.join("; ")}`, true, "draft-message");
    return;
  }
  const previous = { deck: deck.slice(), removed: removed.slice(), spent, freeSlots };
  ({ deck, removed, spent, freeSlots } = next);
  history.push(previous);
  draw();
}

function prepareSpecials() {
  $("specials").replaceChildren();
  if (activeImport) {
    const text = document.createElement("p");
    text.textContent = `Cartes particulières importées : ${special.map(card => card.name).join(", ") || "aucune"}.`;
    $("specials").append(text);
    const heading = document.createElement("h3");
    heading.textContent = "Cartes signature et faiblesses";
    $("specials").prepend(heading);
    for (const { card, count } of grouped(special)) {
      const box = document.createElement("article");
      box.className = "special-card";
      const preview = specialPreview();
      preview.update(card);
      box.append(preview.element, cardIdentity(card, count));
      $("specials").append(box);
    }
    return;
  }
  const heading = document.createElement("h3");
  heading.textContent = "Cartes signature et faiblesses";
  $("specials").append(heading);
  special = [];
  for (const [primaryCode, alternatives] of Object.entries(current.deck_requirements?.card || {})) {
    const candidates = Object.values(alternatives).map(code => cards.find(card => card.code === code)).filter(Boolean);
    if (!candidates.length) {
      const warning = document.createElement("p");
      warning.className = "error"; warning.textContent = "Une carte signature requise est absente des données ArkhamDB.";
      $("specials").append(warning);
      continue;
    }
    const row = document.createElement("div");
    row.className = "special-row";
    const box = document.createElement("article");
    box.className = "special-card";
    const label = document.createElement("label");
    label.className = "special-field";
    label.textContent = "Carte requise";
    const select = document.createElement("select");
    select.dataset.signature = "true";
    for (const card of candidates) select.append(option(card.code, `${card.name} — ${card.pack_name}`));
    select.value = (candidates.find(card => card.code === primaryCode && selectedPacks().has(card.pack_code)) ||
      candidates.find(card => selectedPacks().has(card.pack_code)) ||
      candidates.find(card => card.code === primaryCode) || candidates[0]).code;
    const quantity = document.createElement("input");
    quantity.type = "number"; quantity.min = "1";
    quantity.setAttribute("aria-label", "Nombre d'exemplaires de la carte requise");
    const updateQuantity = () => {
      const card = candidates.find(item => item.code === select.value);
      quantity.max = String(card.quantity || 1);
      quantity.value = String(requiredSignatureCount(card, startSize));
    };
    updateQuantity();
    const preview = specialPreview();
    const updatePreview = () => preview.update(candidates.find(card => card.code === select.value));
    updatePreview();
    select.addEventListener("change", () => { updateQuantity(); updatePreview(); draw(false); });
    quantity.addEventListener("input", () => draw(false));
    label.append(select);
    const quantityLabel = document.createElement("label");
    quantityLabel.className = "special-field special-quantity";
    quantityLabel.append(document.createTextNode("Quantité"), quantity);
    row.append(label, quantityLabel);
    box.append(preview.element, row);
    $("specials").append(box);
  }
  if (current.code === "08010") {
    const disciplines = cards.filter(card => isDiscipline(card) && card.code.endsWith("a"));
    for (let i = 0; i < 4; i++) {
      const label = document.createElement("label");
      label.className = "special-field";
      label.textContent = `Discipline ${i + 1}`;
      const select = document.createElement("select");
      const box = document.createElement("article");
      box.className = "special-card";
      select.dataset.discipline = "true";
      if (i > 0) select.dataset.optional = "true";
      select.append(option("", i ? "Aucune" : "Choisir une discipline"));
      for (const card of disciplines) select.append(option(card.code, card.subname || card.name));
      if (i === 0 && disciplines.length) select.value = disciplines[0].code;
      const preview = specialPreview();
      const updatePreview = () => preview.update(disciplines.find(card => card.code === select.value));
      updatePreview();
      select.addEventListener("change", () => {
        updatePreview();
        const selected = [...$("specials").querySelectorAll('select[data-discipline]')].filter(item => item.value).length;
        const signature = [...$("specials").querySelectorAll('select[data-signature]')]
          .find(item => item.value === "08015");
        if (signature) signature.closest(".special-row").querySelector('input[type="number"]').value = String(Math.max(1, selected));
        draw(false);
      });
      label.append(select);
      box.append(preview.element, label);
      $("specials").append(box);
    }
  }
  const count = (current.deck_requirements?.random || []).filter(item => item.value === "basicweakness").length;
  for (let i = 0; i < count; i++) {
    const candidates = cards.filter(card => selectedPacks().has(card.pack_code) && eligibleWeakness(card, current));
    const label = document.createElement("label");
    label.className = "special-field";
    label.textContent = `Faiblesse de base ${i + 1}`;
    const select = document.createElement("select");
    select.dataset.weakness = "true";
    select.append(option("", "Choisir plus tard"));
    for (const card of candidates) select.append(option(card.code, `${card.name} — ${card.pack_name}`));
    const available = () => {
      const selected = [...$("specials").querySelectorAll('select[data-weakness]')]
        .filter(item => item !== select).map(item => item.value);
      return candidates.filter(card => {
        const copies = (card.quantity || 0) * (card.pack_code === "core" && collection.secondCore ? 2 : 1);
        return selected.filter(code => code === card.code).length < copies;
      });
    };
    if (available().length) select.value = sample(available(), 1)[0].code;
    label.append(select);
    const preview = specialPreview();
    const updatePreview = () => preview.update(candidates.find(card => card.code === select.value));
    updatePreview();
    const random = document.createElement("button");
    random.type = "button"; random.textContent = "Tirer une faiblesse";
    random.disabled = !candidates.length;
    select.addEventListener("change", () => { updatePreview(); draw(false); });
    random.addEventListener("click", () => {
      const pool = available();
      if (!pool.length) { message("Aucune faiblesse supplémentaire disponible dans la collection.", true, "draft-message"); return; }
      select.value = sample(pool, 1)[0].code;
      updatePreview();
      draw(false);
    });
    const row = document.createElement("div");
    row.className = "special-row";
    row.append(label, random);
    const box = document.createElement("article");
    box.className = "special-card";
    box.append(preview.element, row);
    $("specials").append(box);
  }
}

function specialPreview() {
  const figure = document.createElement("figure");
  figure.className = "special-preview";
  figure.hidden = true;
  const image = document.createElement("img");
  const caption = document.createElement("figcaption");
  const notice = document.createElement("p");
  notice.hidden = true;
  notice.textContent = "Image de la carte indisponible.";
  figure.append(image, caption, notice);
  return {
    element: figure,
    update(card) {
      figure.hidden = !card;
      image.hidden = !card;
      notice.hidden = true;
      if (!card) { image.onerror = null; image.removeAttribute("src"); caption.textContent = ""; return; }
      image.alt = card.name;
      caption.textContent = card.name;
      loadCardImage(image, card, card.code, () => { image.hidden = true; notice.hidden = false; });
    },
  };
}

function showInvestigatorFaces(investigator) {
  const backCode = investigator.backimagesrc?.match(/\/([a-zA-Z0-9_-]+)\.(?:png|jpe?g|webp|avif)(?:\?.*)?$/i)?.[1] ||
    (/^\d+$/.test(investigator.code) ? `${investigator.code}b` : null);
  for (const [side, code] of [["front", investigator.code], ["back", backCode]]) {
    const image = $(`investigator-${side}`);
    const notice = $(`investigator-${side}-error`);
    image.alt = `${investigator.name} — ${side === "front" ? "recto" : "verso"}`;
    image.hidden = !code;
    notice.hidden = Boolean(code);
    if (code) loadCardImage(image, investigator, code, () => { image.hidden = true; notice.hidden = false; }, side === "back" ? "b" : "");
    else image.removeAttribute("src");
  }
}

function allCardsForExport() {
  return deck.concat(selectedSpecials(true));
}

function download(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function octgnExport(list) {
  const missing = grouped([current, ...list].filter(card => !resolveOctgnId(card)));
  if (missing.length) {
    throw new Error(`L'export OCTGN est impossible : identifiant absent pour ${missing.map(({ card }) => card.name).join(", ")}.`);
  }
  const doc = document.implementation.createDocument("", "deck");
  const root = doc.documentElement;
  root.setAttribute("game", "a6d114c7-2e2a-4896-ad8c-0330605c90bf");
  root.setAttribute("sleeveid", "0");
  const section = name => {
    const element = doc.createElement("section");
    element.setAttribute("name", name); element.setAttribute("shared", "False");
    root.append(element);
    return element;
  };
  const investigatorSection = section("Investigator");
  for (const id of resolveOctgnId(current).split(":")) {
    const entry = doc.createElement("card");
    entry.setAttribute("qty", "1"); entry.setAttribute("id", id); entry.textContent = current.name;
    investigatorSection.append(entry);
  }
  for (const [name, types] of [["Asset", ["asset"]], ["Event", ["event"]], ["Skill", ["skill"]], ["Weakness", ["treachery", "enemy"]], ["Other", []]]) {
    const entries = grouped(list.filter(card => types.length ? types.includes(card.type_code) :
      !["asset", "event", "skill", "treachery", "enemy"].includes(card.type_code)), resolveOctgnId);
    if (!entries.length) continue;
    const target = section(name);
    for (const { card, count } of entries) {
      const entry = doc.createElement("card");
      entry.setAttribute("qty", count); entry.setAttribute("id", resolveOctgnId(card)); entry.textContent = card.name;
      target.append(entry);
    }
  }
  root.append(doc.createElement("notes"));
  return `<?xml version="1.0" encoding="utf-8"?>\n${new XMLSerializer().serializeToString(doc)}`;
}

async function loadEnglishOctgn() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("https://arkhamdb.com/api/public/cards/", { signal: controller.signal });
    if (!response.ok) throw new Error(`ArkhamDB anglais : erreur HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("Format de réponse ArkhamDB anglais inattendu.");
    englishOctgnIds = new Map(data.filter(card => typeof card.code === "string" && typeof card.octgn_id === "string")
      .map(card => [card.code, card.octgn_id]));
    englishOctgnState = "ready";
  } catch (error) {
    englishOctgnState = "error";
    $("octgn-source-message").hidden = false;
    $("octgn-source-message").className = "error";
    const reason = error.name === "AbortError" ? "délai dépassé" : error.message;
    $("octgn-source-message").textContent = `Vérification OCTGN sur ArkhamDB anglais impossible : ${reason}. Les identifiants français restent utilisables.`;
  } finally {
    clearTimeout(timer);
  }
  if (!$("draft").hidden) renderLegality();
}

function loadImportedDeck(data) {
  if (!data || typeof data !== "object" || !data.slots || typeof data.slots !== "object" ||
      Array.isArray(data.slots) || typeof data.investigator_code !== "string") {
    throw new Error("Format de deck invalide.");
  }
  const investigator = investigators.find(card => card.code === data.investigator_code);
  if (!investigator) throw new Error("Investigateur absent des données ArkhamDB.");
  if (!selectedPacks().has(investigator.pack_code)) {
    throw new Error(`Ajoutez « ${investigator.pack_name} » à votre collection pour importer cet investigateur.`);
  }
  const loaded = [];
  for (const [code, amount] of Object.entries(data.slots)) {
    const card = cards.find(item => item.code === code);
    if (!card || !Number.isInteger(amount) || amount < 0 || amount > 50) throw new Error(`Carte ou quantité invalide : ${code}`);
    for (let i = 0; i < amount; i++) loaded.push(card);
  }
  if (data.taboo_id && !taboos.some(item => String(item.id) === String(data.taboo_id))) {
    throw new Error("La liste Tabou du deck importé est absente des données.");
  }
  const meta = data.meta ? (typeof data.meta === "string" ? JSON.parse(data.meta) : data.meta) : {};
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error("Métadonnées du deck invalides.");
  const taboo = taboos.find(item => String(item.id) === String(data.taboo_id))?.changes;
  if (!supportsInvestigator(applyTaboo(investigator, taboo))) {
    throw new Error("Les règles de cet investigateur ne sont pas prises en charge.");
  }
  $("investigator").value = investigator.code;
  $("taboo").value = data.taboo_id ? String(data.taboo_id) : "";
  refreshInvestigator();
  const signatureCodes = new Set(Object.values(current.deck_requirements?.card || {}).flatMap(item => Object.values(item)));
  const isSpecial = card => card.subtype_code || signatureCodes.has(card.code) ||
    (current.code === "08010" && isDiscipline(card));
  imported = {
    name: data.name,
    original: data,
    deck: loaded.filter(card => !isSpecial(card)),
    special: loaded.filter(isSpecial),
  };
  for (const select of $("options").querySelectorAll("select[data-rule-index]")) {
    const index = Number(select.dataset.ruleIndex), rule = current.deck_options[index];
    const key = rule.deck_size_select ? "deck_size_selected" :
      rule.faction_select ? (rule.id || "faction_selected") : (rule.id || "option_selected");
    if (meta[key] != null && [...select.options].some(item => item.value === String(meta[key]))) {
      select.value = String(meta[key]); selections[index] = select.value;
    }
  }
  updateStages();
  message(`Deck « ${data.name} » importé. Vérifiez les options de construction et les extensions sélectionnées.`, false, "import-status");
}

async function importDeck() {
  const id = $("import-id").value.trim();
  if (!/^\d+$/.test(id)) { message("Saisissez un identifiant numérique.", true, "import-status"); return; }
  try {
    const response = await fetch(`https://fr.arkhamdb.com/api/public/${$("import-type").value}/${id}`);
    if (!response.ok) throw new Error(`Deck introuvable ou non public (HTTP ${response.status}).`);
    loadImportedDeck(await response.json());
  } catch (error) {
    imported = null;
    message(`Import impossible : ${error.message}`, true, "import-status");
  }
}

async function importDeckFile(event) {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error("Le fichier dépasse 2 Mo.");
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
    loadImportedDeck(validator.parseArkhamBuildDeck(data));
  } catch (error) {
    imported = null;
    message(`Import impossible : ${error.message}`, true, "import-status");
  } finally {
    input.value = "";
  }
}

async function load() {
  try {
    validator = await import("./arkham-validator.js?v=20261216-1");
    await validator.initializeValidator();
    const responses = await Promise.all(["cards", "packs", "taboos"].map(path =>
      fetch(`https://fr.arkhamdb.com/api/public/${path}/`)));
    for (const response of responses) if (!response.ok) throw new Error(`ArkhamDB : erreur HTTP ${response.status}`);
    const [cardData, packData, tabooData] = await Promise.all(responses.map(response => response.json()));
    if (![cardData, packData, tabooData].every(Array.isArray)) throw new Error("Format de réponse ArkhamDB inattendu.");
    cards = cardData;
    cardsByCode = new Map(cards.map(card => [card.code, card]));
    taboos = tabooData.map(item => ({ ...item, changes: new Map(JSON.parse(item.cards).map(change => [change.code, change])) }));
    investigators = cards.filter(card => card.type_code === "investigator").sort((a, b) => a.name.localeCompare(b.name, "fr"));
    if (!investigators.length) throw new Error("Aucun investigateur trouvé dans les données ArkhamDB.");
    $("taboo").replaceChildren(option("", "Aucune"), ...taboos.map(item => option(item.id, item.date_start)));
    availablePacks = availableCollectionPacks(cards, packData);
    for (let i = 0; i < 3; i++) {
      const fieldset = document.createElement("fieldset");
      const legend = document.createElement("legend"); legend.textContent = `Étape ${i + 1}`;
      const count = document.createElement("input"); count.type = "number"; count.min = "0"; count.max = "60"; count.id = `stage-count-${i}`;
      const countLabel = document.createElement("label"); countLabel.textContent = "Cartes à choisir"; countLabel.append(count);
      const choices = document.createElement("input"); choices.type = "number"; choices.min = "1"; choices.max = "15"; choices.value = "3"; choices.id = `stage-choice-${i}`;
      const choicesLabel = document.createElement("label"); choicesLabel.textContent = "Cartes proposées"; choicesLabel.append(choices);
      const limited = document.createElement("input"); limited.type = "checkbox"; limited.checked = true; limited.id = `stage-limited-${i}`;
      const limitedLabel = document.createElement("label"); limitedLabel.append(limited, document.createTextNode("Inclure les cartes à choix limité"));
      fieldset.append(legend, countLabel, choicesLabel, limitedLabel); $("stage-inputs").append(fieldset);
    }
    collection = await readCollection();
    if (grimoireMode) {
      grimoireProgress = readGrimoireProgress(localStorage.getItem(grimoireStorageKey));
      grimoireCopies = grimoireBaseCopies(cards, cardsByCode, collection);
    }
    refreshPacks(); updateStages();
    const requestedInvestigator = new URLSearchParams(location.search).get("investigator");
    if (grimoireMode && requestedInvestigator && availableInvestigators().some(card => card.code === requestedInvestigator)) {
      $("investigator").value = requestedInvestigator;
      refreshInvestigator();
    }
    $("configuration").hidden = false;
    message("Données ArkhamDB et moteur Arkham.build chargés.");
    try { restoreDraft(); }
    catch (error) {
      $("draft").hidden = true;
      $("configuration").hidden = false;
      collection = await readCollection();
      refreshPacks();
      message(`Impossible de restaurer le draft : ${error.message}. La sauvegarde reste dans ce navigateur.`, true);
    }
    void loadEnglishOctgn();
  } catch (error) {
    message(`Impossible de charger les données : ${error.message}`, true);
    $("account-help").hidden = false;
  }
}

$("investigator").addEventListener("change", () => {
  if (imported && imported.deck.length) { imported = null; message("Import supprimé après changement d'investigateur.", false, "import-status"); }
  refreshInvestigator();
});
$("taboo").addEventListener("change", refreshInvestigator);
$("random-investigator").addEventListener("click", () => {
  const choices = availableInvestigators().filter(supportsInvestigator);
  if (!choices.length) { message("Aucun investigateur compatible disponible.", true); return; }
  imported = null; $("investigator").value = sample(choices, 1)[0].code; refreshInvestigator();
});
$("investigator-search").addEventListener("input", renderInvestigatorPicker);
$("mode").addEventListener("change", updateStages);
$("operation").addEventListener("change", updateStages);
$("import").addEventListener("click", importDeck);
$("import-file").addEventListener("change", importDeckFile);
$("replacement").addEventListener("change", draw);
$("deck-sort").addEventListener("change", () => {
  deckListSort = $("deck-sort").value;
  deckListDescending = false;
  renderDeckCards();
});
$("deck-view").addEventListener("change", renderDeckCards);
$("manual-search").addEventListener("input", () => {
  clearTimeout(manualSearchTimer);
  manualSearchTimer = setTimeout(() => {
    try { renderManualOffers(); }
    catch (error) { message(`Impossible d'afficher les cartes : ${error.message}`, true, "draft-message"); }
  }, 150);
});
window.addEventListener("storage", async event => {
  if ((event.key !== collectionKey && !(grimoireMode && event.key === grimoireStorageKey) && event.key !== null) ||
      $("configuration").hidden && $("draft").hidden) return;
  if (!$("draft").hidden) {
    message(grimoireMode ? "La collection ou le Grimoire a changé dans un autre onglet. Ce deck conserve sa sélection initiale jusqu'à la prochaine configuration." :
      "La collection a changé dans un autre onglet. Le draft conserve sa collection initiale jusqu'à la prochaine configuration.", false, "draft-message");
    return;
  }
  try {
    collection = await readCollection();
    if (grimoireMode) {
      grimoireProgress = readGrimoireProgress(localStorage.getItem(grimoireStorageKey));
      grimoireCopies = grimoireBaseCopies(cards, cardsByCode, collection);
    }
    refreshPacks();
    message("Collection actualisée depuis un autre onglet.");
  } catch (error) {
    message(`Impossible de restaurer la collection : ${error.message}`, true);
    $("account-help").hidden = false;
    $("start").disabled = true;
  }
});
window.addEventListener("beforeunload", event => {
  if (!$("draft").hidden && draftSaveFailed) {
    event.preventDefault();
    event.returnValue = "";
  }
});
$("start").addEventListener("click", () => {
  try {
    if (draftRevision !== null && localStorage.getItem(draftStorageKey) !== null &&
        !confirm(grimoireMode ? "Ce nouveau deck remplacera le deck du Grimoire enregistré dans ce navigateur. Continuer ?" :
          "Ce nouveau draft remplacera le draft enregistré dans ce navigateur. Continuer ?")) return;
    if (grimoireMode) {
      grimoireProgress = readGrimoireProgress(localStorage.getItem(grimoireStorageKey));
      grimoireCopies = grimoireBaseCopies(cards, cardsByCode, collection);
      if (!current || !availableInvestigators().some(card => card.code === current.code)) {
        throw new Error("Cet investigateur n'est pas débloqué dans le Grimoire.");
      }
      $("manual-search").value = "";
    }
    const upgrading = $("operation").value === "upgrade";
    const numbers = [$("choices"), ...(upgrading ? [$("xp")] : [])];
    if ($("mode").value === "stages") numbers.push(...$("stage-inputs").querySelectorAll('input[type="number"]'));
    if (numbers.some(input => !input.checkValidity() || !input.value)) throw new Error("Vérifiez les valeurs numériques.");
    if (!selectedPacks().size) throw new Error("Sélectionnez au moins une extension.");
    const selectedFactions = current.deck_options.flatMap((rule, index) => rule.faction_select ? [selections[index]] : []);
    if (new Set(selectedFactions).size !== selectedFactions.length) throw new Error("Les classes choisies doivent être différentes.");
    startSize = deckSize();
    stageSettings = [0, 1, 2].map(i => ({
      count: Number($(`stage-count-${i}`).value), choices: Number($(`stage-choice-${i}`).value),
      includeLimited: $(`stage-limited-${i}`).checked,
    }));
    if ($("mode").value === "stages" && stageSettings.reduce((sum, stage) => sum + stage.count, 0) !== startSize) {
      throw new Error(`Le total des trois étapes doit être égal à ${startSize} cartes.`);
    }
    activeImport = upgrading && Boolean(imported);
    deck = activeImport ? imported.deck.slice() : [];
    special = activeImport ? imported.special.slice() : [];
    removed = []; spent = 0; freeSlots = 0; validatedTarget = null; history = [];
    openDeckCards.clear();
    draftId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    $("draft-title").textContent = current.name;
    showInvestigatorFaces(current);
    $("configuration").hidden = true; $("draft").hidden = false;
    prepareSpecials(); draw();
  } catch (error) { message(error.message, true); }
});
$("restart").addEventListener("click", async () => {
  $("draft").hidden = true; $("configuration").hidden = false;
  try {
    collection = await readCollection();
    if (grimoireMode) {
      grimoireProgress = readGrimoireProgress(localStorage.getItem(grimoireStorageKey));
      grimoireCopies = grimoireBaseCopies(cards, cardsByCode, collection);
    }
    refreshPacks();
  } catch (error) {
    message(`Impossible de restaurer la collection : ${error.message}`, true);
    $("start").disabled = true;
  }
});
$("undo").addEventListener("click", () => {
  const previous = history.pop();
  if (!previous) { message("Aucun choix à annuler.", true, "draft-message"); return; }
  deck = previous.deck; removed = previous.removed; spent = previous.spent; freeSlots = previous.freeSlots;
  draw(false);
});
for (const [id, format] of [["export", "text"], ["export-octgn", "octgn"], ["export-json", "json"], ["export-arkham-build", "arkham-build"]]) {
  $(id).addEventListener("click", () => {
    try {
      const list = allCardsForExport();
      const { errors } = checkLegality();
      if (errors.length && !confirm(`Le deck est incomplet ou non conforme :\n${errors.join("\n")}\n\nExporter quand même ?`)) return;
      if (format === "octgn") download(octgnExport(list), "deck-arkham.o8d", "application/xml;charset=utf-8");
      else if (format === "json") {
        const data = gameDeckExport(current, list, constructionSelections(),
          $("taboo").value ? Number($("taboo").value) : null, draftId, activeImport ? imported.original : undefined);
        download(JSON.stringify(data, null, 2), "deck-arkham.json", "application/json;charset=utf-8");
      } else if (format === "arkham-build") {
        const data = arkhamBuildDeckExport(current, list, constructionSelections(),
          $("taboo").value ? Number($("taboo").value) : null, draftId, activeImport ? imported.original : undefined);
        const validated = validator.parseArkhamBuildDeck(data);
        download(JSON.stringify(validated, null, 2), "deck-arkham-build.json", "application/json;charset=utf-8");
      } else download([current.name, "", ...grouped(list).map(({ card, count }) =>
        `${count} × ${card.name}${card.xp ? ` (${card.xp} XP)` : ""}`)].join("\n"), "deck-arkham.txt", "text/plain;charset=utf-8");
    } catch (error) { message(error.message, true, "draft-message"); }
  });
}
if (grimoireMode) {
  document.title = "Construire avec le Grimoire — Le Portail d'Arkham";
  $("draft-section-title").textContent = "Construire avec le Grimoire.";
  document.querySelector(".draft-intro .eyebrow").textContent = "Votre collection débloquée";
  document.querySelector(".draft-intro > p").textContent = "Composez librement votre deck avec les cartes débloquées pour cet investigateur. Les règles sont vérifiées par Arkham.build.";
  $("configuration").querySelector("h3").textContent = "Préparer mon deck";
  for (const id of ["operation-field", "mode-field", "choices-field", "myriad-field", "confirmation-field", "mode-help"]) $(id).hidden = true;
  $("manual-controls").hidden = false;
  $("start").textContent = "Construire le deck";
}
load();
