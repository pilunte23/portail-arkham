export const collectionKey = "portails-arkham-collection-changed";
const storageKey = "portail-arkham-local-collection-v1";

export function availableCollectionPacks(cards, packs) {
  const relevant = new Set(cards.map(card => card.pack_code));
  return packs.filter(pack => relevant.has(pack.code));
}

export async function readCollection() {
  const saved = localStorage.getItem(storageKey);
  if (saved === null) return { packs: [], secondCore: false };
  const collection = JSON.parse(saved);
  if (!collection || !Array.isArray(collection.packs) ||
      !collection.packs.every(code => typeof code === "string") ||
      typeof collection.secondCore !== "boolean") {
    throw new Error("La collection enregistrée dans ce navigateur est invalide.");
  }
  return collection;
}

export async function saveCollection(collection) {
  localStorage.setItem(storageKey, JSON.stringify(collection));
  localStorage.setItem(collectionKey, `${Date.now()}-${Math.random()}`);
}
