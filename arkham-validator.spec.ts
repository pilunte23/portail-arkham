import { beforeAll, describe, expect, it, vi } from "vitest";
import cardData from "@test/fixtures/stubs/all_card.json";
import metadata from "@test/fixtures/stubs/metadata.json";
import version from "@test/fixtures/stubs/data_version.json";
import base from "@test/fixtures/decks/validation/base_case.json";
import learning from "@test/fixtures/decks/validation/forced_learning.json";
import missing from "@test/fixtures/decks/validation/required_replacements_invalid.json";
import { collectionGroups, initializeValidator, parseArkhamBuildDeck, validateArkhamDeck } from "./arkham-validator";

describe("Adaptateur Arkham.build", () => {
  beforeAll(async () => {
    vi.stubGlobal("fetch", async (input: string) => {
      const data = input.includes("/version/") ? version :
        input.includes("/metadata/") ? metadata : cardData;
      return new Response(JSON.stringify(data), { status: 200 });
    });
    await initializeValidator();
  });

  it("classe les extensions et leurs rééditions dans leur cycle avec leurs icônes", () => {
    const groups = collectionGroups();
    expect(groups[0].code).toBe("core");
    expect(groups[0].packs.map(pack => pack.code)).toEqual(expect.arrayContaining(["core", "rcore"]));
    expect(groups[0].packs.find(pack => pack.code === "rcore")?.icon).toBe("core");
  });

  it("accepte un deck Arkham.build et refuse un JSON incomplet", () => {
    expect(parseArkhamBuildDeck(base).investigator_code).toBe(base.investigator_code);
    expect(() => parseArkhamBuildDeck({ slots: {} })).toThrow("deck Arkham.build valide");
  });

  it.each([base, learning])("valide $name avec ses métadonnées", deck => {
    const result = validateArkhamDeck({
      investigator: deck.investigator_code,
      slots: deck.slots,
      tabooId: deck.taboo_id,
      selections: [],
      original: { meta: deck.meta },
    });
    expect(result.valid).toBe(true);
    expect(result.deckSize).toBe(result.targetSize);
  });

  it("refuse une signature alternative incomplète", () => {
    const result = validateArkhamDeck({
      investigator: missing.investigator_code,
      slots: missing.slots,
      tabooId: missing.taboo_id,
      selections: [],
      original: { meta: missing.meta },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some(error => error.type === "DECK_REQUIREMENTS_NOT_MET")).toBe(true);
  });

  it("conserve les erreurs de validation dans le calcul d'éligibilité", () => {
    const input = {
      investigator: missing.investigator_code,
      slots: missing.slots,
      tabooId: missing.taboo_id,
      selections: [],
      original: { meta: missing.meta },
    };
    const normal = validateArkhamDeck(input);
    const eligible = validateArkhamDeck({ ...input, eligibilityOnly: true });
    expect(eligible.errors).toEqual(normal.errors);
    expect(eligible.valid).toBe(normal.valid);
  });

  it("contrôle la collection et l'expérience à la création", () => {
    const result = validateArkhamDeck({
      investigator: learning.investigator_code,
      slots: learning.slots,
      tabooId: learning.taboo_id,
      selections: [],
      original: { meta: learning.meta },
      packs: [],
      initial: true,
    });
    expect(result.collectionErrors.some(error => error.includes("collection"))).toBe(true);
    expect(result.collectionErrors.some(error => error.includes("XP"))).toBe(true);
  });

  it("refuse une carte absente des métadonnées", () => {
    expect(() => validateArkhamDeck({
      investigator: base.investigator_code,
      slots: { inconnu: 1 },
      tabooId: null,
      selections: [],
    })).toThrow("Carte absente");
  });
});
