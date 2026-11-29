import { execFileSync } from "node:child_process";
import path from "node:path";

const DEPLOY = path.resolve(__dirname, "..", "..", "deploy");

/**
 * Lance « docker compose » sur la pile locale, depuis deploy/, et rend ce que la
 * commande a écrit. L'entrée standard est fermée : sans cela, « exec » attendrait
 * un clavier.
 */
export function compose(...args: string[]): string {
  return execFileSync("docker", ["compose", "-f", "compose.local.yaml", ...args], {
    cwd: DEPLOY,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}
