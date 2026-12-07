import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { YTOSIGN } from "../support/adresses";
import { attendre, codeSuivant, lienDeConfirmation, lienDInvitation, messagesPour } from "../support/courrier";

// Scénario 2 — un document envoyé par l'API est signé et scellé.
//
// Le parcours d'un programme client, de bout en bout : il crée l'enveloppe par
// l'API, une personne signe depuis son e-mail, le programme récupère le PDF scellé
// et sa preuve. Chaque pièce de la pile y passe : l'application, la base, le
// volume des documents, les e-mails.

/** Une adresse neuve à chaque passage : la pile peut resservir sans collision. */
function adresse(nom: string): string {
  return `${nom}.${Date.now().toString(36)}${randomBytes(3).toString("hex")}@labo.test`;
}

/** Un contrat de deux pages, fabriqué sur place : aucun fichier à garder dans le dépôt. */
async function contrat(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const police = await document.embedFont(StandardFonts.Helvetica);
  for (let numero = 1; numero <= 2; numero++) {
    const page = document.addPage([595.28, 841.89]);
    page.drawText("Contrat d'essai du labo", { x: 56, y: 780, size: 18, font: police });
    page.drawText(`Page ${numero}`, { x: 56, y: 756, size: 11, font: police });
  }
  return Buffer.from(await document.save());
}

test("un document envoyé par l'API est signé, scellé, et sa preuve se relit", async ({ page, request, browser }) => {
  const proprietaire = { nom: "Compte du labo", email: adresse("proprietaire"), motDePasse: randomBytes(18).toString("base64url") };
  const signataire = { nom: "Awa Ndiaye", email: adresse("awa") };
  const copie = { nom: "Service juridique", email: adresse("juridique") };

  // Une clé ne se crée que dans l'interface : c'est une personne qui l'accorde à un programme.
  const cle = await test.step("créer un compte, puis une clé d'API, dans l'interface", async () => {
    await page.goto("/signup");
    await page.getByLabel("Nom complet").fill(proprietaire.nom);
    await page.getByLabel("Adresse e-mail").fill(proprietaire.email);
    await page.getByLabel("Mot de passe").fill(proprietaire.motDePasse);
    await page.getByRole("button", { name: "Créer un compte" }).click();
    await expect(page).toHaveURL(/\/envelopes$/);

    // Un compte neuf confirme d'abord son adresse : avant, il n'envoie rien et n'a pas l'API.
    await page.goto(await lienDeConfirmation(proprietaire.email));
    await page.getByRole("button", { name: "Confirmer mon adresse" }).click();
    await expect(page).toHaveURL(/\/envelopes\?confirmed=1$/);

    await page.getByRole("link", { name: "Clés d'API" }).click();
    await expect(page).toHaveURL(/\/settings\/api-keys$/);
    await page.getByLabel("Libellé").fill("Essais du labo");
    await page.getByRole("button", { name: "Créer la clé" }).click();
    const nouvelleCle = page.getByLabel("Nouvelle clé d'API");
    await expect(nouvelleCle).toHaveValue(/^ytsk_[A-Za-z0-9_-]{43}$/);
    return nouvelleCle.inputValue();
  });

  // À partir d'ici, le programme client : plus de navigateur, une clé dans un en-tête.
  const entetes = { Authorization: `Bearer ${cle}` };
  const api = (chemin: string) => `/api/v1${chemin}`;

  await test.step("la clé ouvre l'API, pour ce compte et lui seul", async () => {
    const compte = await request.get(api("/account"), { headers: entetes });
    expect(compte.status()).toBe(200);
    expect((await compte.json()).email).toBe(proprietaire.email);
  });

  const enveloppe = await test.step("créer l'enveloppe ; la même demande répétée n'en crée pas une seconde", async () => {
    const demande = {
      headers: { ...entetes, "Idempotency-Key": randomUUID() },
      data: { title: "Contrat d'essai du labo", message: "Merci de signer." },
    };
    const premiere = await request.post(api("/envelopes"), demande);
    expect(premiere.status()).toBe(201);
    const { id } = await premiere.json();

    // Un client qui n'a pas reçu la réponse renvoie sa demande : il doit retrouver la même enveloppe.
    const repetee = await request.post(api("/envelopes"), demande);
    expect(repetee.status()).toBe(200);
    expect(repetee.headers()["idempotency-replayed"]).toBe("true");
    expect((await repetee.json()).id).toBe(id);
    return id as string;
  });

  await test.step("joindre le PDF, désigner un signataire et une copie, placer la case, envoyer", async () => {
    const document = await request.put(api(`/envelopes/${enveloppe}/document`), {
      headers: entetes,
      multipart: { document: { name: "contrat.pdf", mimeType: "application/pdf", buffer: await contrat() } },
    });
    expect(document.ok(), await document.text()).toBe(true);

    const ajoute = await request.post(api(`/envelopes/${enveloppe}/recipients`), {
      headers: entetes,
      data: { name: signataire.nom, email: signataire.email, role: "signer" },
    });
    expect(ajoute.ok(), await ajoute.text()).toBe(true);
    const idSignataire = (await ajoute.json()).id;

    const enCopie = await request.post(api(`/envelopes/${enveloppe}/recipients`), {
      headers: entetes,
      data: { name: copie.nom, email: copie.email, role: "viewer" },
    });
    expect(enCopie.ok(), await enCopie.text()).toBe(true);

    // La case de signature : en bas à droite de la page 2, en fractions de la page.
    const cases = await request.put(api(`/envelopes/${enveloppe}/fields`), {
      headers: entetes,
      data: { fields: [{ recipientId: idSignataire, page: 2, x: 0.55, y: 0.8, width: 0.3, height: 0.07 }] },
    });
    expect(cases.ok(), await cases.text()).toBe(true);

    const envoi = await request.post(api(`/envelopes/${enveloppe}/send`), { headers: entetes });
    expect(envoi.ok(), await envoi.text()).toBe(true);
  });

  // La personne qui signe n'a pas de compte : elle n'a que son e-mail. Un navigateur neuf, sans session.
  await test.step("le signataire ouvre son e-mail, demande son code et signe", async () => {
    const lien = await lienDInvitation(signataire.email);
    // Le lien est construit avec APP_URL : s'il ne mène pas à la pile, c'est le réglage qui est faux.
    expect(lien.startsWith(`${YTOSIGN}/s/`), `le lien de l'e-mail mène à la pile (${lien.split("/s/")[0]})`).toBe(true);

    const session = await browser.newContext({ locale: "fr-FR" });
    const ceremonie = await session.newPage();
    try {
      await ceremonie.goto(lien);
      await expect(ceremonie.getByRole("heading", { level: 1 })).toBeVisible();

      const dejaRecus = messagesPour(signataire.email).length;
      await ceremonie.getByRole("button", { name: /Recevoir le code|Renvoyer un code/ }).click();
      await expect(ceremonie.getByText("Code envoyé. Il est valable 10 minutes.")).toBeVisible();
      await ceremonie.getByLabel("Code à 6 chiffres").fill(await codeSuivant(signataire.email, dejaRecus));

      // Tracer une signature à la souris, une fois le document affiché en entier.
      const zone = ceremonie.getByTestId("signature-canvas");
      await expect(zone).toBeVisible();
      await expect(ceremonie.locator("[data-page]").first()).toBeVisible();
      await expect(ceremonie.locator("[data-page]:not([data-ready])")).toHaveCount(0);
      await zone.scrollIntoViewIfNeeded();
      const cadre = (await zone.boundingBox())!;
      const hauteur = cadre.y + cadre.height * 0.55;
      await ceremonie.mouse.move(cadre.x + 30, hauteur);
      await ceremonie.mouse.down();
      for (let i = 1; i <= 12; i++) await ceremonie.mouse.move(cadre.x + 30 + i * 16, hauteur + Math.sin(i) * 18, { steps: 2 });
      await ceremonie.mouse.up();

      await ceremonie.getByRole("checkbox").check();
      await ceremonie.getByRole("button", { name: "Signer", exact: true }).click();
      await expect(ceremonie.getByText(/Merci, votre signature est enregistrée/)).toBeVisible();
    } finally {
      await session.close();
    }
  });

  const terminee = await test.step("l'API voit l'enveloppe terminée", async () => {
    await expect
      .poll(async () => (await (await request.get(api(`/envelopes/${enveloppe}`), { headers: entetes })).json()).status, {
        timeout: 30_000,
        message: "l'enveloppe reste en cours : le scellement n'a pas abouti",
      })
      .toBe("completed");

    const lue = await (await request.get(api(`/envelopes/${enveloppe}`), { headers: entetes })).json();
    expect(lue.pageCount).toBe(2);
    expect(lue.recipients.map((d: { email: string; role: string; status: string }) => [d.email, d.role, d.status])).toEqual([
      [signataire.email, "signer", "signed"],
      [copie.email, "viewer", "notified"],
    ]);
    return lue as { finalSha256: string };
  });

  await test.step("le PDF scellé est bien celui que l'API annonce", async () => {
    const scelle = await request.get(api(`/envelopes/${enveloppe}/final-document`), { headers: entetes });
    expect(scelle.status()).toBe(200);
    const octets = await scelle.body();
    expect(octets.subarray(0, 5).toString()).toBe("%PDF-");
    // L'empreinte calculée ici sur le fichier reçu doit être celle que Ytosign a enregistrée.
    expect(createHash("sha256").update(octets).digest("hex")).toBe(terminee.finalSha256);
  });

  await test.step("le journal de preuve est complet et sa chaîne tient", async () => {
    const journal = await (await request.get(api(`/envelopes/${enveloppe}/events`), { headers: entetes })).json();
    expect(journal.chain).toMatchObject({ valid: true, count: journal.events.length });

    const types: string[] = journal.events.map((e: { type: string }) => e.type);
    const ordre = ["envelope.created", "envelope.sent", "recipient.signed", "envelope.completed"].map((type) => types.indexOf(type));
    expect(ordre, `événements dans l'ordre attendu (${types.join(" > ")})`).toEqual([...ordre].sort((a, b) => a - b));
    expect(ordre).not.toContain(-1);

    // L'envoi est attribué à la clé d'API, pas à une personne.
    expect(journal.events.find((e: { type: string }) => e.type === "envelope.sent").actor).toMatch(/^api_key:/);
  });

  await test.step("le destinataire en copie reçoit le document à la fin", async () => {
    await attendre(copie.email, () => true);
  });
});
