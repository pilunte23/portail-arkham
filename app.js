import { supportsInvestigator, eligibleCards, eligibleWeakness, isDiscipline, sample, addCard, applyTaboo, upgradeCost, requiredSignatureCount } from "./engine.js";

const $ = id => document.getElementById(id);
const classes = { guardian: "Gardien", seeker: "Chercheur", rogue: "Truand", mystic: "Mystique", survivor: "Survivant", neutral: "Neutre" };
const choiceLabels = { blessed: "Béni", cursed: "Maudit", both: "Béni et Maudit", improvised: "Improvisé", gambit: "Stratagème", fortune: "Chance" };
let cards = [], packs = [], investigators = [], taboos = [], current, deck = [], special = [], removed = [];
let imported = null, spent = 0, selections = {}, stageSettings = [], startSize = 30;
let history = [], activeImport = false, freeSlots = 0;
let validator, validatedTarget = null;

function message(text, isError = false, target = "message") {
  $(target).textContent = text;
  $(target).className = isError ? "error" : "";
}

function option(value, text) {
  const result = document.createElement("option");
  result.value = value;
  result.textContent = text;
  return result;
}

function selectedPacks() {
  return new Set([...$("packs").querySelectorAll("input:checked")].map(input => input.value));
}

function selectedTaboo() {
  return taboos.find(item => String(item.id) === $("taboo").value)?.changes || new Map();
}

function refreshPacks() {
  $("pack-count").textContent = `(${selectedPacks().size} sélectionnés)`;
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
  current = applyTaboo(raw, selectedTaboo());
  selections = {};
  $("options").replaceChildren();
  const supported = supportsInvestigator(current);
  if (!supported) {
    message("Cet investigateur utilise des contraintes de construction qui ne sont pas encore prises en charge.", true, "options");
    $("start").disabled = true;
    return;
  }
  for (const [index, rule] of current.deck_options.entries()) {
    const choices = rule.faction_select || rule.deck_size_select || rule.option_select;
    if (!choices) continue;
    const label = document.createElement("label");
    label.textContent = rule.deck_size_select ? "Taille du deck" :
      rule.faction_select ? "Classe au choix" : "Option de construction";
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
    $("options").append(label);
  }
  $("options").className = "";
  $("start").disabled = false;
  updateStages();
}

function updateStages() {
  const size = current && supportsInvestigator(current) ? deckSize() : 30;
  const first = Math.floor(size / 3), second = Math.floor((size - first) / 2);
  [first, second, size - first - second].forEach((value, i) => { $(`stage-count-${i}`).value = value; });
  $("stages").hidden = $("mode").value !== "stages" || $("operation").value !== "build";
  $("upgrade-settings").hidden = $("operation").value !== "upgrade";
  $("mode").querySelector('option[value="stages"]').disabled = $("operation").value === "upgrade";
  if ($("operation").value === "upgrade" && $("mode").value === "stages") $("mode").value = "simple";
}

function grouped(list) {
  const counts = new Map();
  for (const card of list) {
    const entry = counts.get(card.code) || { card, count: 0 };
    entry.count++;
    counts.set(card.code, entry);
  }
  return [...counts.values()].sort((a, b) => a.card.name.localeCompare(b.card.name, "fr"));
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
  $("deck").replaceChildren(...grouped(deck).map(({ card, count }) => {
    const li = document.createElement("li");
    li.textContent = `${count} × ${card.name}${card.xp ? ` (${card.xp} XP)` : ""}`;
    return li;
  }));
  $("removed").textContent = removed.length ? `Cartes retirées : ${removed.map(card => card.name).join(", ")}` : "";
  $("replacement-container").hidden = $("operation").value !== "upgrade" || !activeImport;
  const previous = $("replacement").value;
  $("replacement").replaceChildren(option("", "Choisir une carte à retirer"),
    ...grouped(deck.filter(card => !card.permanent)).map(({ card }) => option(card.code, `${card.name} (${card.xp || 0} XP)`)));
  if ([...$("replacement").options].some(item => item.value === previous)) $("replacement").value = previous;
  renderLegality(validation);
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
    const input = select.dataset.signature ? select.parentElement.querySelector('input[type="number"]') : null;
    if (input && (!input.checkValidity() || !input.value)) {
      if (strict) throw new Error(`Quantité invalide pour ${card.name}.`);
      continue;
    }
    selected.push(...Array(input ? Number(input.value) : 1).fill(card));
  }
  return selected;
}

function checkLegality() {
  const slots = {};
  for (const card of deck.concat(selectedSpecials())) slots[card.code] = (slots[card.code] || 0) + 1;
  const choices = current.deck_options.flatMap((rule, index) => {
    const key = rule.deck_size_select ? "deck_size_selected" :
      rule.faction_select ? (rule.id || "faction_selected") :
      rule.option_select ? (rule.id || "option_selected") : null;
    return key ? [{ key, value: selections[index] }] : [];
  });
  const result = validator.validateArkhamDeck({
    investigator: current.code, slots, selections: choices,
    tabooId: $("taboo").value ? Number($("taboo").value) : null,
    packs: [...selectedPacks()], secondCore: $("second-core").checked,
    initial: $("operation").value === "build", original: activeImport ? imported.original : undefined,
  });
  return {
    ...result,
    structuredErrors: result.errors,
    errors: result.errors.map(error => formatValidationError(error, result.names)).concat(result.collectionErrors),
    warnings: ["L’historique de campagne, les choix et les dépenses d’expérience doivent être renseignés et vérifiés."],
  };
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
  try { drawOffers(auto); }
  catch (error) { message(`Impossible de poursuivre le draft : ${error.message}`, true, "draft-message"); }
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
    includeLimited: stage?.includeLimited, pricingDeck: deck, secondCore: $("second-core").checked,
    targetSize: targetDeckSize(), freeLevelZero: freeSlots > 0 && buildCount() < targetDeckSize(),
  });
  if (!candidates.length) {
    message(upgrading ? "Aucune amélioration admissible pour le budget restant." :
      "Plus aucune carte admissible : modifiez la collection ou recommencez.", true, "draft-message");
    return;
  }
  const count = stage ? stage.choices : Number($("choices").value);
  message(stage ? `Étape ${stage.index + 1} sur 3` : "", false, "draft-message");
  const offers = sample(candidates, $("mode").value === "chaos" ? 1 : count, Math.random,
    upgrading ? $("weighting").value : "default");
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
  const image = document.createElement("img");
  image.src = `cartes/${encodeURIComponent(card.code)}.avif`;
  image.alt = card.name;
  image.addEventListener("error", () => {
    image.hidden = true;
    const notice = document.createElement("p");
    notice.textContent = "Image locale indisponible.";
    panel.append(notice);
  });
  const title = document.createElement("p");
  title.textContent = card.name;
  const button = document.createElement("button");
  button.textContent = "Choisir";
  button.addEventListener("click", () => selectCard(card));
  panel.append(image, title);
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
  panel.append(button);
  $("offers").append(panel);
}

function selectCard(card) {
  if ($("mode").value !== "chaos" && $("confirmation").checked && !confirm(`Ajouter « ${card.name} » ?`)) return;
  let before;
  try { before = checkLegality(); }
  catch (error) { message(`Validation impossible : ${error.message}`, true, "draft-message"); return; }
  const upgrading = $("operation").value === "upgrade";
  const previous = { deck: deck.slice(), removed: removed.slice(), spent, freeSlots };
  if (upgrading) {
    const oldIndex = deck.findIndex(item => item.real_name === card.real_name && item.xp < card.xp);
    let removeIndex = oldIndex;
    if (activeImport && !card.permanent && removeIndex < 0 && buildCount() >= targetDeckSize()) {
      removeIndex = deck.findIndex(item => item.code === $("replacement").value);
    }
    if (activeImport && !card.permanent && removeIndex < 0 && buildCount() >= targetDeckSize()) {
      message("Choisissez la carte à retirer avant d'ajouter cette amélioration.", true, "draft-message");
      return;
    }
    const old = oldIndex < 0 ? null : deck[oldIndex];
    const cost = freeLevelZero(card) ? 0 : upgradeCost(card, old, selectedTaboo());
    if (cost > Number($("xp").value) - spent) {
      message("Budget d'expérience insuffisant.", true, "draft-message");
      return;
    }
    const next = deck.slice();
    const removedCard = removeIndex >= 0 ? next.splice(removeIndex, 1)[0] : null;
    const valid = eligibleCards(cards, current, selectedPacks(), next, {
      selections, taboo: selectedTaboo(), upgrade: true, remainingXP: Number($("xp").value) - spent,
      pricingDeck: deck, secondCore: $("second-core").checked, targetSize: targetDeckSize(),
      freeLevelZero: freeSlots > 0 && buildCount() < targetDeckSize(),
    }).some(item => item.code === card.code);
    if (!valid) {
      message("Cette carte n'est plus admissible après le choix du remplacement. Réessayez.", true, "draft-message");
      return;
    }
    deck = addCard(next, card, 1, Number.MAX_SAFE_INTEGER);
    if (card.code === "06167") freeSlots += 5;
    if (!card.permanent && !removedCard && freeSlots > 0) freeSlots--;
    if (removedCard) removed.push(removedCard);
    spent += cost;
  } else {
    let amount = card.myriad ? Number($("myriad").value) : 1;
    const stage = $("mode").value === "stages" ? stageForDeck() : null;
    if (stage && !card.permanent) amount = Math.min(amount, stageSettings.slice(0, stage.index + 1).reduce((sum, item) => sum + item.count, 0) - buildCount());
    for (let i = 0; i < amount; i++) {
      const legal = eligibleCards(cards, current, selectedPacks(), deck, {
        selections, taboo: selectedTaboo(), includeLimited: stage?.includeLimited, secondCore: $("second-core").checked, targetSize: targetDeckSize(),
      }).some(item => (item.real_name || item.name) === (card.real_name || card.name));
      if (!legal) break;
      deck = addCard(deck, card, 1, targetDeckSize());
    }
  }
  if (deck.length === previous.deck.length && deck.every((item, index) => item === previous.deck[index])) {
    message("Cette carte n'est plus admissible.", true, "draft-message");
    return;
  }
  let after;
  try { after = checkLegality(); }
  catch (error) {
    deck = previous.deck; removed = previous.removed; spent = previous.spent; freeSlots = previous.freeSlots;
    draw(false);
    message(`Vérification impossible : ${error.message}`, true, "draft-message");
    return;
  }
  const previousViolations = validationViolations(before);
  const violations = validationViolations(after).filter(issue => !previousViolations.includes(issue));
  if (violations.length) {
    deck = previous.deck; removed = previous.removed; spent = previous.spent; freeSlots = previous.freeSlots;
    draw(false);
    message(`Choix interdit par Arkham.build : ${violations.join("; ")}`, true, "draft-message");
    return;
  }
  history.push(previous);
  draw();
}

function validationViolations(validation) {
  const errors = validation.structuredErrors.flatMap(error => {
    if (error.type === "FORBIDDEN") return error.details.map(item => `carte interdite ${item.code}`);
    if (error.type === "INVALID_CARD_COUNT") return error.details.map(item => `limite dépassée ${item.code}`);
    if (error.type === "TOO_MANY_CARDS") return [`trop de cartes dans ${error.details.target}`];
    if (error.type === "INVALID_DECK_OPTION" && !error.details.minimum) return [error.details.error];
    return [];
  });
  return errors.concat(validation.collectionErrors);
}

function prepareSpecials() {
  $("specials").replaceChildren();
  if (activeImport) {
    const text = document.createElement("p");
    text.textContent = `Cartes particulières importées : ${special.map(card => card.name).join(", ") || "aucune"}.`;
    $("specials").append(text);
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
    const label = document.createElement("label");
    label.textContent = "Carte requise";
    const select = document.createElement("select");
    select.dataset.signature = "true";
    for (const card of candidates) select.append(option(card.code, `${card.name} — ${card.pack_name}`));
    select.value = (candidates.find(card => card.code === primaryCode && selectedPacks().has(card.pack_code)) ||
      candidates.find(card => selectedPacks().has(card.pack_code)) || candidates[0]).code;
    const quantity = document.createElement("input");
    quantity.type = "number"; quantity.min = "1";
    quantity.setAttribute("aria-label", "Nombre d'exemplaires de la carte requise");
    const updateQuantity = () => {
      const card = candidates.find(item => item.code === select.value);
      quantity.max = String(card.quantity || 1);
      quantity.value = String(requiredSignatureCount(card, startSize));
    };
    updateQuantity();
    select.addEventListener("change", () => { updateQuantity(); renderLegality(); });
    quantity.addEventListener("input", renderLegality);
    label.append(select);
    label.append(document.createTextNode(" Quantité "), quantity);
    $("specials").append(label);
  }
  if (current.code === "08010") {
    const disciplines = cards.filter(card => isDiscipline(card) && card.code.endsWith("a"));
    for (let i = 0; i < 4; i++) {
      const label = document.createElement("label");
      label.textContent = `Discipline ${i + 1}`;
      const select = document.createElement("select");
      select.dataset.discipline = "true";
      if (i > 0) select.dataset.optional = "true";
      select.append(option("", i ? "Aucune" : "Choisir une discipline"));
      for (const card of disciplines) select.append(option(card.code, card.subname || card.name));
      if (i === 0 && disciplines.length) select.value = disciplines[0].code;
      select.addEventListener("change", () => {
        const selected = [...$("specials").querySelectorAll('select[data-discipline]')].filter(item => item.value).length;
        const signature = [...$("specials").querySelectorAll('select[data-signature]')]
          .find(item => item.value === "08015");
        if (signature) signature.parentElement.querySelector('input[type="number"]').value = String(Math.max(1, selected));
        renderLegality();
      });
      label.append(select);
      $("specials").append(label);
    }
  }
  const count = (current.deck_requirements?.random || []).filter(item => item.value === "basicweakness").length;
  for (let i = 0; i < count; i++) {
    const candidates = cards.filter(card => selectedPacks().has(card.pack_code) && eligibleWeakness(card, current));
    const label = document.createElement("label");
    label.textContent = `Faiblesse de base ${i + 1}`;
    const select = document.createElement("select");
    select.dataset.weakness = "true";
    select.append(option("", "Choisir plus tard"));
    for (const card of candidates) select.append(option(card.code, `${card.name} — ${card.pack_name}`));
    const available = () => {
      const selected = [...$("specials").querySelectorAll('select[data-weakness]')]
        .filter(item => item !== select).map(item => item.value);
      return candidates.filter(card => {
        const copies = (card.quantity || 0) * (card.pack_code === "core" && $("second-core").checked ? 2 : 1);
        return selected.filter(code => code === card.code).length < copies;
      });
    };
    if (available().length) select.value = sample(available(), 1)[0].code;
    label.append(select);
    const random = document.createElement("button");
    random.type = "button"; random.textContent = "Tirer une faiblesse";
    random.disabled = !candidates.length;
    select.addEventListener("change", renderLegality);
    random.addEventListener("click", () => {
      const pool = available();
      if (!pool.length) { message("Aucune faiblesse supplémentaire disponible dans la collection.", true, "draft-message"); return; }
      select.value = sample(pool, 1)[0].code;
      renderLegality();
    });
    $("specials").append(label, random);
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
  if (!current.octgn_id || list.some(card => !card.octgn_id)) {
    throw new Error("L'export OCTGN est impossible : un identifiant OCTGN est absent des données ArkhamDB.");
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
  for (const id of current.octgn_id.split(":")) {
    const entry = doc.createElement("card");
    entry.setAttribute("qty", "1"); entry.setAttribute("id", id); entry.textContent = current.name;
    investigatorSection.append(entry);
  }
  for (const [name, types] of [["Asset", ["asset"]], ["Event", ["event"]], ["Skill", ["skill"]], ["Weakness", ["treachery", "enemy"]], ["Other", []]]) {
    const entries = grouped(list.filter(card => types.length ? types.includes(card.type_code) :
      !["asset", "event", "skill", "treachery", "enemy"].includes(card.type_code)));
    if (!entries.length) continue;
    const target = section(name);
    for (const { card, count } of entries) {
      const entry = doc.createElement("card");
      entry.setAttribute("qty", count); entry.setAttribute("id", card.octgn_id); entry.textContent = card.name;
      target.append(entry);
    }
  }
  root.append(doc.createElement("notes"));
  return `<?xml version="1.0" encoding="utf-8"?>\n${new XMLSerializer().serializeToString(doc)}`;
}

async function importDeck() {
  const id = $("import-id").value.trim();
  if (!/^\d+$/.test(id)) { message("Saisissez un identifiant numérique.", true, "import-status"); return; }
  try {
    const response = await fetch(`https://fr.arkhamdb.com/api/public/${$("import-type").value}/${id}`);
    if (!response.ok) throw new Error(`Deck introuvable ou non public (HTTP ${response.status}).`);
    const data = await response.json();
    if (!data.slots || !data.investigator_code) throw new Error("Format de deck ArkhamDB invalide.");
    const investigator = investigators.find(card => card.code === data.investigator_code);
    if (!investigator) throw new Error("Investigateur absent des données ArkhamDB.");
    const loaded = [];
    for (const [code, amount] of Object.entries(data.slots)) {
      const card = cards.find(item => item.code === code);
      if (!card || !Number.isInteger(amount) || amount < 0 || amount > 50) throw new Error(`Carte ou quantité invalide : ${code}`);
      for (let i = 0; i < amount; i++) loaded.push(card);
    }
    if (data.taboo_id && !taboos.some(item => String(item.id) === String(data.taboo_id))) {
      throw new Error("La liste Tabou du deck importé est absente des données.");
    }
    $("investigator").value = investigator.code;
    $("taboo").value = data.taboo_id ? String(data.taboo_id) : "";
    refreshInvestigator();
    if (!supportsInvestigator(current)) throw new Error("Les règles de cet investigateur ne sont pas prises en charge.");
    const signatureCodes = new Set(Object.values(current.deck_requirements?.card || {}).flatMap(item => Object.values(item)));
    const isSpecial = card => card.subtype_code || signatureCodes.has(card.code) ||
      (current.code === "08010" && isDiscipline(card));
    imported = {
      name: data.name,
      original: data,
      deck: loaded.filter(card => !isSpecial(card)),
      special: loaded.filter(isSpecial),
    };
    const meta = data.meta ? (typeof data.meta === "string" ? JSON.parse(data.meta) : data.meta) : {};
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
  } catch (error) {
    imported = null;
    message(`Import impossible : ${error.message}`, true, "import-status");
  }
}

async function load() {
  try {
    validator = await import("./arkham-validator.js");
    await validator.initializeValidator();
    const responses = await Promise.all(["cards", "packs", "taboos"].map(path =>
      fetch(`https://fr.arkhamdb.com/api/public/${path}/`)));
    for (const response of responses) if (!response.ok) throw new Error(`ArkhamDB : erreur HTTP ${response.status}`);
    const [cardData, packData, tabooData] = await Promise.all(responses.map(response => response.json()));
    if (![cardData, packData, tabooData].every(Array.isArray)) throw new Error("Format de réponse ArkhamDB inattendu.");
    cards = cardData; packs = packData;
    taboos = tabooData.map(item => ({ ...item, changes: new Map(JSON.parse(item.cards).map(change => [change.code, change])) }));
    investigators = cards.filter(card => card.type_code === "investigator").sort((a, b) => a.name.localeCompare(b.name, "fr"));
    if (!investigators.length) throw new Error("Aucun investigateur trouvé dans les données ArkhamDB.");
    $("investigator").replaceChildren(...investigators.map(card =>
      option(card.code, `${card.name} — ${card.pack_name} (${card.code})`)));
    $("taboo").replaceChildren(option("", "Aucune"), ...taboos.map(item => option(item.id, item.date_start)));
    const firstSupported = investigators.find(supportsInvestigator);
    if (firstSupported) $("investigator").value = firstSupported.code;
    const relevantPacks = new Set(cards.filter(card => ["asset", "event", "skill"].includes(card.type_code)).map(card => card.pack_code));
    for (const pack of packs.filter(pack => relevantPacks.has(pack.code))) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox"; input.value = pack.code; input.checked = true;
      input.addEventListener("change", refreshPacks);
      label.append(input, document.createTextNode(pack.name)); $("packs").append(label);
    }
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
    refreshPacks(); refreshInvestigator(); updateStages();
    $("configuration").hidden = false;
    message("Données ArkhamDB et moteur Arkham.build chargés.");
  } catch (error) {
    message(`Impossible de charger les données : ${error.message}`, true);
  }
}

$("investigator").addEventListener("change", () => {
  if (imported && imported.deck.length) { imported = null; message("Import supprimé après changement d'investigateur.", false, "import-status"); }
  refreshInvestigator();
});
$("taboo").addEventListener("change", refreshInvestigator);
$("random-investigator").addEventListener("click", () => {
  const choices = investigators.filter(supportsInvestigator);
  if (!choices.length) { message("Aucun investigateur compatible disponible.", true); return; }
  imported = null; $("investigator").value = sample(choices, 1)[0].code; refreshInvestigator();
});
$("mode").addEventListener("change", updateStages);
$("operation").addEventListener("change", updateStages);
$("import").addEventListener("click", importDeck);
$("replacement").addEventListener("change", draw);
for (const [id, checked] of [["packs-all", true], ["packs-none", false]]) {
  $(id).addEventListener("click", () => {
    for (const input of $("packs").querySelectorAll("input")) input.checked = checked;
    refreshPacks();
  });
}
$("start").addEventListener("click", () => {
  try {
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
    $("draft-title").textContent = current.name;
    $("configuration").hidden = true; $("draft").hidden = false;
    prepareSpecials(); draw();
  } catch (error) { message(error.message, true); }
});
$("restart").addEventListener("click", () => {
  $("draft").hidden = true; $("configuration").hidden = false;
});
$("undo").addEventListener("click", () => {
  const previous = history.pop();
  if (!previous) { message("Aucun choix à annuler.", true, "draft-message"); return; }
  deck = previous.deck; removed = previous.removed; spent = previous.spent; freeSlots = previous.freeSlots;
  draw(false);
});
for (const [id, isOctgn] of [["export", false], ["export-octgn", true]]) {
  $(id).addEventListener("click", () => {
    try {
      const list = allCardsForExport();
      const { errors } = checkLegality();
      if (errors.length && !confirm(`Le deck est incomplet ou non conforme :\n${errors.join("\n")}\n\nExporter quand même ?`)) return;
      if (isOctgn) download(octgnExport(list), "deck-arkham.o8d", "application/xml;charset=utf-8");
      else download([current.name, "", ...grouped(list).map(({ card, count }) =>
        `${count} × ${card.name}${card.xp ? ` (${card.xp} XP)` : ""}`)].join("\n"), "deck-arkham.txt", "text/plain;charset=utf-8");
    } catch (error) { message(error.message, true, "draft-message"); }
  });
}
load();
