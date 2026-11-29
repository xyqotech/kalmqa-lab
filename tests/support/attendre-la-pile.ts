import { PROMETHEUS, YTOSIGN } from "./adresses";

// Avant le premier scénario : attendre que la pile ait fini de démarrer. Un
// scénario qui échoue parce que la base n'était pas encore prête ne dit rien.

async function repond(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(5_000) })).status === 200;
  } catch {
    return false;
  }
}

export default async function attendreLaPile() {
  const limite = Date.now() + 180_000;
  for (const url of [`${YTOSIGN}/healthz`, `${PROMETHEUS}/-/ready`]) {
    while (!(await repond(url))) {
      if (Date.now() > limite) {
        throw new Error(`La pile ne répond pas (${url}). Est-elle démarrée ? cd deploy && docker compose -f compose.local.yaml up -d`);
      }
      await new Promise((suite) => setTimeout(suite, 2_000));
    }
  }
}
