import { expect, test, type APIRequestContext } from "@playwright/test";
import { compose } from "../support/pile";
import { alertes, valeur } from "../support/supervision";

// Scénario 3 — la base tombe, puis revient.
//
// Une supervision se juge le jour d'une panne. On en provoque une vraie : la base
// est arrêtée, et on regarde si chaque maillon le dit — l'application, la sonde,
// puis la règle d'alerte. On relance ensuite la base, et tout doit revenir sans
// qu'on touche à Ytosign.
//
// Ce scénario est le dernier : il laisse la pile comme il l'a trouvée.

const SONDE = 'probe_success{job="ytosign-http"}';

/** Le code de /healthz, ou 0 si Ytosign ne répond pas du tout. */
async function sante(request: APIRequestContext): Promise<number> {
  try {
    return (await request.get("/healthz", { timeout: 10_000 })).status();
  } catch {
    return 0;
  }
}

test.describe("Panne de la base", () => {
  // Quoi qu'il arrive dans le scénario, la base est relancée.
  test.afterAll(() => {
    compose("start", "db");
  });

  test("la base arrêtée, Ytosign le dit et la supervision le voit ; relancée, tout revient", async ({ request }) => {
    test.setTimeout(360_000);

    await test.step("avant la panne, tout va bien", async () => {
      expect(await sante(request)).toBe(200);
      await expect.poll(() => valeur(SONDE), { timeout: 60_000 }).toBe(1);
    });

    await test.step("arrêter la base", async () => {
      compose("stop", "db");
    });

    await test.step("Ytosign ne se dit plus en bonne santé", async () => {
      // /login, lui, resterait à 200 : c'est pour cela que la sonde visite /healthz.
      await expect.poll(() => sante(request), { timeout: 60_000, message: "/healthz répond encore 200, base arrêtée" }).not.toBe(200);
    });

    await test.step("la sonde le voit", async () => {
      await expect.poll(() => valeur(SONDE), { timeout: 90_000 }).toBe(0);
    });

    await test.step("l'alerte se prépare", async () => {
      // La règle attend une minute avant de sonner : elle passe d'abord par « pending ».
      await expect
        .poll(async () => (await alertes()).filter((a) => a.nom === "YtosignInjoignable").map((a) => a.etat), { timeout: 90_000 })
        .toEqual([expect.stringMatching(/^(pending|firing)$/)]);
    });

    await test.step("relancer la base", async () => {
      compose("start", "db");
    });

    await test.step("tout revient, sans redémarrer Ytosign", async () => {
      await expect.poll(() => sante(request), { timeout: 120_000, message: "/healthz ne revient pas à 200" }).toBe(200);
      await expect.poll(() => valeur(SONDE), { timeout: 90_000 }).toBe(1);
      await expect
        .poll(async () => (await alertes()).filter((a) => a.nom === "YtosignInjoignable").length, { timeout: 90_000, message: "l'alerte ne retombe pas" })
        .toBe(0);
    });
  });
});
