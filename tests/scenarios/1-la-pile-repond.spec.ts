import { expect, test } from "@playwright/test";
import { ALERTMANAGER, GRAFANA } from "../support/adresses";
import { alertes, cibles, regles, valeur } from "../support/supervision";

// Scénario 1 — la pile répond.
//
// Rien n'est encore créé : on vérifie que chaque pièce est là et parle aux autres.
// C'est ce qu'un seul appel à /healthz ne dit pas.

test.describe("La pile répond", () => {
  test("Ytosign répond, et sa base avec lui", async ({ request }) => {
    // /healthz ne répond 200 que si la base répond aussi.
    expect((await request.get("/healthz")).status()).toBe(200);
  });

  test("l'API est décrite, et fermée à qui n'a pas de clé", async ({ request }) => {
    const description = await request.get("/api/v1/openapi.json");
    expect(description.status(), "l'API est ouverte dans cette pile (API_ENABLED)").toBe(200);
    const { openapi, paths } = await description.json();
    expect(openapi).toMatch(/^3\./);
    expect(Object.keys(paths)).toEqual(expect.arrayContaining(["/account", "/envelopes"]));

    const sansCle = await request.get("/api/v1/account");
    expect(sansCle.status()).toBe(401);
    expect(sansCle.headers()["www-authenticate"]).toContain("Bearer");

    // Une clé bien formée mais inconnue reçoit la même réponse qu'une absence de clé.
    const cleInconnue = await request.get("/api/v1/account", { headers: { Authorization: `Bearer ytsk_${"A".repeat(43)}` } });
    expect(cleInconnue.status()).toBe(401);
  });

  test("la supervision voit toute la pile", async () => {
    const attendues = ["alertmanager", "blackbox", "postgres", "prometheus", "serveur", "ytosign-http"];
    expect((await cibles()).map((c) => c.job).sort()).toEqual(attendues);

    // Prometheus passe toutes les 15 secondes : on lui laisse le temps d'un tour ou deux.
    await expect
      .poll(async () => (await cibles()).filter((c) => c.sante !== "up").map((c) => c.job), {
        timeout: 90_000,
        message: "cibles que Prometheus n'arrive pas à interroger",
      })
      .toEqual([]);

    // La sonde visite Ytosign de l'extérieur, l'exportateur regarde la base de l'intérieur.
    await expect.poll(() => valeur('probe_success{job="ytosign-http"}'), { timeout: 60_000 }).toBe(1);
    await expect.poll(() => valeur("pg_up"), { timeout: 60_000 }).toBe(1);
  });

  test("les règles d'alerte sont chargées, et Ytosign n'en déclenche aucune", async () => {
    const noms = (await regles()).map((r) => r.nom);
    expect(noms).toEqual(expect.arrayContaining(["YtosignInjoignable", "YtosignLent", "PostgresInjoignable", "MesuresInterrompues"]));

    // Une règle mal écrite se charge parfois, puis échoue à chaque évaluation.
    await expect
      .poll(async () => (await regles()).filter((r) => r.sante !== "ok").map((r) => r.nom), {
        timeout: 60_000,
        message: "règles dont l'évaluation échoue",
      })
      .toEqual([]);

    const sonnent = (await alertes()).map((a) => a.nom);
    expect(sonnent).not.toContain("YtosignInjoignable");
    expect(sonnent).not.toContain("PostgresInjoignable");
  });

  test("Alertmanager et Grafana sont en vie", async ({ request }) => {
    expect((await request.get(`${ALERTMANAGER}/-/healthy`)).status()).toBe(200);

    const grafana = await request.get(`${GRAFANA}/api/health`);
    expect(grafana.status()).toBe(200);
    expect((await grafana.json()).database).toBe("ok");
  });
});
