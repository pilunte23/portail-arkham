const RULE_KEYS = new Set([
  "name", "id", "faction", "faction_select", "option_select", "deck_size_select",
  "level", "trait", "type", "tag", "text", "uses", "permanent", "not",
  "limit", "error", "size", "atleast", "base_level", "ignore_match",
]);
const PLAYER_TYPES = new Set(["asset", "event", "skill"]);
const FACTIONS = ["guardian", "seeker", "rogue", "mystic", "survivor"];

export function newValidationViolations(before, after) {
  const violations = validation => {
    const result = new Map();
    const incomplete = validation.structuredErrors.some(error => error.type === "TOO_FEW_CARDS");
    const add = (key, severity, label) => {
      if (!result.has(key) || result.get(key).severity < severity) result.set(key, { severity, label });
    };
    for (const error of validation.structuredErrors) {
      const details = error.details;
      if (error.type === "TOO_FEW_CARDS") continue;
      if (error.type === "DECK_REQUIREMENTS_NOT_MET") {
        if (!incomplete) {
          for (const item of details) add(`${error.type}:${item.code}`, item.required - item.quantity, `carte requise : ${item.code}`);
        }
        continue;
      }
      if (error.type === "INVALID_DECK_OPTION" && details.minimum) {
        if (!incomplete) add(`${error.type}:${details.error}`, 1, details.error);
        continue;
      }
      if (error.type === "FORBIDDEN" || error.type === "CARD_NOT_IN_LIMITED_POOL") {
        for (const item of details) add(`${error.type}:${item.code}`, 1, `${error.type} : ${item.code}`);
      } else if (error.type === "INVALID_CARD_COUNT") {
        for (const item of details) add(`${error.type}:${item.code}`, item.quantity - item.limit, `limite dépassée : ${item.code}`);
      } else if (error.type === "TOO_MANY_CARDS") {
        add(`${error.type}:${details.target}`, details.count - details.countRequired, `trop de cartes : ${details.target}`);
      } else if (error.type === "INVALID_DECK_OPTION") {
        const count = details.count?.match(/\((\d+)\s*\/\s*(\d+)\)/);
        add(`${error.type}:${details.error}`, count ? Number(count[1]) - Number(count[2]) : 1, details.error);
      } else {
        add(error.type, 1, `règle de validation : ${error.type}`);
      }
    }
    for (const issue of validation.collectionErrors) {
      const count = issue.match(/^(.*) : (\d+) exemplaires, (\d+) dans (?:la collection|le Grimoire)\.$/);
      add(count ? `collection:${count[1]}` : issue, count ? Number(count[2]) - Number(count[3]) : 1, issue);
    }
    return result;
  };
  const previous = violations(before);
  return [...violations(after)].filter(([key, issue]) =>
    issue.severity > (previous.get(key)?.severity || 0)).map(([, issue]) => issue.label);
}

export function octgnId(card, englishIds, catalog = new Map()) {
  const guid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const pattern = new RegExp(card.type_code === "investigator" ? `^${guid}(?::${guid})*$` : `^${guid}$`, "i");
  const visited = new Set();
  let current = card;
  while (current && !visited.has(current.code)) {
    visited.add(current.code);
    const id = [current.octgn_id, englishIds.get(current.code)].find(value =>
      typeof value === "string" && pattern.test(value));
    if (id) return id;
    if (typeof current.duplicate_of_code !== "string" || !current.duplicate_of_code) break;
    const original = catalog.get(current.duplicate_of_code);
    if (original && (original.type_code !== card.type_code ||
        (original.xp != null && card.xp != null && original.xp !== card.xp))) break;
    current = original || { code: current.duplicate_of_code };
  }
  return null;
}

export function sortDeckEntries(entries, order) {
  const types = ["asset", "event", "skill", "treachery", "enemy"];
  const factions = ["guardian", "seeker", "rogue", "mystic", "survivor", "neutral"];
  const rank = (items, value) => {
    const index = items.indexOf(value);
    return index < 0 ? items.length : index;
  };
  const nameOrder = (a, b) => a.card.name.localeCompare(b.card.name, "fr") || a.card.code.localeCompare(b.card.code);
  return entries.slice().sort((a, b) => {
    let comparison = 0;
    if (order === "type") comparison = rank(types, a.card.type_code) - rank(types, b.card.type_code);
    if (order === "faction") comparison = rank(factions, a.card.faction_code) - rank(factions, b.card.faction_code);
    if (order === "cost") {
      const cost = card => typeof card.cost === "number" && card.cost >= 0 ? card.cost : Infinity;
      const left = cost(a.card), right = cost(b.card);
      comparison = left === right ? 0 : left < right ? -1 : 1;
    }
    return comparison || nameOrder(a, b);
  });
}

export function revisedCoreImageFallback(card, catalog) {
  if (card.pack_code !== "rcore") return null;
  return catalog.find(original => original.pack_code === "core" &&
    original.type_code === card.type_code && original.duplicated_by?.includes(card.code))?.code || null;
}

export function describeFactionChoice(investigator, rule) {
  const parts = [];
  if (rule.limit != null) parts.push(`jusqu'à ${rule.limit} cartes`);
  const types = { asset: "soutien", event: "événement", skill: "compétence" };
  if (rule.type?.length) parts.push(`types : ${rule.type.map(type => types[type] || type).join(", ")}`);
  if (rule.level) parts.push(`niveaux ${rule.level.min} à ${rule.level.max}`);
  return `Ce choix fait partie des règles de construction de ${investigator.name}` +
    `${parts.length ? ` (${parts.join(" ; ")})` : ""}. Consultez le verso de l'investigateur pour les autres restrictions.`;
}

export function supportsInvestigator(investigator) {
  if (!Array.isArray(investigator?.deck_options) || !investigator.deck_options.length) return false;
  const valid = rule => Object.keys(rule).every(key => RULE_KEYS.has(key)) &&
    (!rule.option_select || rule.option_select.every(valid));
  return investigator.deck_options.every(valid) &&
    investigator.deck_options.filter(rule => rule.limit != null).length <= 1;
}

export function configuredRules(investigator, selections = {}) {
  if (!supportsInvestigator(investigator)) {
    throw new Error("Les règles particulières de cet investigateur ne sont pas encore prises en charge.");
  }
  return investigator.deck_options.flatMap((rule, index) => {
    if (rule.deck_size_select) return [];
    if (rule.option_select) {
      const selected = rule.option_select.find(item => item.id === selections[index]);
      if (!selected) throw new Error("Choisissez une option de construction du deck.");
      return [selected];
    }
    if (rule.faction_select) {
      const faction = selections[index];
      if (!rule.faction_select.includes(faction)) throw new Error("Choisissez une classe autorisée.");
      return [{ ...rule, faction: [faction] }];
    }
    return [rule];
  });
}

function containsWord(value, words) {
  const parts = (value || "").toLowerCase().split(".").map(part => part.trim());
  return words.some(word => parts.includes(word.toLowerCase()));
}

function matches(card, rule, catalog) {
  if (rule.level && (card.xp < rule.level.min || card.xp > rule.level.max)) return false;
  if (rule.base_level && !(catalog.get(card.real_name) || []).some(level =>
    level >= rule.base_level.min && level <= rule.base_level.max)) return false;
  if (rule.faction && ![card.faction_code, card.faction2_code, card.faction3_code]
    .some(faction => rule.faction.includes(faction))) return false;
  if (rule.type && !rule.type.includes(card.type_code)) return false;
  if (rule.trait && !containsWord(card.real_traits, rule.trait)) return false;
  if (rule.permanent != null && Boolean(card.permanent) !== rule.permanent) return false;
  if (rule.uses && !rule.uses.some(use =>
    new RegExp(`\\bUses\\s*\\([^)]*\\b${use.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(card.real_text || ""))) return false;
  if (rule.tag || rule.text) {
    const tagMatch = rule.tag?.some(tag => (card.tags || "").split(".").includes(tag));
    const textMatch = rule.text?.some(pattern => new RegExp(pattern).test(card.real_text || ""));
    if (!tagMatch && !textMatch) return false;
  }
  return true;
}

function satisfiesRestrictions(card, investigator) {
  const restrictions = card.restrictions;
  if (!restrictions) return true;
  for (const [kind, value] of Object.entries(restrictions)) {
    if (kind === "investigator") {
      const identities = [investigator.code, ...(investigator.duplicated_by || []), ...(investigator.alternated_by || [])];
      if (!identities.some(code => Object.hasOwn(value, code))) return false;
    } else if (kind === "trait") {
      if (!containsWord(investigator.real_traits, value)) return false;
    } else if (kind === "faction") {
      if (!Object.hasOwn(value, investigator.faction_code)) return false;
    } else {
      throw new Error(`Restriction de carte non prise en charge : ${kind}`);
    }
  }
  return true;
}

export function eligibleWeakness(card, investigator) {
  return card.subtype_code === "basicweakness" && card.code !== "01000" &&
    !card.hidden && satisfiesRestrictions(card, investigator);
}

export function isDiscipline(card) {
  return /^0801[1-4][ab]$/.test(card.code);
}

function allowed(card, rules, investigator, deck, includeLimited, catalog) {
  if (!satisfiesRestrictions(card, investigator) ||
      rules.some(rule => rule.not && matches(card, rule, catalog))) return false;
  const unrestricted = rules.filter(rule => !rule.not && !rule.ignore_match && rule.limit == null);
  if (unrestricted.some(rule => matches(card, rule, catalog))) return true;
  if (!includeLimited) return false;
  const limited = rules.filter(rule => !rule.not && rule.limit != null);
  const versatile = deck.filter(item => item.code === "06167").length;
  if (versatile) limited.push({ faction: FACTIONS, level: { min: 0, max: 0 }, limit: versatile });
  const remaining = limited.map(rule => rule.limit);
  const pending = deck.concat(card).filter(item =>
    !unrestricted.some(rule => matches(item, rule, catalog)))
    .map(item => limited.flatMap((rule, index) => matches(item, rule, catalog) ? [index] : []))
    .sort((a, b) => a.length - b.length);
  if (pending.length > remaining.reduce((sum, limit) => sum + limit, 0)) return false;
  const failed = new Set();
  const assign = index => {
    if (index === pending.length) return true;
    const state = `${index}:${remaining.join(",")}`;
    if (failed.has(state)) return false;
    for (const i of pending[index]) {
      if (remaining[i] > 0) {
        remaining[i]--;
        if (assign(index + 1)) return true;
        remaining[i]++;
      }
    }
    failed.add(state);
    return false;
  };
  return assign(0);
}

export function deckRequirementsMet(investigator, selections, deck) {
  const factions = ["guardian", "seeker", "rogue", "mystic", "survivor"];
  return configuredRules(investigator, selections).every(rule => {
    if (!rule.atleast) return true;
    const available = rule.faction || factions;
    const enough = available.filter(faction => deck.filter(card =>
      [card.faction_code, card.faction2_code, card.faction3_code].includes(faction)).length >= rule.atleast.min);
    return enough.length >= rule.atleast.factions;
  });
}

export function applyTaboo(card, taboo) {
  const change = taboo?.get(card.code);
  if (!change) return card;
  const adjusted = { ...card };
  for (const key of ["deck_limit", "exceptional", "deck_options", "deck_requirements"]) {
    if (change[key] !== undefined) adjusted[key] = change[key];
  }
  adjusted.taboo_xp = change.xp || 0;
  adjusted.taboo_text = change.text;
  return adjusted;
}

export function upgradeCost(card, existing, taboo) {
  const effective = applyTaboo(card, taboo);
  const old = existing ? applyTaboo(existing, taboo) : null;
  const newCost = Math.max(0, effective.xp * (effective.exceptional ? 2 : 1) + (effective.taboo_xp || 0));
  const oldCost = old ? Math.max(0, old.xp * (old.exceptional ? 2 : 1) + (old.taboo_xp || 0)) : 0;
  return Math.max(1, newCost - oldCost);
}

export function eligibleCards(cards, investigator, packs, deck, settings = {}) {
  const rules = configuredRules(investigator, settings.selections);
  const taboo = settings.taboo || new Map();
  const catalog = new Map(), quantities = new Map();
  for (const card of cards) {
    if (!card.real_name || !Number.isFinite(card.xp)) continue;
    const levels = catalog.get(card.real_name) || [];
    levels.push(card.xp);
    catalog.set(card.real_name, levels);
    if (!packs.has(card.pack_code) || !PLAYER_TYPES.has(card.type_code) || card.subtype_code || card.hidden) continue;
    const key = `${card.real_name}:${card.xp}`;
    const copies = card.quantity || 0;
    quantities.set(key, (quantities.get(key) || 0) + copies * (card.pack_code === "core" && settings.secondCore ? 2 : 1));
  }
  const counts = new Map();
  for (const card of deck) {
    const key = card.real_name || card.name;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const seen = new Set();
  return cards.filter(original => {
    const card = applyTaboo(original, taboo);
    if (!packs.has(card.pack_code) || !PLAYER_TYPES.has(card.type_code) ||
        card.subtype_code || card.hidden || !Number.isFinite(card.xp) || !card.deck_limit) return false;
    if (!settings.upgrade && !settings.allowExperience && (card.xp !== 0 || (card.taboo_xp || 0) > 0)) return false;
    if (card.customization_options) return false;
    const key = card.real_name || card.name;
    const copiesOwned = quantities.get(`${card.real_name}:${card.xp}`) || 0;
    const copiesUsed = deck.filter(item => item.real_name === card.real_name && item.xp === card.xp).length;
    if (!settings.ignoreCollectionQuantities && copiesUsed >= copiesOwned) return false;
    const existing = settings.upgrade ? deck.find(item => (item.real_name || item.name) === key && item.xp < card.xp) : null;
    const pricingExisting = (settings.pricingDeck || deck).find(item =>
      (item.real_name || item.name) === key && item.xp < card.xp);
    const offerKey = settings.upgrade || settings.allowExperience ? `${key}:${card.xp}` : key;
    const sharedLimit = Math.min(card.deck_limit, ...deck.filter(item =>
      (item.real_name || item.name) === key).map(item => applyTaboo(item, taboo).deck_limit));
    if (seen.has(offerKey) || ((counts.get(key) || 0) >= sharedLimit && !existing)) return false;
    if (deck.some(item => item.code === "08046") && (counts.get(key) || 0) >= 1 && !existing) return false;
    if (card.code === "08046" && (settings.upgrade || new Set(deck.map(item => item.real_name || item.name)).size !== deck.length ||
        (!settings.upgrade && deck.filter(item => !item.permanent).length > settings.targetSize - 5))) return false;
    const free = settings.freeLevelZero && !card.permanent && card.xp === 0 && (card.taboo_xp || 0) <= 0;
    if (settings.upgrade && !free && upgradeCost(card, pricingExisting, taboo) > settings.remainingXP) return false;
    const deckForRules = existing ? deck.filter((item, index) => index !== deck.indexOf(existing)) : deck;
    if (!allowed(card, rules, investigator, deckForRules, settings.includeLimited !== false, catalog)) return false;
    seen.add(offerKey);
    return true;
  }).map(card => applyTaboo(card, taboo));
}

export function sample(cards, count, random = Math.random, weighting = "default") {
  const available = cards.slice();
  const result = [];
  while (available.length && result.length < count) {
    const weights = available.map(card => weighting === "low" ? 1 / Math.max(1, card.xp) :
      weighting === "high" ? Math.max(1, card.xp) : 1);
    let pick = random() * weights.reduce((sum, weight) => sum + weight, 0);
    let index = 0;
    while (index < weights.length - 1 && pick >= weights[index]) pick -= weights[index++];
    result.push(available.splice(index, 1)[0]);
  }
  return result;
}

export function addCard(deck, card, amount, size) {
  const count = deck.filter(item => (item.real_name || item.name) ===
    (card.real_name || card.name)).length;
  const remaining = card.permanent ? amount : size - deck.filter(item => !item.permanent).length;
  const add = Math.min(amount, remaining, card.deck_limit - count);
  if (add < 1) throw new Error("Cette carte ne peut plus être ajoutée.");
  return deck.concat(Array(add).fill(card));
}

export function requiredSignatureCount(card, size) {
  if (card.code === "06008") return Math.max(1, Math.min(3, (size - 20) / 10));
  if (card.code === "08015" || card.code === "09006") return 1;
  return card.quantity || 1;
}

export function gameDeckExport(investigator, cards, selections, tabooId, id, original) {
  const slots = {};
  for (const card of cards) slots[card.code] = (slots[card.code] || 0) + 1;
  const rawMeta = original?.meta;
  const meta = rawMeta ? (typeof rawMeta === "string" ? JSON.parse(rawMeta) : rawMeta) : {};
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error("Métadonnées du deck importé invalides.");
  }
  const sideSlots = original?.sideSlots ?? original?.side_slots ?? {};
  if (typeof sideSlots !== "object" || Array.isArray(sideSlots) ||
      Object.values(sideSlots).some(count => !Number.isInteger(count) || count < 0)) {
    throw new Error("Cartes supplémentaires du deck importé invalides.");
  }
  return {
    id,
    name: `Draft — ${original?.name || investigator.name}`,
    investigator_code: investigator.code,
    investigator_name: investigator.name,
    slots,
    sideSlots,
    meta: JSON.stringify({ ...meta, ...Object.fromEntries(selections.map(({ key, value }) => [key, value])) }),
    taboo_id: tabooId,
  };
}

export function arkhamBuildDeckExport(investigator, cards, selections, tabooId, id, original) {
  const deck = gameDeckExport(investigator, cards, selections, tabooId, id, original);
  const now = new Date().toISOString();
  return {
    ...deck,
    date_creation: now,
    date_update: now,
    description_md: original?.description_md ?? "",
    tags: original?.tags ?? "",
    version: "0.1",
    ignoreDeckLimitSlots: original?.ignoreDeckLimitSlots ?? {},
    source: null,
    previous_deck: null,
    next_deck: null,
    xp: null,
    xp_spent: null,
    xp_adjustment: null,
    exile_string: null,
  };
}

export function validateDeck(cards, investigator, selections, packs, deck, special, settings = {}) {
  const errors = [], warnings = [];
  const taboo = settings.taboo || new Map();
  const rules = configuredRules(investigator, selections);
  const catalog = new Map(), owned = new Map(), titles = new Map(), versions = new Map();
  for (const card of cards) {
    if (!card.real_name || !Number.isFinite(card.xp)) continue;
    const levels = catalog.get(card.real_name) || [];
    levels.push(card.xp);
    catalog.set(card.real_name, levels);
    if (packs.has(card.pack_code) && PLAYER_TYPES.has(card.type_code) && !card.subtype_code && !card.hidden) {
      const key = `${card.real_name}:${card.xp}`;
      owned.set(key, (owned.get(key) || 0) + (card.quantity || 0) *
        (card.pack_code === "core" && settings.secondCore ? 2 : 1));
    }
  }
  const size = deck.filter(card => !card.permanent).length;
  if (size !== settings.targetSize) errors.push(`Taille du deck : ${size} / ${settings.targetSize} cartes.`);
  for (const [index, original] of deck.entries()) {
    const card = applyTaboo(original, taboo);
    const title = card.real_name || card.name;
    const titleGroup = titles.get(title) || [];
    titleGroup.push(card);
    titles.set(title, titleGroup);
    const version = `${card.real_name}:${card.xp}`;
    const versionGroup = versions.get(version) || [];
    versionGroup.push(card);
    versions.set(version, versionGroup);
    if (!PLAYER_TYPES.has(card.type_code) || card.subtype_code || !Number.isFinite(card.xp)) {
      warnings.push(`Type ou caractéristiques à vérifier : ${card.name}.`);
      continue;
    }
    if (card.customization_options) warnings.push(`Carte personnalisable à vérifier : ${card.name}.`);
    if (settings.initial && (card.xp !== 0 || (card.taboo_xp || 0) > 0)) {
      errors.push(`${card.name} ne peut pas être achetée gratuitement à la création.`);
    }
    try {
      const others = deck.filter((_, i) => i !== index);
      if (!allowed(card, rules, investigator, others, true, catalog)) {
        errors.push(`${card.name} ne respecte pas les options ou les limites de l'investigateur.`);
      }
    } catch (error) {
      if (!error.message.startsWith("Restriction de carte non prise en charge :")) throw error;
      warnings.push(`${card.name} : ${error.message}.`);
    }
  }
  for (const group of titles.values()) {
    const limits = group.map(card => card.deck_limit).filter(Number.isFinite);
    if (limits.length !== group.length) warnings.push(`Limite inconnue : ${group[0].name}.`);
    const limit = Math.min(...limits, deck.some(card => card.code === "08046") ? 1 : Infinity);
    if (group.length > limit) errors.push(`${group[0].name} : ${group.length} exemplaires, limite ${limit}.`);
  }
  for (const [key, group] of versions) {
    const count = owned.get(key) || 0;
    if (group.length > count) errors.push(`${group[0].name} : ${group.length} exemplaires, ${count} dans la collection.`);
  }
  if (!deckRequirementsMet(investigator, selections, deck)) {
    errors.push("Les quotas de classes de l'investigateur ne sont pas atteints.");
  }
  for (const alternatives of Object.values(investigator.deck_requirements?.card || {})) {
    const choices = Object.values(alternatives);
    const found = special.filter(card => choices.includes(card.code));
    if (!found.length) errors.push("Une carte signature ou faiblesse obligatoire est manquante.");
    else {
      const distinct = new Set(found.map(card => card.code));
      if (distinct.size > 1) errors.push(`Plusieurs variantes d'une même carte obligatoire sont présentes : ${found[0].name}.`);
      const expected = requiredSignatureCount(found[0], settings.baseSize);
      if (!["08015", "09006"].includes(found[0].code) && found.length !== expected) {
        errors.push(`${found[0].name} : ${found.length} exemplaires, ${expected} requis.`);
      }
      if (investigator.code === "08010") {
        const disciplines = special.filter(isDiscipline);
        if (!disciplines.length) errors.push("Lily Chen doit avoir au moins une Discipline.");
        if (new Set(disciplines.map(card => card.code.slice(0, 5))).size !== disciplines.length) {
          errors.push("Chaque Discipline de Lily Chen doit être différente.");
        }
        if (settings.initial && disciplines.length > 1) errors.push("Lily Chen commence avec une seule Discipline.");
        if (special.filter(card => card.code === "08015").length !== disciplines.length) {
          errors.push("Lily Chen doit avoir une Destinée Pesante par Discipline.");
        }
        warnings.push("Vérifiez les Disciplines supplémentaires avec l'expérience totale de la campagne.");
      }
      if (["08015", "09006"].includes(found[0].code)) {
        warnings.push(`${found[0].name} : quantité dépendante de la campagne ou du nombre de joueurs à vérifier.`);
      }
    }
  }
  const random = investigator.deck_requirements?.random || [];
  if (Object.keys(investigator.deck_requirements || {}).some(key => !["size", "card", "random"].includes(key))) {
    warnings.push("Certaines exigences de l'investigateur ne sont pas vérifiées.");
  }
  const basic = random.filter(item => item.target === "subtype" && item.value === "basicweakness").length;
  const weaknesses = special.filter(card => card.subtype_code === "basicweakness");
  if (weaknesses.length < basic) {
    errors.push(`Faiblesses de base requises : ${basic}.`);
  }
  for (const card of weaknesses) {
    try {
      if (!eligibleWeakness(card, investigator)) errors.push(`${card.name} ne respecte pas les restrictions de faiblesse.`);
    } catch (error) {
      if (!error.message.startsWith("Restriction de carte non prise en charge :")) throw error;
      warnings.push(`${card.name} : ${error.message}.`);
    }
    const copies = (card.quantity || 0) * (card.pack_code === "core" && settings.secondCore ? 2 : 1);
    if (weaknesses.filter(item => item.code === card.code).length > copies) {
      errors.push(`${card.name} : trop d'exemplaires de cette faiblesse.`);
    }
  }
  if (random.some(item => item.target !== "subtype" || item.value !== "basicweakness")) {
    warnings.push("Un type de faiblesse aléatoire n'est pas vérifié.");
  }
  if (special.some(card => !packs.has(card.pack_code))) warnings.push("Une carte signature ou faiblesse ne provient pas de la collection sélectionnée.");
  warnings.push("Les effets particuliers des cartes, les signatures alternatives et l'historique de campagne restent à vérifier.");
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
