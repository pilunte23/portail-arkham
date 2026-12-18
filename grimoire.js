import { eligibleCards, newValidationViolations, revisedCoreImageFallback, sample, supportsInvestigator } from "./engine.js?v=20261216-10";
import { collectionKey, readCollection } from "./collection-store.js?v=20261216-7";
import { classicBooster, drawFromPool, finishGrimoireReveal, grimoireCardKey, grimoireStock, grimoireStatus, grimoireBaseCopies, grimoirePoolExport, grimoireStorageKey, readGrimoireProgress } from "./grimoire-rules.js?v=6";
import { createCardList } from "./card-list.js?v=1";

const $ = id => document.getElementById(id);
const storageKey = grimoireStorageKey;
const basePacks = new Set(["core", "rcore", "core_2026"]);
const classes = { guardian: "Gardien", seeker: "Chercheur", rogue: "Truand", mystic: "Mystique", survivor: "Survivant", neutral: "Neutre" };
const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
let cards = [], investigators = [], collection, validator;
let eligibility = new Map(), progress, unavailable = [], catalog = new Map(), baseCopies = new Map(), packCycles = new Map();
let baseInvestigators = new Set();
let revealTimer = null, revealImageTimer = null, revealGeneration = 0, audioContext;
let revealReady = null, revealSoundPlayed = false;
let eligibilityFailed = false;
let listSort = "name", listDescending = false;
const openListCards = new Set();

function message(text, error = false) {
  $("grimoire-message").textContent = text;
  $("grimoire-message").className = error ? "error" : "load-message";
}

function readProgress() {
  return readGrimoireProgress(localStorage.getItem(storageKey));
}

function saveProgress(data) {
  localStorage.setItem(storageKey, JSON.stringify(data));
  progress = data;
}

function investigatorIdentity(investigator) {
  return investigator.duplicate_of_code || investigator.code;
}

function isUnlocked(investigator) {
  const identity = investigatorIdentity(investigator);
  return baseInvestigators.has(identity) || progress.unlocked.includes(identity);
}

function selectionsFor(investigator) {
  let combinations = [{}];
  investigator.deck_options.forEach((rule, index) => {
    const choices = rule.faction_select || rule.option_select || rule.deck_size_select;
    if (!choices) return;
    combinations = combinations.flatMap(current => choices.map(choice => ({
      ...current, [index]: typeof choice === "object" ? choice.id : String(choice),
    })));
  });
  return combinations;
}

function validationSelections(investigator, selections) {
  return investigator.deck_options.flatMap((rule, index) => {
    const key = rule.deck_size_select ? "deck_size_selected" :
      rule.faction_select ? (rule.id || "faction_selected") :
      rule.option_select ? (rule.id || "option_selected") : null;
    return key ? [{ key, value: selections[index] }] : [];
  });
}

function validate(investigator, selections, slots) {
  const result = validator.validateArkhamDeck({
    investigator: investigator.code, slots, selections: validationSelections(investigator, selections),
    tabooId: null, packs: collection.packs, secondCore: collection.secondCore,
    eligibilityOnly: true,
  });
  return { structuredErrors: result.errors, collectionErrors: [] };
}

function stockFor(investigator, card, max) {
  return grimoireStock(investigator, card, max, progress.stocks, collection, catalog, baseCopies, progress.golden);
}

async function buildEligibility() {
  const packs = new Set(collection.packs);
  eligibility = new Map();
  unavailable = [];
  for (const [index, investigator] of investigators.entries()) {
    message(`Calcul des cartes éligibles : ${investigator.name} (${index + 1} / ${investigators.length})…`);
    if (!supportsInvestigator(investigator)) {
      unavailable.push(investigator.name);
      continue;
    }
    const limits = new Map();
    try {
      for (const selections of selectionsFor(investigator)) {
        const baseline = validate(investigator, selections, {});
        const candidates = eligibleCards(cards, investigator, packs, [], {
          selections, upgrade: true, remainingXP: Infinity, secondCore: collection.secondCore,
        });
        for (const [cardIndex, card] of candidates.entries()) {
          const maximum = card.deck_limit;
          if ((limits.get(card.code) || 0) >= maximum) continue;
          const full = validate(investigator, selections, { [card.code]: maximum });
          let legal = newValidationViolations(baseline, full).length ? 0 : maximum;
          if (!legal) {
            for (let count = 1; count < maximum; count++) {
              const result = validate(investigator, selections, { [card.code]: count });
              if (newValidationViolations(baseline, result).length) break;
              legal = count;
            }
          }
          if (legal > (limits.get(card.code) || 0)) limits.set(card.code, legal);
          if (cardIndex % 100 === 99) await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      const byIdentity = new Map();
      for (const [code, limit] of limits) {
        const key = grimoireCardKey(catalog.get(code), catalog);
        byIdentity.set(key, Math.max(byIdentity.get(key) || 0, limit));
      }
      for (const card of cards) {
        if (!packs.has(card.pack_code)) continue;
        const limit = byIdentity.get(grimoireCardKey(card, catalog));
        if (limit) limits.set(card.code, limit);
      }
      eligibility.set(investigator.code, limits);
    } catch (error) {
      eligibilityFailed = true;
      unavailable.push(`${investigator.name} (${error.message})`);
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

async function validatorVersion() {
  try {
    const response = await fetch("/arkham-data/v1/cache/version/fr");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return JSON.stringify(await response.json());
  } catch (error) {
    console.warn("Cache du Grimoire indisponible :", error);
    return null;
  }
}

async function eligibilityCacheKey(version) {
  if (!version || !window.crypto?.subtle) return null;
  try {
    const content = JSON.stringify({ schema: 2, version, collection, cards });
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  } catch (error) {
    console.warn("Calcul du cache du Grimoire impossible :", error);
    return null;
  }
}

function restoreEligibility(key) {
  if (!key) return false;
  try {
    const cached = JSON.parse(localStorage.getItem("portail-arkham-eligibility-v1"));
    if (!cached || cached.key !== key || !Array.isArray(cached.limits) || !Array.isArray(cached.unavailable) ||
        !cached.unavailable.every(item => typeof item === "string") ||
        !cached.limits.every(entry => Array.isArray(entry) && typeof entry[0] === "string" &&
          Array.isArray(entry[1]) && entry[1].every(limit => Array.isArray(limit) &&
            typeof limit[0] === "string" && Number.isSafeInteger(limit[1]) && limit[1] > 0))) return false;
    eligibility = new Map(cached.limits.map(([code, limits]) => [code, new Map(limits)]));
    unavailable = cached.unavailable;
    return true;
  } catch (error) {
    console.warn("Lecture du cache du Grimoire impossible :", error);
    return false;
  }
}

function cacheEligibility(key) {
  if (!key || eligibilityFailed) return;
  try {
    localStorage.setItem("portail-arkham-eligibility-v1", JSON.stringify({
      key, limits: [...eligibility].map(([code, limits]) => [code, [...limits]]), unavailable,
    }));
  } catch (error) {
    console.warn("Enregistrement du cache du Grimoire impossible :", error);
  }
}

function cardImage(card) {
  const image = document.createElement("img");
  image.loading = "lazy";
  image.alt = card.name;
  const original = grimoireCardKey(card, catalog);
  const fallback = original !== card.code ? original : revisedCoreImageFallback(card, cards);
  const codes = [...new Set([card.code, fallback].filter(Boolean))];
  const sources = [
    ...codes.map(code => `cartes/${encodeURIComponent(code)}.avif`),
    ...codes.map(code => `images-arkhamdb/${encodeURIComponent(code)}.png`),
  ];
  let index = 0;
  image.onerror = () => {
    if (!image.isConnected) return;
    if (++index < sources.length) {
      image.src = sources[index];
    } else {
      image.hidden = true;
      image.parentElement.classList.add("image-missing");
      const notice = document.createElement("span");
      notice.className = "image-unavailable";
      notice.textContent = "Illustration indisponible";
      image.parentElement.append(notice);
    }
  };
  image.src = sources[0];
  return image;
}

function cardSection(card, sort) {
  if (sort === "cycle") return packCycles.get(card.pack_code) || { label: card.pack_name || "Autres extensions", order: Infinity };
  if (sort === "faction") {
    const factions = [card.faction_code, card.faction2_code, card.faction3_code].filter(code => classes[code]);
    return { label: factions.length > 1 ? "Multiclasse" : classes[factions[0]] || "Sans classe" };
  }
  if (sort === "cost") return Number.isFinite(card.cost) && card.cost >= 0 ?
    { label: `Coût ${card.cost}`, order: card.cost } : { label: "Coût variable ou absent", order: Infinity };
  if (sort === "xp") return Number.isFinite(card.xp) ?
    { label: `${card.xp} XP`, order: card.xp } : { label: "Sans niveau", order: Infinity };
  const letter = card.name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/^[^A-Za-z0-9]+/, "").charAt(0).toUpperCase();
  return { label: /^[A-Z]$/.test(letter) ? letter : "#" };
}

function previewCard(card) {
  $("card-preview-title").textContent = card.name;
  const image = cardImage(card);
  image.loading = "eager";
  $("card-preview-image").classList.remove("image-missing");
  $("card-preview-image").replaceChildren(image);
  $("card-preview").showModal();
}

function render() {
  const previous = $("grimoire-investigator").value;
  const unlocked = investigators.filter(isUnlocked);
  $("grimoire-investigator").replaceChildren(new Option("Toute la collection", ""),
    ...unlocked.map(card => new Option(card.name, card.code)));
  if (unlocked.some(card => card.code === previous)) $("grimoire-investigator").value = previous;
  const lockedCount = investigators.length - unlocked.length;
  $("investigator-locks").textContent = `${lockedCount} investigateur${lockedCount > 1 ? "s" : ""} encore verrouillé${lockedCount > 1 ? "s" : ""}. Les investigateurs des boîtes de base et ceux ayant déjà reçu des cartes restent accessibles.`;
  $("grimoire-export-status").textContent = "";
  $("grimoire-export-status").className = "";
  const id = $("grimoire-investigator").value;
  $("grimoire-export-pool").disabled = !id || !eligibility.has(id);
  const arkhamBuildLink = $("grimoire-open-arkham-build");
  arkhamBuildLink.hidden = !id;
  if (id) arkhamBuildLink.href = `https://arkham.build/deck/create/${encodeURIComponent(id)}`;
  const investigator = investigators.find(item => item.code === id);
  const selected = eligibility.get(id);
  const sort = $("grimoire-sort").value;
  const query = $("grimoire-search").value.trim().toLocaleLowerCase("fr");
  $("pool-context").textContent = !id ? "Choisissez d'abord un investigateur disponible." :
    !selected ? "Les règles de cet investigateur ne peuvent pas encore être calculées." : `Pool disponible pour ${investigator.name}.`;
  $("booster-context").textContent = progress.pending ? "Terminez d'abord la révélation en cours." :
    !id ? "Choisissez d'abord un investigateur disponible ci-dessus." :
    !selected ? "Les règles de cet investigateur ne peuvent pas encore être calculées." : `Récompenses pour ${investigator.name}.`;
  $("super-booster-context").textContent = progress.pending ? "Terminez d'abord la révélation en cours." :
    !investigators.length ? "Ajoutez d'abord des extensions dans Ma collection." :
    lockedCount ? `${lockedCount} investigateur${lockedCount > 1 ? "s" : ""} à découvrir.` :
      "Tous les investigateurs sont débloqués : place aux cartes dorées.";
  $("grimoire-investigators").hidden = Boolean(id);
  const visibleInvestigators = id ? [] : cards.filter(card => card.type_code === "investigator" &&
    collection.packs.includes(card.pack_code) && !card.hidden && card.name?.toLocaleLowerCase("fr").includes(query) &&
    (!$("grimoire-owned").checked || isUnlocked(card))).sort((a, b) =>
    Number(isUnlocked(b)) - Number(isUnlocked(a)) || collator.compare(a.name, b.name));
  const investigatorByIdentity = new Map(investigators.map(card => [investigatorIdentity(card), card]));
  $("investigator-cards").replaceChildren(...visibleInvestigators.map(card => {
    const available = isUnlocked(card);
    const tile = document.createElement("article");
    tile.className = `grimoire-card investigator-card${available ? "" : " locked"}`;
    const frame = document.createElement("div");
    frame.className = "grimoire-card-image";
    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "card-preview-trigger";
    preview.setAttribute("aria-label", `Agrandir ${card.name}, ${available ? "disponible" : "verrouillé"}`);
    preview.append(cardImage(card));
    preview.addEventListener("click", () => previewCard(card));
    frame.append(preview);
    if (!available) {
      const chains = document.createElement("span");
      chains.className = "investigator-chains";
      chains.setAttribute("aria-hidden", "true");
      const lock = document.createElement("span");
      lock.className = "investigator-lock";
      lock.textContent = "🔒";
      chains.append(lock);
      frame.append(chains);
    }
    const name = document.createElement("strong");
    name.textContent = card.name;
    const state = document.createElement("small");
    state.textContent = available ? "Disponible" : "Verrouillé · super booster";
    tile.append(frame, name, state);
    if (available) {
      const choose = document.createElement("button");
      choose.type = "button";
      choose.className = "investigator-choose";
      choose.textContent = "Choisir";
      choose.setAttribute("aria-label", `Choisir ${card.name}`);
      choose.addEventListener("click", () => {
        $("grimoire-investigator").value = investigatorByIdentity.get(investigatorIdentity(card)).code;
        render();
        $("grimoire-investigator").focus();
      });
      tile.append(choose);
    }
    return tile;
  }));
  const statusByCode = new Map();
  const statusFor = card => {
    if (!statusByCode.has(card.code)) statusByCode.set(card.code,
      grimoireStatus(card, investigator, investigators, eligibility, progress.stocks, collection, unavailable.length > 0, catalog, baseCopies, progress.golden));
    return statusByCode.get(card.code);
  };
  const visible = cards.filter(card => card.type_code !== "investigator" && collection.packs.includes(card.pack_code) &&
    !card.hidden && card.name?.toLocaleLowerCase("fr").includes(query) &&
    (!investigator || selected?.has(card.code)) && (!$("grimoire-owned").checked || statusFor(card).owned));
  visible.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.code, b.code));
  const sections = new Map();
  for (const card of visible) {
    const section = cardSection(card, sort);
    if (!sections.has(section.label)) sections.set(section.label, { ...section, cards: [] });
    sections.get(section.label).cards.push(card);
  }
  const renderCard = card => {
    const tile = document.createElement("article");
    tile.className = "grimoire-card";
    const status = statusFor(card);
    if (!status.owned) tile.classList.add("locked");
    if (status.halo) tile.classList.add(status.halo);
    const frame = document.createElement("div");
    frame.className = "grimoire-card-image";
    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "card-preview-trigger";
    preview.setAttribute("aria-label", `Agrandir ${card.name}`);
    preview.append(cardImage(card));
    preview.addEventListener("click", () => previewCard(card));
    frame.append(preview);
    const name = document.createElement("strong");
    name.textContent = card.name;
    const detail = document.createElement("small");
    detail.textContent = investigator ? `${status.owned} / ${status.max} exemplaire(s)` :
      card.pack_name || card.pack_code;
    tile.append(frame, name, detail);
    return tile;
  };
  const nodes = [...sections.values()].sort((a, b) => {
    if (a.order !== undefined || b.order !== undefined) {
      if (a.order !== b.order) return a.order < b.order ? -1 : 1;
    }
    return collator.compare(a.label, b.label);
  }).map(section => {
    const container = document.createElement("section");
    container.className = "grimoire-section";
    const heading = document.createElement("h2");
    heading.textContent = `${section.label} · ${section.cards.length}`;
    if ($("grimoire-view").value === "list") {
      container.append(heading, createCardList({
        entries: section.cards.map(card => ({ card, status: statusFor(card) })),
        field: listSort, descending: listDescending, openCards: openListCards, makeImage: cardImage, onPreview: previewCard,
        onSort: (field, button) => {
          const index = [...$("grimoire-cards").children].indexOf(button.closest(".grimoire-section"));
          listDescending = listSort === field ? !listDescending : false;
          listSort = field;
          render();
          $("grimoire-cards").children[index]?.querySelector(`[data-sort="${field}"]`)?.focus({ preventScroll: true });
        },
      }));
    } else {
      const grid = document.createElement("div");
      grid.className = "grimoire-grid";
      grid.append(...section.cards.map(renderCard));
      container.append(heading, grid);
    }
    return container;
  });
  $("grimoire-cards").replaceChildren(...nodes);
  $("booster-open").disabled = !investigator || !selected || Boolean(progress.pending);
  $("super-booster").disabled = Boolean(progress.pending) || !investigators.length;
}

function cardPool(investigator) {
  const limits = eligibility.get(investigator.code);
  if (!limits) throw new Error("Les règles de cet investigateur ne peuvent pas encore être calculées.");
  const poolByIdentity = new Map();
  for (const card of cards) {
    if (limits.has(card.code) && Number.isFinite(card.xp)) {
      const key = grimoireCardKey(card, catalog);
      const remaining = limits.get(card.code) - stockFor(investigator, card, limits.get(card.code));
      if (remaining > 0 && !poolByIdentity.has(key)) poolByIdentity.set(key, { card, remaining });
    }
  }
  return [...poolByIdentity.values()];
}

function addCards(data, investigator, drawn) {
  const identity = investigatorIdentity(investigator);
  data.stocks[identity] ||= {};
  for (const card of drawn) {
    const key = grimoireCardKey(card, catalog);
    data.stocks[identity][key] = (data.stocks[identity][key] || 0) + 1;
  }
}

function goldenCards(data) {
  if (unavailable.length) throw new Error("Les règles de certains investigateurs sont inconnues : impossible de garantir le halo doré.");
  const choices = new Map();
  for (const card of cards) {
    if (!collection.packs.includes(card.pack_code)) continue;
    const key = grimoireCardKey(card, catalog);
    if (choices.has(key)) continue;
    const eligible = investigators.filter(item => eligibility.get(item.code)?.has(card.code));
    if (eligible.length && eligible.some(item => stockFor(item, card, eligibility.get(item.code).get(card.code)) < eligibility.get(item.code).get(card.code))) {
      choices.set(key, card);
    }
  }
  const drawn = sample([...choices.values()], 15);
  if (!drawn.length) throw new Error("Toutes les cartes éligibles sont déjà dorées.");
  for (const card of drawn) data.golden.push(grimoireCardKey(card, catalog));
  return drawn;
}

async function withProgressLock(action) {
  if (navigator.locks) return navigator.locks.request(storageKey, action);
  return action();
}

async function openBooster(kind, investigatorCode) {
  await withProgressLock(() => {
    progress = readProgress();
    if (progress.pending) throw new Error("Terminez d'abord la révélation en cours.");
    const next = structuredClone(progress);
    let drawn, summary, reward, recipient, goldenReward = false;
    if (kind === "classic") {
      const investigator = investigators.find(item => item.code === investigatorCode && isUnlocked(item));
      if (!investigator) throw new Error("Choisissez un investigateur débloqué.");
      recipient = investigator.code;
      const result = classicBooster(cardPool(investigator));
      drawn = result.cards;
      if (!drawn.length) throw new Error("Aucune carte éligible ne reste à débloquer pour cet investigateur.");
      addCards(next, investigator, drawn);
      summary = `${drawn.length} carte${drawn.length > 1 ? "s" : ""} pour ${investigator.name}, dont ${result.xpCount} avec XP` +
        (drawn.length < 8 || result.xpCount === 0 ? " : composition incomplète faute de cartes disponibles." : ".");
    } else {
      const locked = investigators.filter(item => !isUnlocked(item));
      if (locked.length) {
        const candidates = locked.filter(item => eligibility.has(item.code)).map(item => {
          const pool = cardPool(item).filter(entry => entry.card.xp === 0);
          return { investigator: item, pool, count: pool.reduce((sum, entry) => sum + entry.remaining, 0) };
        });
        if (!candidates.length) throw new Error("Les règles des investigateurs encore verrouillés ne peuvent pas être calculées.");
        const full = candidates.filter(item => item.count >= 30);
        const nonempty = candidates.filter(item => item.count > 0);
        const choice = sample(full.length ? full : nonempty.length ? nonempty : candidates, 1)[0];
        drawn = drawFromPool(choice.pool, 30);
        reward = choice.investigator;
        recipient = reward.code;
        addCards(next, reward, drawn);
        summary = `${drawn.length} carte${drawn.length > 1 ? "s" : ""} sans XP pour un investigateur mystère` +
          (drawn.length < 30 ? " : contenu réduit faute de cartes disponibles." : ".");
      } else {
        drawn = goldenCards(next);
        goldenReward = true;
        summary = `${drawn.length} carte${drawn.length > 1 ? "s" : ""} dorée${drawn.length > 1 ? "s" : ""} pour tous les investigateurs éligibles` +
          (drawn.length < 15 ? " : contenu réduit faute de cartes disponibles." : ".");
      }
    }
    const steps = drawn.map(card => ({ type: "card", code: card.code, golden: goldenReward }));
    if (reward) steps.push({ type: "mystery" }, { type: "investigator", code: reward.code });
    next.pending = { id: `${Date.now()}-${Math.random()}`, index: 0, steps, summary, ...(recipient ? { recipient } : {}) };
    saveProgress(next);
  });
  render();
  startReveal();
}

function soundError(error) {
  $("reveal-audio-error").textContent = `Son indisponible : ${error.message}`;
  $("reveal-audio-error").hidden = false;
}

function prepareSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) {
    soundError(new Error("ce navigateur ne prend pas en charge l'audio."));
    return Promise.resolve();
  }
  try {
    audioContext ||= new Audio();
    let timeout;
    const resumed = audioContext.resume().then(() => {
      if (audioContext.state === "running") {
        $("reveal-audio-error").hidden = true;
        playReadySound();
      }
      else soundError(new Error("cliquez dans la fenêtre pour activer le son."));
    });
    const blocked = new Promise(resolve => {
      timeout = setTimeout(() => {
        soundError(new Error("cliquez dans la fenêtre pour activer le son."));
        resolve();
      }, 1500);
    });
    return Promise.race([resumed, blocked]).catch(soundError).finally(() => clearTimeout(timeout));
  } catch (error) {
    soundError(error);
    return Promise.resolve();
  }
}

function playRevealSound(mystery, xp) {
  if (!audioContext || audioContext.state !== "running") return;
  try {
    const now = audioContext.currentTime;
    const master = audioContext.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.9, now + 0.2);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 2.7);
    master.connect(audioContext.destination);
    const echo = audioContext.createDelay();
    echo.delayTime.value = 0.28;
    const feedback = audioContext.createGain();
    feedback.gain.value = 0.25;
    echo.connect(feedback);
    feedback.connect(echo);
    echo.connect(master);
    const voices = xp ? [[130.81, "sine", 0.065], [164.81, "triangle", 0.03], [196, "sine", 0.025]] :
      mystery ? [[49, "sine", 0.08], [110, "triangle", 0.025], [164.81, "sine", 0.018]] :
      [[55, "sine", 0.08], [130.81, "triangle", 0.025], [196, "sine", 0.018]];
    for (const [frequency, type, volume] of voices) {
      const tone = audioContext.createOscillator();
      const gain = audioContext.createGain();
      tone.type = type;
      tone.frequency.setValueAtTime(frequency, now);
      tone.frequency.exponentialRampToValueAtTime(frequency * 1.17, now + 2);
      gain.gain.value = volume;
      tone.connect(gain);
      gain.connect(master);
      gain.connect(echo);
      tone.start(now);
      tone.stop(now + 2.7);
    }
    const chimes = xp ? [392, 523.25, 659.25, 783.99, 1046.5] :
      mystery ? [392, 466.16, 587.33, 783.99] : [523.25, 622.25, 783.99, 1046.5];
    chimes.forEach((frequency, index) => {
      const tone = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = now + 0.08 + index * 0.16;
      tone.type = "sine";
      tone.frequency.setValueAtTime(frequency * 0.985, start);
      tone.frequency.exponentialRampToValueAtTime(frequency, start + 0.12);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.13, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
      tone.connect(gain);
      gain.connect(master);
      gain.connect(echo);
      tone.start(start);
      tone.stop(now + 2.7);
      const shimmer = audioContext.createOscillator();
      const shimmerGain = audioContext.createGain();
      shimmer.type = "sine";
      shimmer.frequency.value = frequency * 2.01;
      shimmerGain.gain.setValueAtTime(0.0001, start);
      shimmerGain.gain.exponentialRampToValueAtTime(0.045, start + 0.02);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.8);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(master);
      shimmerGain.connect(echo);
      shimmer.start(start);
      shimmer.stop(start + 0.8);
    });
    const noise = audioContext.createBuffer(1, Math.ceil(audioContext.sampleRate * 2.7), audioContext.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const wind = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const windGain = audioContext.createGain();
    wind.buffer = noise;
    filter.type = "bandpass";
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(1000, now + 2);
    windGain.gain.value = 0.05;
    wind.connect(filter);
    filter.connect(windGain);
    windGain.connect(master);
    windGain.connect(echo);
    wind.start(now);
    wind.stop(now + 2.7);
    wind.onended = () => {
      wind.disconnect();
      filter.disconnect();
      windGain.disconnect();
      echo.disconnect();
      feedback.disconnect();
      master.disconnect();
    };
  } catch (error) {
    soundError(error);
  }
}

function clearRevealTimer() {
  clearTimeout(revealTimer);
  clearTimeout(revealImageTimer);
  revealTimer = null;
  revealImageTimer = null;
  revealGeneration++;
  revealReady = null;
  revealSoundPlayed = false;
}

function playReadySound() {
  if (!revealReady || revealSoundPlayed || !audioContext || audioContext.state !== "running") return;
  revealSoundPlayed = true;
  playRevealSound(revealReady.mystery, revealReady.xp);
}

function isGoldenReward(step, card) {
  return step.type === "card" &&
    (step.golden === true || (step.golden === undefined && card && progress.golden.includes(grimoireCardKey(card, catalog))));
}

function showRevealStep() {
  clearRevealTimer();
  const pending = progress.pending;
  if (!pending) return;
  const step = pending.steps[pending.index];
  const target = $("reveal-card");
  target.replaceChildren();
  target.className = "reveal-card waiting";
  // Commit removal of the preceding animation even when the next image is cached.
  void target.offsetWidth;
  $("reveal-dialog").classList.remove("is-xp");
  $("reveal-count").textContent = `Révélation ${pending.index + 1} / ${pending.steps.length}`;
  $("reveal-error").hidden = true;
  let image;
  if (step.type === "mystery") {
    target.classList.add("mystery");
    target.textContent = "Quel investigateur franchira le portail ?";
  } else {
    const card = catalog.get(step.code);
    const golden = isGoldenReward(step, card);
    if (golden) target.classList.add("gold");
    if (card) {
      image = cardImage(card);
      image.loading = "eager";
      target.append(image);
      const name = document.createElement("strong");
      name.textContent = card.name;
      target.append(name);
      if (step.type === "card" && card.xp > 0) {
        target.classList.add("xp");
        const label = document.createElement("span");
        label.className = "reveal-xp-label";
        label.textContent = `✦ ${card.xp} XP ✦`;
        target.append(label);
      }
    } else {
      target.textContent = `Image et nom indisponibles pour la carte ${step.code}.`;
    }
    if (golden) {
      const label = document.createElement("span");
      label.className = "reveal-gold-label";
      label.textContent = "✦ Carte dorée ✦";
      target.append(label);
    }
  }
  const generation = revealGeneration;
  let scheduled = false;
  const ready = () => {
    if (scheduled || generation !== revealGeneration || !$("reveal-dialog").open) return;
    scheduled = true;
    clearTimeout(revealImageTimer);
    target.classList.remove("waiting");
    target.classList.add("entering");
    const xp = target.classList.contains("xp");
    $("reveal-dialog").classList.toggle("is-xp", xp);
    revealReady = { mystery: step.type === "mystery", xp };
    if (!audioContext || audioContext.state !== "running") soundError(new Error("cliquez dans la fenêtre pour activer le son."));
    playReadySound();
    revealTimer = setTimeout(() => {
      advanceReveal().catch(error => {
        clearRevealTimer();
        $("reveal-error").textContent = `Révélation interrompue : ${error.message} Rechargez la page pour réessayer.`;
        $("reveal-error").hidden = false;
      });
    }, 3000);
  };
  if (image && !image.complete) {
    image.addEventListener("load", ready, { once: true });
    image.addEventListener("error", () => { if (image.hidden) ready(); });
  } else if (image && image.complete && !image.naturalWidth && !image.hidden) {
    image.addEventListener("load", ready, { once: true });
    image.addEventListener("error", () => { if (image.hidden) ready(); });
  } else {
    ready();
  }
  if (image && !scheduled) {
    revealImageTimer = setTimeout(() => {
      if (generation !== revealGeneration) return;
      image.hidden = true;
      const notice = document.createElement("span");
      notice.textContent = "Image indisponible ou trop longue à charger.";
      target.append(notice);
      ready();
    }, 10000);
  }
}

function showSummary() {
  clearRevealTimer();
  const pending = progress.pending;
  const dialog = $("reveal-dialog");
  dialog.classList.add("is-summary");
  dialog.classList.remove("is-xp");
  dialog.setAttribute("aria-labelledby", "summary-title");
  $("reveal-header").hidden = true;
  $("reveal-count").hidden = true;
  $("reveal-stage").hidden = true;
  $("reveal-skip").hidden = true;
  $("reveal-audio-error").hidden = true;
  $("reveal-error").hidden = true;
  $("reveal-summary").hidden = false;

  const steps = pending.steps.filter(step => step.type === "card");
  const xpCount = steps.filter(step => catalog.get(step.code)?.xp > 0).length;
  const goldCount = steps.filter(step => isGoldenReward(step, catalog.get(step.code))).length;
  $("summary-description").textContent = `${steps.length} carte${steps.length > 1 ? "s" : ""} révélée${steps.length > 1 ? "s" : ""}` +
    ` · ${xpCount} avec XP` + (goldCount ? ` · ${goldCount} dorée${goldCount > 1 ? "s" : ""}` : "");
  const recipientCode = pending.recipient || pending.steps.find(step => step.type === "investigator")?.code;
  const recipient = catalog.get(recipientCode);
  const recipientArea = $("summary-investigator");
  recipientArea.replaceChildren();
  if (recipient) {
    const panel = document.createElement("div");
    panel.className = "summary-investigator";
    const label = document.createElement("span");
    label.textContent = pending.steps.some(step => step.type === "investigator") ? "Investigateur débloqué" : "Pour l'investigateur";
    const name = document.createElement("strong");
    name.textContent = recipient.name;
    panel.append(label, name);
    if (pending.steps.some(step => step.type === "investigator")) panel.append(cardImage(recipient));
    recipientArea.append(panel);
  }
  const grouped = new Map();
  for (const step of steps) {
    const card = catalog.get(step.code);
    const golden = Boolean(isGoldenReward(step, card));
    const key = `${step.code}:${golden}`;
    if (!grouped.has(key)) grouped.set(key, { card, code: step.code, golden, count: 0 });
    grouped.get(key).count++;
  }
  const nodes = [...grouped.values()].map(({ card, code, golden, count }) => {
    const tile = document.createElement("article");
    tile.className = `summary-card${golden ? " gold" : ""}`;
    const frame = document.createElement("div");
    frame.className = "grimoire-card-image";
    if (card) frame.append(cardImage(card));
    else {
      frame.classList.add("image-missing");
      frame.textContent = "Illustration indisponible";
    }
    const name = document.createElement("strong");
    name.textContent = card?.name || `Carte ${code} indisponible`;
    const detail = document.createElement("small");
    detail.textContent = [`${count} exemplaire${count > 1 ? "s" : ""}`,
      card?.xp > 0 ? `${card.xp} XP` : null, golden ? "Carte dorée" : null].filter(Boolean).join(" · ");
    tile.append(frame, name, detail);
    return tile;
  });
  $("summary-cards").replaceChildren(...nodes);
  $("summary-close").focus();
}

async function advanceReveal() {
  const current = progress.pending;
  if (!current) return;
  const advanced = await withProgressLock(() => {
    if (!$("reveal-dialog").open) return false;
    const latest = readProgress();
    if (!latest.pending || latest.pending.id !== current.id || latest.pending.index !== current.index) {
      throw new Error("Cette révélation a changé dans un autre onglet. Fermez puis rechargez le Grimoire.");
    }
    if (latest.pending.index + 1 >= latest.pending.steps.length) {
      latest.pending.complete = true;
    } else {
      latest.pending.index++;
      const step = latest.pending.steps[latest.pending.index];
      if (step.type === "investigator") {
        const card = catalog.get(step.code);
        if (!card) throw new Error(`Investigateur absent des données : ${step.code}.`);
        const identity = investigatorIdentity(card);
        if (!latest.unlocked.includes(identity)) latest.unlocked.push(identity);
      }
    }
    saveProgress(latest);
    return true;
  });
  if (!advanced) return;
  if (progress.pending.complete) showSummary();
  else showRevealStep();
}

function startReveal() {
  if (!progress.pending) return;
  const dialog = $("reveal-dialog");
  if (!dialog.open) dialog.showModal();
  render();
  if (progress.pending.complete) {
    showSummary();
  } else {
    dialog.classList.remove("is-summary");
    dialog.setAttribute("aria-labelledby", "reveal-title");
    $("reveal-header").hidden = false;
    $("reveal-count").hidden = false;
    $("reveal-stage").hidden = false;
    $("reveal-skip").hidden = false;
    $("reveal-summary").hidden = true;
    showRevealStep();
  }
}

async function skipReveal() {
  const current = progress.pending;
  if (!current) throw new Error("La révélation n'est plus disponible.");
  clearRevealTimer();
  await withProgressLock(() => {
    const latest = readProgress();
    if (!$("reveal-dialog").open || !latest.pending || latest.pending.id !== current.id ||
        latest.pending.index !== progress.pending?.index || latest.pending.complete) {
      throw new Error("Cette révélation a changé dans un autre onglet. Rechargez le Grimoire.");
    }
    finishGrimoireReveal(latest, catalog);
    saveProgress(latest);
  });
  showSummary();
}

async function closeSummary() {
  const current = progress.pending;
  await withProgressLock(() => {
    const latest = readProgress();
    if (!current || latest.pending?.id !== current.id || !latest.pending.complete) {
      throw new Error("Cette révélation a changé dans un autre onglet. Rechargez le Grimoire.");
    }
    latest.pending = null;
    saveProgress(latest);
  });
  $("reveal-dialog").close();
  render();
  message("Récompenses enregistrées dans ce navigateur.");
}

async function load() {
  try {
    const versionBefore = validatorVersion();
    const validatorReady = import("./arkham-validator.js?v=20261218-2").then(async module => {
      await module.initializeValidator();
      return module;
    });
    const cardsReady = fetch("https://fr.arkhamdb.com/api/public/cards/").then(async response => {
      if (!response.ok) throw new Error(`ArkhamDB : erreur HTTP ${response.status}`);
      return response.json();
    });
    [collection, validator, cards] = await Promise.all([readCollection(), validatorReady, cardsReady]);
    progress = readProgress();
    packCycles = new Map(validator.collectionGroups().flatMap((cycle, order) =>
      cycle.packs.map(pack => [pack.code, { label: cycle.name, order }])));
    if (!Array.isArray(cards)) throw new Error("Format des cartes ArkhamDB inattendu.");
    catalog = new Map(cards.map(card => [card.code, card]));
    baseCopies = grimoireBaseCopies(cards, catalog, collection);
    const investigatorCards = cards.filter(card => card.type_code === "investigator" &&
      collection.packs.includes(card.pack_code) && !card.hidden);
    baseInvestigators = new Set(investigatorCards.filter(card => basePacks.has(card.pack_code)).map(investigatorIdentity));
    const uniqueInvestigators = new Map();
    for (const card of investigatorCards) {
      const identity = card.duplicate_of_code || card.code;
      if (!uniqueInvestigators.has(identity) || card.code === identity) uniqueInvestigators.set(identity, card);
    }
    investigators = [...uniqueInvestigators.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
    message("Calcul des cartes éligibles par investigateur…");
    const [before, after] = await Promise.all([versionBefore, validatorVersion()]);
    const key = await eligibilityCacheKey(before && before === after ? after : null);
    if (!restoreEligibility(key)) {
      await buildEligibility();
      cacheEligibility(key);
    }
    $("grimoire-content").hidden = false;
    message(unavailable.length ?
      `Certains investigateurs ne peuvent pas encore être calculés : ${unavailable.join(", ")}. Le halo doré est désactivé tant que leur éligibilité reste inconnue.` :
      collection.packs.length ? "" :
      "Votre collection est vide. Sélectionnez d'abord vos extensions.");
    render();
    if (progress.pending) {
      startReveal();
      if (!progress.pending.complete) soundError(new Error("cliquez dans la fenêtre pour activer le son après rechargement."));
    }
  } catch (error) {
    message(`Impossible de charger le Grimoire : ${error.message}`, true);
  }
}

$("grimoire-investigator").addEventListener("change", render);
$("grimoire-export-pool").addEventListener("click", () => {
  try {
    const investigator = investigators.find(item => item.code === $("grimoire-investigator").value);
    if (!investigator) throw new Error("Choisissez un investigateur pour préparer son pool.");
    const result = grimoirePoolExport(investigator, cards, eligibility, progress.stocks, collection, catalog, baseCopies, progress.golden);
    const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `pool-arkham-build-${investigator.code}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("grimoire-export-status").className = "";
    $("grimoire-export-status").textContent =
      `${result.cardCount} cartes (${result.copyCount} exemplaires) exportées. Sur Arkham.build, importez le CSV dans « Réglages du pool de cartes » → « Scellé ».`;
  } catch (error) {
    $("grimoire-export-status").textContent = error.message;
    $("grimoire-export-status").className = "error";
  }
});
$("grimoire-search").addEventListener("input", render);
$("grimoire-sort").addEventListener("change", render);
$("grimoire-view").addEventListener("change", render);
$("card-preview-close").addEventListener("click", () => $("card-preview").close());
$("grimoire-owned").addEventListener("change", render);
$("grimoire-size").addEventListener("input", event => {
  const value = Number(event.currentTarget.value);
  $("grimoire-cards").style.setProperty("--card-size", `${value}px`);
  $("investigator-cards").style.setProperty("--card-size", `${value}px`);
  $("grimoire-size-value").value = `${value} px`;
});
for (const [id, kind] of [["booster-open", "classic"], ["super-booster", "super"]]) {
  $(id).addEventListener("click", async () => {
    const investigatorCode = $("grimoire-investigator").value;
    $("booster-open").disabled = true;
    $("super-booster").disabled = true;
    const sound = prepareSound();
    try { await sound; await openBooster(kind, investigatorCode); }
    catch (error) { message(error.message, true); }
    finally { render(); }
  });
}
$("reveal-dialog").addEventListener("pointerdown", () => {
  if (!audioContext || audioContext.state !== "running") prepareSound();
});
$("reveal-dialog").addEventListener("keydown", event => {
  if (event.key !== "Escape" && (!audioContext || audioContext.state !== "running")) prepareSound();
});
$("reveal-dialog").addEventListener("cancel", event => {
  event.preventDefault();
  if (progress.pending?.complete) {
    closeSummary().catch(error => {
      $("reveal-error").textContent = error.message;
      $("reveal-error").hidden = false;
    });
    return;
  }
  clearRevealTimer();
  $("reveal-dialog").close();
  render();
  if (progress.pending) message("Révélation interrompue : rechargez la page pour la reprendre.");
});
$("reveal-skip").addEventListener("click", async () => {
  $("reveal-skip").disabled = true;
  try { await skipReveal(); }
  catch (error) {
    $("reveal-error").textContent = `Impossible d'afficher le récapitulatif : ${error.message} Rechargez la page pour reprendre la révélation.`;
    $("reveal-error").hidden = false;
  } finally { $("reveal-skip").disabled = false; }
});
$("summary-close").addEventListener("click", () => {
  closeSummary().catch(error => {
    $("reveal-error").textContent = error.message;
    $("reveal-error").hidden = false;
  });
});
window.addEventListener("storage", event => {
  if (event.key === collectionKey || event.key === null) location.reload();
  else if (event.key === storageKey) {
    try {
      const previous = progress?.pending;
      const latest = readProgress();
      if ($("reveal-dialog").open &&
          (previous?.id !== latest.pending?.id || previous?.index !== latest.pending?.index ||
            previous?.complete !== latest.pending?.complete)) {
        clearRevealTimer();
        $("reveal-dialog").close();
        message("La révélation a changé dans un autre onglet. Rechargez cette page pour la reprendre si nécessaire.", true);
      }
      progress = latest;
      render();
    }
    catch (error) { message(error.message, true); }
  }
});
load();
