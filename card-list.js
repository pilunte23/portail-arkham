const classes = { guardian: "Gardien", seeker: "Chercheur", rogue: "Truand", mystic: "Mystique", survivor: "Survivant", neutral: "Neutre" };
const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

function factions(card) {
  return [card.faction_code, card.faction2_code, card.faction3_code].filter(code => Object.hasOwn(classes, code));
}

function icon(name) {
  const element = document.createElement("i");
  element.className = `game-icon icon-${name}`;
  element.setAttribute("aria-hidden", "true");
  return element;
}

export function sortCardList(entries, field, descending = false) {
  const value = card => {
    if (field === "traits") return card.traits || "";
    if (field === "faction") return factions(card).map(code => classes[code]).join(" / ");
    if (field === "type") return card.type_name || "";
    if (field === "cost") return Number.isFinite(card.cost) && card.cost >= 0 ? card.cost : Infinity;
    return card.name || "";
  };
  return entries.slice().sort((a, b) => {
    const left = value(a.card), right = value(b.card);
    let order = field === "cost" ? (left === right ? 0 : left < right ? -1 : 1) : collator.compare(left, right);
    if (field === "cost" && (left === Infinity || right === Infinity)) return order || collator.compare(a.card.name, b.card.name);
    if (descending) order = -order;
    return order || collator.compare(a.card.name, b.card.name) || collator.compare(a.card.code, b.card.code);
  });
}

export function createCardList({ entries, field, descending, onSort, makeImage, openCards, onPreview, makeActions }) {
  const wrapper = document.createElement("div");
  wrapper.className = "card-list-wrap";
  const table = document.createElement("table");
  table.className = "card-list";
  const header = table.createTHead().insertRow();
  for (const [label, key] of [["Carte", "name"], ["Nom", "name"], ["Traits", "traits"], ["Classe", "faction"], ["Coût", "cost"], ["Type", "type"]]) {
    const th = document.createElement("th");
    th.scope = "col";
    if (label === "Carte") th.textContent = label;
    else {
      if (field === key) th.setAttribute("aria-sort", descending ? "descending" : "ascending");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.sort = key;
      button.textContent = `${label}${field === key ? (descending ? " ↓" : " ↑") : ""}`;
      button.addEventListener("click", () => onSort(key, button));
      th.append(button);
    }
    header.append(th);
  }
  const body = table.createTBody();
  for (const { card, count, status } of sortCardList(entries, field, descending)) {
    const codes = factions(card);
    const row = body.insertRow();
    row.className = `faction-${codes.length > 1 ? "multiclass" : codes[0] || "neutral"}`;
    if (status && !status.owned) row.classList.add("locked");
    if (status?.halo) row.classList.add(status.halo);
    const imageCell = row.insertCell();
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "card-list-thumbnail";
    toggle.setAttribute("aria-label", `Afficher ou masquer ${card.name}`);
    toggle.setAttribute("aria-expanded", String(openCards.has(card.code)));
    toggle.append(makeImage(card));
    imageCell.append(toggle);
    const nameCell = row.insertCell();
    nameCell.className = "card-list-name";
    const name = document.createElement("strong");
    name.textContent = card.name;
    nameCell.append(name);
    if (count != null || status?.max != null) {
      const quantity = document.createElement("span");
      quantity.className = "card-quantity";
      quantity.textContent = status?.max != null ? ` ${status.owned} / ${status.max}` : ` ×${count}`;
      nameCell.append(quantity);
    }
    const metadata = document.createElement("span");
    metadata.className = "card-metadata";
    for (const code of codes) metadata.append(icon(code));
    for (const skill of ["willpower", "intellect", "combat", "agility", "wild"]) {
      for (let i = 0; i < (card[`skill_${skill}`] || 0); i++) metadata.append(icon(skill));
    }
    if (card.xp > 0) metadata.append(document.createTextNode(`${card.xp} XP`));
    nameCell.append(metadata);
    if (makeActions) nameCell.append(...makeActions(card));
    const traits = row.insertCell();
    traits.textContent = card.traits || "—";
    const faction = row.insertCell();
    for (const code of codes) faction.append(icon(code));
    faction.append(document.createTextNode(codes.map(code => classes[code]).join(" / ") || "—"));
    const cost = row.insertCell();
    if (Number.isFinite(card.cost) && card.cost >= 0) {
      const badge = document.createElement("span");
      badge.className = "card-cost";
      badge.textContent = String(card.cost);
      cost.append(badge);
    } else cost.textContent = "—";
    row.insertCell().textContent = card.type_name || "—";
    const expanded = body.insertRow();
    expanded.className = "card-list-expanded";
    expanded.hidden = !openCards.has(card.code);
    const content = expanded.insertCell();
    content.colSpan = 6;
    const show = () => {
      if (!content.childNodes.length) {
        const image = makeImage(card);
        if (onPreview) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "card-list-full-image";
          button.setAttribute("aria-label", `Agrandir ${card.name} en plein écran`);
          button.addEventListener("click", () => onPreview(card));
          button.append(image);
          content.append(button);
        } else content.append(image);
      }
    };
    if (!expanded.hidden) show();
    toggle.addEventListener("click", () => {
      expanded.hidden = !expanded.hidden;
      toggle.setAttribute("aria-expanded", String(!expanded.hidden));
      if (expanded.hidden) openCards.delete(card.code);
      else { openCards.add(card.code); show(); }
    });
  }
  wrapper.append(table);
  return wrapper;
}
