// Où joindre chaque service de la pile. Par défaut, les adresses de
// deploy/compose.local.yaml ; une variable d'environnement les remplace quand la
// pile écoute ailleurs.

export const YTOSIGN = process.env.YTOSIGN_URL ?? "http://localhost:3000";
export const PROMETHEUS = process.env.PROMETHEUS_URL ?? "http://localhost:9090";
export const ALERTMANAGER = process.env.ALERTMANAGER_URL ?? "http://localhost:9093";
export const GRAFANA = process.env.GRAFANA_URL ?? "http://localhost:3001";
