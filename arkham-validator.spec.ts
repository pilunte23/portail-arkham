import { beforeAll, describe, expect, it, vi } from "vitest";
import cardData from "@test/fixtures/stubs/all_card.json";
import metadata from "@test/fixtures/stubs/metadata.json";
import version from "@test/fixtures/stubs/data_version.json";
import base from "@test/fixtures/decks/validation/base_case.json";
import learning from "@test/fixtures/decks/validation/forced_learning.json";
import missing from "@test/fixtures/decks/validation/required_replacements_invalid.json";
import { initializeValidator, validateArkhamDeck } from "./arkham-validator";

describe("Adaptateur Arkham.build", () => {
  beforeAll(async () => {
    vi.stubGlobal("fetch", async (input: string) => {
      const data = input.includes("/version/") ? version :
        input.includes("/metadata/") ? metadata : cardData;
      return new Response(JSON.stringify(data), { status: 200 });
    });
    await initializeValidator();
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
