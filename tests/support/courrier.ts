import { expect } from "@playwright/test";
import { compose } from "./pile";

// Dans la pile locale, Ytosign n'envoie aucun e-mail : il les écrit en fichiers
// dans /data/outbox (réglage MAIL_TRANSPORT=file). Les scénarios y lisent le lien
// d'invitation et le code de signature, comme un destinataire lirait sa boîte.

export interface Message {
  a: string;
  objet: string;
  texte: string;
  piecesJointes: number;
}

// Un caractère qui n'apparaît dans aucun e-mail, écrit entre deux fichiers.
const SEPARATEUR = "\u001e";

/** Tous les e-mails écrits par Ytosign, du plus ancien au plus récent. */
export function messages(): Message[] {
  const brut = compose(
    "exec",
    "-T",
    "ytosign",
    "sh",
    "-c",
    'for f in /data/outbox/*.json; do [ -f "$f" ] || continue; cat "$f"; printf "\\036"; done',
  );
  return brut
    .split(SEPARATEUR)
    .map((fichier) => fichier.trim())
    .filter(Boolean)
    .map((fichier) => {
      const m = JSON.parse(fichier) as { to: string; subject: string; text: string; attachments?: unknown[] };
      return { a: m.to, objet: m.subject, texte: m.text, piecesJointes: (m.attachments ?? []).length };
    });
}

export function messagesPour(adresse: string): Message[] {
  return messages().filter((m) => m.a === adresse.toLowerCase());
}

/** Attend un e-mail pour cette adresse ; `apres` écarte ceux qui étaient déjà là. */
export async function attendre(adresse: string, convient: (m: Message) => boolean, apres = 0): Promise<Message> {
  let trouve: Message | undefined;
  await expect
    .poll(
      () => {
        trouve = messagesPour(adresse).slice(apres).filter(convient).pop();
        return trouve !== undefined;
      },
      { timeout: 30_000, message: `aucun e-mail attendu pour ${adresse}` },
    )
    .toBe(true);
  return trouve!;
}

/** Le lien personnel que Ytosign envoie à un destinataire. */
export async function lienDInvitation(adresse: string): Promise<string> {
  const lien = /https?:\/\/\S+\/s\/[A-Za-z0-9_-]{43}/;
  const message = await attendre(adresse, (m) => lien.test(m.texte));
  return message.texte.match(lien)![0];
}

/** Le lien qui confirme l'adresse d'un compte, envoyé à l'inscription. */
export async function lienDeConfirmation(adresse: string): Promise<string> {
  const lien = /https?:\/\/\S+\/confirm\/[A-Za-z0-9_-]{43}/;
  const message = await attendre(adresse, (m) => lien.test(m.texte));
  return message.texte.match(lien)![0];
}

/** Le code à six chiffres, envoyé quand le destinataire le demande sur la page de signature. */
export async function codeSuivant(adresse: string, apres: number): Promise<string> {
  const message = await attendre(adresse, (m) => /^(Votre code|Your code)/.test(m.objet), apres);
  return message.objet.match(/\d{6}/)![0];
}
