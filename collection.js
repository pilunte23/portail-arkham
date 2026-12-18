import { collectionKey, availableCollectionPacks, readCollection, saveCollection } from "./collection-store.js?v=20261216-7";

const $ = id => document.getElementById(id);
let availablePacks = [], collection;
let saves = Promise.resolve();
let saveFailed = false;

function message(text, error = false) {
  $("message").textContent = text;
  $("message").className = error ? "error" : "load-message";
}

function updateCounts() {
  const inputs = [...$("packs").querySelectorAll('input[data-pack]')];
  const selected = inputs.filter(input => input.checked).length;
  $("pack-count").textContent = `(${selected} sélectionnée${selected > 1 ? "s" : ""})`;
  $("second-core-option").hidden = !inputs.some(input => input.value === "core" && input.checked);
  $("second-core").disabled = $("second-core-option").hidden;
  for (const group of $("packs").querySelectorAll(".pack-group")) {
    const members = [...group.querySelectorAll('input[data-pack]')];
    group.querySelector(".pack-group-count").textContent = `${members.filter(input => input.checked).length} / ${members.length}`;
  }
  for (const cycle of $("packs").querySelectorAll(".pack-cycle")) {
    const members = [...cycle.querySelectorAll('input[data-pack]')];
    const toggle = cycle.querySelector('input[data-cycle]');
    if (!toggle) continue;
    const count = members.filter(input => input.checked).length;
    toggle.checked = count === members.length;
    toggle.indeterminate = count > 0 && count < members.length;
  }
}

function applyCollection() {
  const selected = new Set(collection.packs);
  for (const input of $("packs").querySelectorAll('input[data-pack]')) input.checked = selected.has(input.value);
  $("second-core").checked = collection.secondCore;
  updateCounts();
}

function persist() {
  const known = new Set(availablePacks.map(pack => pack.code));
  collection = {
    packs: collection.packs.filter(code => !known.has(code)).concat(
      [...$("packs").querySelectorAll('input[data-pack]:checked')].map(input => input.value)),
    secondCore: $("second-core").checked,
  };
  updateCounts();
  const snapshot = structuredClone(collection);
  saves = saves.then(async () => {
    if (saveFailed) return;
    await saveCollection(snapshot);
    message("Collection enregistrée dans ce navigateur.");
  }).catch(error => {
    saveFailed = true;
    message(`Impossible d'enregistrer la collection : ${error.message}`, true);
    $("collection").inert = true;
  });
}

function renderPacks(groups) {
  for (const [chapter, title] of [[1, "Chapitre 1"], [2, "Chapitre 2"], [null, "Chapitre non précisé"]]) {
    const chapterPacks = availablePacks.filter(pack => chapter === null ?
      pack.chapter !== 1 && pack.chapter !== 2 : pack.chapter === chapter);
    if (!chapterPacks.length) continue;
    const group = document.createElement("fieldset");
    group.className = "pack-group";
    const legend = document.createElement("legend");
    const count = document.createElement("span");
    count.className = "pack-group-count";
    legend.append(document.createTextNode(`${title} `), count);
    const actions = document.createElement("div");
    actions.className = "pack-group-actions";
    for (const [text, checked] of [["Tout sélectionner", true], ["Tout désélectionner", false]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", `${text} — ${title}`);
      button.addEventListener("click", () => {
        for (const input of group.querySelectorAll('input[data-pack]')) input.checked = checked;
        persist();
      });
      actions.append(button);
    }
    const list = document.createElement("div");
    list.className = "pack-list";
    const byCode = new Map(chapterPacks.map(pack => [pack.code, pack]));
    const renderCycle = (name, icon, cyclePacks) => {
      if (!cyclePacks.length) return;
      const cycle = document.createElement("div");
      cycle.className = "pack-cycle";
      const heading = document.createElement("h4");
      if (cyclePacks.length > 1) {
        const label = document.createElement("label");
        label.className = "cycle-toggle";
        const toggle = document.createElement("input");
        toggle.type = "checkbox"; toggle.dataset.cycle = "";
        toggle.setAttribute("aria-label", `Sélectionner toutes les extensions : ${name}`);
        toggle.addEventListener("change", () => {
          for (const input of cycle.querySelectorAll('input[data-pack]')) input.checked = toggle.checked;
          persist();
        });
        label.append(toggle);
        heading.append(label);
      }
      if (icon) {
        const symbol = document.createElement("i");
        symbol.className = `pack-icon encounters-${icon}`;
        symbol.setAttribute("aria-hidden", "true");
        heading.append(symbol);
      }
      heading.append(document.createTextNode(name));
      cycle.append(heading);
      for (const { pack, icon: packIcon } of cyclePacks) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox"; input.value = pack.code; input.dataset.pack = "";
        input.addEventListener("change", persist);
        label.append(input);
        if (packIcon) {
          const symbol = document.createElement("i");
          symbol.className = `pack-icon encounters-${packIcon}`;
          symbol.setAttribute("aria-hidden", "true");
          label.append(symbol);
        }
        label.append(document.createTextNode(pack.name));
        cycle.append(label);
        if (pack.code === "core") cycle.append($("second-core-option"));
        byCode.delete(pack.code);
      }
      list.append(cycle);
    };
    for (const cycle of groups) {
      renderCycle(cycle.name, cycle.icon, cycle.packs.flatMap(item => {
        const pack = byCode.get(item.code);
        return pack ? [{ pack, icon: item.icon }] : [];
      }));
    }
    renderCycle("Autres extensions", null,
      [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name, "fr")).map(pack => ({ pack })));
    group.append(legend, actions, list);
    $("packs").append(group);
  }
}

async function load() {
  try {
    const validator = await import("./arkham-validator.js");
    await validator.initializeValidator();
    const responses = await Promise.all(["cards", "packs"].map(path => fetch(`https://fr.arkhamdb.com/api/public/${path}/`)));
    for (const response of responses) if (!response.ok) throw new Error(`ArkhamDB : erreur HTTP ${response.status}`);
    const [cards, packs] = await Promise.all(responses.map(response => response.json()));
    if (!Array.isArray(cards) || !Array.isArray(packs)) throw new Error("Format de réponse ArkhamDB inattendu.");
    availablePacks = availableCollectionPacks(cards, packs);
    collection = await readCollection();
    renderPacks(validator.collectionGroups());
    applyCollection();
    $("collection").hidden = false;
    message("Collection chargée. Les modifications sont enregistrées dans ce navigateur.");
  } catch (error) {
    message(`Impossible de charger la collection : ${error.message}`, true);
  }
}

for (const [id, checked] of [["packs-all", true], ["packs-none", false]]) {
  $(id).addEventListener("click", () => {
    for (const input of $("packs").querySelectorAll('input[data-pack]')) input.checked = checked;
    persist();
  });
}
$("packs-chapter2").addEventListener("click", () => {
  const inputs = [...$("packs").querySelectorAll('input[data-pack]')];
  const chapter2 = inputs.find(input => input.value === "core_2026");
  if (!chapter2) { message("La boîte de base (2026) n'est pas disponible dans les données ArkhamDB.", true); return; }
  for (const input of inputs) input.checked = input === chapter2;
  persist();
});
$("second-core").addEventListener("change", persist);
window.addEventListener("storage", async event => {
  if ($("collection").hidden || (event.key !== collectionKey && event.key !== null)) return;
  try {
    await saves;
    collection = await readCollection();
    applyCollection();
    message("Collection actualisée depuis un autre onglet.");
  } catch (error) {
    message(`Impossible de restaurer la collection : ${error.message}`, true);
    $("collection").inert = true;
  }
});
load();
