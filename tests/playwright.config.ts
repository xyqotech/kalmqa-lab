import { defineConfig, devices } from "@playwright/test";
import { YTOSIGN } from "./support/adresses";

// Les scénarios de la pile assemblée.
//
// Ils se jouent contre la pile locale DÉJÀ démarrée (deploy/compose.local.yaml) :
// l'image publiée de Ytosign, sa base et sa supervision, ensemble. Ils répondent à
// une seule question : une fois assemblé, tout cela fonctionne-t-il ?
//
// À lancer sur une pile jetable : ils y créent un compte et un document, et le
// dernier arrête la base quelques instants.
//
//   cd deploy && docker compose -f compose.local.yaml up -d
//   cd ../tests && npm ci && npx playwright install chromium && npx playwright test

export default defineConfig({
  testDir: "./scenarios",
  // Une seule pile pour tous, et le dernier scénario arrête la base : un seul à la
  // fois, dans l'ordre des fichiers.
  fullyParallel: false,
  workers: 1,
  // Pas de seconde chance : un scénario qui passe au deuxième essai cache un défaut.
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  globalSetup: "./support/attendre-la-pile.ts",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: YTOSIGN,
    locale: "fr-FR",
  },
});
