const basePacks = new Set(["core", "rcore", "core_2026"]);
export const grimoireStorageKey = "portail-arkham-grimoire-v1";

export function readGrimoireProgress(saved) {
  if (saved === null) return { version: 2, stocks: {}, unlocked: [], golden: [], pending: null };
  const raw = JSON.parse(saved);
  const data = raw?.version === 2 ? { ...raw, golden: raw.golden === undefined ? [] : raw.golden } :
    { version: 2, stocks: raw, unlocked: Object.keys(raw || {}), golden: [], pending: null };
  if (!data.stocks || typeof data.stocks !== "object" || Array.isArray(data.stocks) ||
      Object.values(data.stocks).some(stock => !stock || typeof stock !== "object" || Array.isArray(stock) ||
        Object.values(stock).some(count => !Number.isSafeInteger(count) || count < 0))) {
    throw new Error("La progression du Grimoire enregistrée dans ce navigateur est invalide.");
  }
  if (!Array.isArray(data.unlocked) || !data.unlocked.every(code => typeof code === "string") ||
      !Array.isArray(data.golden) || !data.golden.every(code => typeof code === "string") ||
      (data.pending !== null && (!data.pending || typeof data.pending.id !== "string" ||
        typeof data.pending.summary !== "string" || !Array.isArray(data.pending.steps) ||
        !Number.isSafeInteger(data.pending.index) || data.pending.index < 0 ||
        data.pending.index >= data.pending.steps.length ||
        (data.pending.complete !== undefined && typeof data.pending.complete !== "boolean") ||
        (data.pending.complete && data.pending.index !== data.pending.steps.length - 1) ||
        (data.pending.recipient !== undefined && typeof data.pending.recipient !== "string") ||
        data.pending.steps.some(step => !step || !["card", "investigator", "mystery"].includes(step.type) ||
          (step.type !== "mystery" && typeof step.code !== "string") ||
          (step.golden !== undefined && typeof step.golden !== "boolean"))))) {
    throw new Error("La révélation ou les investigateurs enregistrés sont invalides.");
  }
  return data;
}

export function finishGrimoireReveal(data, catalog) {
  const pending = data.pending;
  if (!pending || pending.complete) throw new Error("La révélation n'est plus disponible.");
  const step = pending.steps.find(item => item.type === "investigator");
  if (step) {
    const card = catalog.get(step.code);
    if (!card) throw new Error(`Investigateur absent des données : ${step.code}.`);
    const identity = card.duplicate_of_code || card.code;
    if (!data.unlocked.includes(identity)) data.unlocked.push(identity);
  }
  pending.index = pending.steps.length - 1;
  pending.complete = true;
}

export function grimoireBaseCopies(cards, catalog, collection) {
  const copies = new Map();
  for (const card of cards) {
    if (!collection.packs.includes(card.pack_code) || !basePacks.has(card.pack_code)) continue;
    const key = grimoireCardKey(card, catalog);
    const count = (card.quantity || 0) * (card.pack_code === "core" && collection.secondCore ? 2 : 1);
    copies.set(key, (copies.get(key) || 0) + count);
  }
  return copies;
}

export function grimoireCardKey(card, catalog) {
  const original = catalog.get(card.duplicate_of_code);
  return original && original.type_code === card.type_code && original.xp === card.xp ? original.code : card.code;
}

export function grimoireStock(investigator, card, max, progress, collection, catalog = new Map(), baseCopies = null, golden = []) {
  const key = grimoireCardKey(card, catalog);
  if (golden.includes(key)) return max;
  const base = baseCopies ? (baseCopies.get(key) || 0) : basePacks.has(card.pack_code) ?
    (card.quantity || 0) * (card.pack_code === "core" && collection.secondCore ? 2 : 1) : 0;
  const identity = investigator.duplicate_of_code || investigator.code;
  return Math.min(max, base + (progress[identity]?.[key] || 0));
}

export function grimoirePoolExport(investigator, cards, eligibility, progress, collection, catalog = new Map(), baseCopies = null, golden = []) {
  const limits = eligibility.get(investigator.code);
  if (!limits) throw new Error("Les règles de cet investigateur ne peuvent pas encore être calculées.");
  const entries = new Map();
  for (const card of cards) {
    if (!collection.packs.includes(card.pack_code) || !limits.has(card.code) || !Number.isFinite(card.xp)) continue;
    const key = grimoireCardKey(card, catalog);
    if (entries.has(key)) continue;
    const quantity = grimoireStock(investigator, card, limits.get(card.code), progress, collection, catalog, baseCopies, golden);
    if (quantity > 0) entries.set(key, { code: card.code, quantity });
  }
  const pool = [...entries.values()].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  if (!pool.length) throw new Error("Aucune carte débloquée n'est disponible pour cet investigateur.");
  return {
    csv: ["code,quantity", ...pool.map(({ code, quantity }) => `${code},${quantity}`)].join("\n") + "\n",
    cardCount: pool.length,
    copyCount: pool.reduce((count, entry) => count + entry.quantity, 0),
  };
}

export function grimoireStatus(card, investigator, investigators, eligibility, progress, collection, incomplete, catalog, baseCopies, golden = []) {
  const eligible = investigators.filter(item => eligibility.get(item.code)?.has(card.code));
  const gold = !incomplete && eligible.length > 0 && eligible.every(item => {
    const max = eligibility.get(item.code).get(card.code);
    return grimoireStock(item, card, max, progress, collection, catalog, baseCopies, golden) >= max;
  });
  const max = investigator ? eligibility.get(investigator.code).get(card.code) : null;
  const owned = investigator ? grimoireStock(investigator, card, max, progress, collection, catalog, baseCopies, golden) :
    (baseCopies ? (baseCopies.get(grimoireCardKey(card, catalog)) || 0) > 0 : basePacks.has(card.pack_code)) || eligible.some(item =>
      grimoireStock(item, card, eligibility.get(item.code).get(card.code), progress, collection, catalog, baseCopies, golden) > 0);
  return { owned, max, halo: gold ? "gold" : investigator && owned >= max ? "silver" : null };
}

export function drawFromPool(pool, count, random = Math.random) {
  const result = [];
  while (result.length < count) {
    const available = pool.filter(entry => entry.remaining > 0);
    if (!available.length) break;
    const entry = available[Math.floor(random() * available.length)];
    entry.remaining--;
    result.push(entry.card);
  }
  return result;
}

export function classicBooster(pool, random = Math.random) {
  const entries = pool.map(entry => ({ ...entry }));
  const xp = entries.filter(entry => entry.card.xp > 0);
  const zero = entries.filter(entry => entry.card.xp === 0);
  const requestedXp = 1 + Math.floor(random() * 3);
  const withXp = drawFromPool(xp, requestedXp, random);
  const withoutXp = drawFromPool(zero, 8 - withXp.length, random);
  if (withXp.length + withoutXp.length < 8) {
    withXp.push(...drawFromPool(xp, Math.min(3 - withXp.length, 8 - withXp.length - withoutXp.length), random));
  }
  const cards = withXp.concat(withoutXp);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return { cards, xpCount: withXp.length };
}
