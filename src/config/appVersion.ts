import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function readPackageVersion(): string {
  try {
    const raw = readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === 'string' && parsed.version.trim() !== '') {
      return parsed.version.trim();
    }
  } catch {
    // Repli silencieux : la version ne doit jamais empêcher le démarrage du service.
  }
  return '0.0.0';
}

/**
 * Version applicative du backend, indépendante de la version du frontend.
 * Priorité à la variable d'environnement `APP_VERSION`, sinon version de `package.json`.
 */
export function resolveAppVersion(value: string | undefined = process.env.APP_VERSION): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : readPackageVersion();
}

export const APP_VERSION: string = resolveAppVersion();
export const DEFAULT_USER_AGENT = `LogPoseMap/${APP_VERSION} (https://logposemap.local)`;

export function resolveUserAgent(
  value: string | undefined,
  fallback: string = DEFAULT_USER_AGENT,
): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}
