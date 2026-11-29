import { PROMETHEUS } from "./adresses";

// Ce que Prometheus sait, lu par son API comme le ferait Grafana.

async function lire<T>(chemin: string): Promise<T> {
  const reponse = await fetch(`${PROMETHEUS}${chemin}`, { signal: AbortSignal.timeout(10_000) });
  if (!reponse.ok) throw new Error(`Prometheus répond ${reponse.status} sur ${chemin}`);
  return ((await reponse.json()) as { data: T }).data;
}

/** La valeur actuelle d'une mesure ; `undefined` tant que Prometheus ne l'a jamais relevée. */
export async function valeur(requete: string): Promise<number | undefined> {
  const data = await lire<{ result: { value: [number, string] }[] }>(`/api/v1/query?query=${encodeURIComponent(requete)}`);
  return data.result.length > 0 ? Number(data.result[0].value[1]) : undefined;
}

/** Chaque cible que Prometheus interroge, et si la dernière visite a réussi. */
export async function cibles(): Promise<{ job: string; sante: string }[]> {
  const data = await lire<{ activeTargets: { labels: { job: string }; health: string }[] }>("/api/v1/targets");
  return data.activeTargets.map((c) => ({ job: c.labels.job, sante: c.health }));
}

/** Les règles d'alerte chargées, et si leur dernière évaluation s'est bien passée. */
export async function regles(): Promise<{ nom: string; sante: string }[]> {
  const data = await lire<{ groups: { rules: { name: string; health: string }[] }[] }>("/api/v1/rules");
  return data.groups.flatMap((g) => g.rules.map((r) => ({ nom: r.name, sante: r.health })));
}

/** Les alertes en préparation (« pending ») ou déclenchées (« firing »). */
export async function alertes(): Promise<{ nom: string; etat: string }[]> {
  const data = await lire<{ alerts: { labels: { alertname: string }; state: string }[] }>("/api/v1/alerts");
  return data.alerts.map((a) => ({ nom: a.labels.alertname, etat: a.state }));
}
