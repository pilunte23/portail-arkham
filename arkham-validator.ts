import { useStore } from "@/store";
import { createHttpClient } from "@/store/services/http-client";
import { queryCards, queryDataVersion, queryMetadata } from "@/store/services/requests/cache";
import { makeDeck } from "@/store/lib/deck-factory";
import { resolveDeck } from "@/store/lib/resolve-deck";
import { isTooFewCardsError, isTooManyCardsError, validateDeck } from "@/store/lib/deck-validation";
import { ownedCardCount } from "@/store/lib/card-ownership";
import { getPackIcon } from "@/components/icons/pack-icon.helpers";
import { selectCyclesAndPacks } from "@/store/selectors/lists";
import { getCanonicalCardCode } from "@/utils/card-utils";
import {
  selectBuildQlInterpreter,
  selectLocaleSortingCollator,
  selectLookupTables,
  selectMetadata,
} from "@/store/selectors/shared";
import { DeckSchema, type Deck } from "@arkham-build/shared";

type Selection = { key: string; value: string };
type Input = {
  investigator: string;
  slots: Record<string, number>;
  tabooId: number | null;
  selections: Selection[];
  packs?: string[];
  secondCore?: boolean;
  initial?: boolean;
  original?: Partial<Deck>;
  eligibilityOnly?: boolean;
};

const client = createHttpClient({
  apiUrl: "/arkham-data",
  onUnauthorized: () => { throw new Error("Accès aux données Arkham.build refusé."); },
});

export async function initializeValidator() {
  await useStore.getState().init(
    (locale, revision) => queryMetadata(client, locale, revision),
    locale => queryDataVersion(client, locale),
    (locale, revision) => queryCards(client, locale, revision),
    { refresh: true, locale: "fr" },
  );
}

export function parseArkhamBuildDeck(input: unknown): Deck {
  const result = DeckSchema.safeParse(input);
  if (!result.success) throw new Error("Le fichier JSON ne contient pas un deck Arkham.build valide.");
  return result.data;
}

export function collectionGroups() {
  return selectCyclesAndPacks(useStore.getState()).map(cycle => ({
    code: cycle.code,
    name: cycle.name || cycle.real_name,
    icon: getPackIcon(cycle.code),
    packs: [...cycle.packs, ...cycle.reprintPacks]
      .sort((a, b) => a.position - b.position)
      .map(pack => ({ code: pack.code, icon: getPackIcon(pack.code) })),
  }));
}

export function validateArkhamDeck(input: Input) {
  const state = useStore.getState();
  const metadata = selectMetadata(state);
  const investigator = metadata.cards[input.investigator];
  if (!investigator) throw new Error("Investigateur absent des données Arkham.build.");
  if (input.tabooId && !metadata.tabooSets[input.tabooId]) {
    throw new Error("Liste Tabou absente des données Arkham.build.");
  }
  for (const code of Object.keys(input.slots)) {
    if (!metadata.cards[code]) throw new Error(`Carte absente des données Arkham.build : ${code}.`);
  }
  let meta: Record<string, unknown> = {};
  if (input.original?.meta) {
    const raw: unknown = input.original.meta;
    const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Métadonnées du deck importé invalides.");
    }
    meta = parsed as Record<string, unknown>;
  }
  for (const selection of input.selections) meta[selection.key] = selection.value;
  const deck = makeDeck({
    ...input.original,
    investigator_code: input.investigator,
    investigator_name: investigator.name,
    name: "Draft",
    slots: input.slots,
    taboo_id: input.tabooId,
    meta: JSON.stringify(meta),
  });
  const lookupTables = selectLookupTables(state);
  const resolved = resolveDeck({ metadata, lookupTables }, selectLocaleSortingCollator(state), deck);
  const missing = Object.values(resolved.selections ?? {}).filter(selection => selection.value == null);
  if (missing.length) {
    throw new Error(`Options de construction manquantes : ${missing.map(item => item.name).join(", ")}.`);
  }
  const result = validateDeck(resolved, metadata, lookupTables, selectBuildQlInterpreter(state, resolved));
  const collection = Object.fromEntries((input.packs ?? []).map(code =>
    [code, code === "core" && input.secondCore ? 2 : 1]));
  const groups = new Map<string, { card: typeof investigator; quantity: number }>();
  for (const [code, quantity] of input.eligibilityOnly ? [] : [...Object.entries(resolved.slots), ...Object.entries(resolved.extraSlots ?? {})]) {
    const card = metadata.cards[code];
    if (!card) throw new Error(`Carte absente des données Arkham.build : ${code}.`);
    if (card.xp == null) continue;
    const canonical = getCanonicalCardCode(card);
    const group = groups.get(canonical) ?? { card: metadata.cards[canonical] ?? card, quantity: 0 };
    group.quantity += quantity;
    groups.set(canonical, group);
  }
  const collectionErrors: string[] = [];
  for (const { card, quantity } of groups.values()) {
    const owned = ownedCardCount({ card, metadata, lookupTables, collection, strict: true });
    if (quantity > owned) collectionErrors.push(`${card.name} : ${quantity} exemplaires, ${owned} dans la collection.`);
  }
  if (input.initial && resolved.stats.xpRequired > 0) {
    collectionErrors.push(`Le deck nécessite ${resolved.stats.xpRequired} XP à la création.`);
  }
  const sizeError = result.errors.find(error =>
    (isTooFewCardsError(error) || isTooManyCardsError(error)) && error.details.target === "slots");
  return {
    ...result,
    deckSize: resolved.stats.deckSize,
    targetSize: sizeError && (isTooFewCardsError(sizeError) || isTooManyCardsError(sizeError)) ?
      sizeError.details.countRequired : resolved.stats.deckSize,
    collectionErrors,
    names: input.eligibilityOnly ? {} : Object.fromEntries(Object.values(metadata.cards).map(card => [card.code, card.name])),
  };
}
