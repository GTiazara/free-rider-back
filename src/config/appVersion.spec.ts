import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION, DEFAULT_USER_AGENT, resolveAppVersion, resolveUserAgent } from './appVersion';

describe('appVersion', () => {
  const pkg = JSON.parse(
    readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'),
  ) as { version: string };

  it('lit la version backend depuis package.json par défaut', () => {
    expect(resolveAppVersion('')).toBe(pkg.version);
    expect(resolveAppVersion('   ')).toBe(pkg.version);
  });

  it('utilise APP_VERSION quand la variable est définie', () => {
    expect(resolveAppVersion(' 0.9.0 ')).toBe('0.9.0');
  });

  it('expose la version applicative du backend', () => {
    expect(APP_VERSION).toBe((process.env.APP_VERSION ?? '').trim() || pkg.version);
  });

  it('construit le User-Agent par défaut à partir de la version backend', () => {
    expect(DEFAULT_USER_AGENT).toBe(`LogPoseMap/${APP_VERSION} (https://logposemap.local)`);
  });

  it('privilégie un User-Agent personnalisé non vide sinon le défaut', () => {
    expect(resolveUserAgent(' LogPoseMap/Test ')).toBe('LogPoseMap/Test');
    expect(resolveUserAgent('')).toBe(DEFAULT_USER_AGENT);
    expect(resolveUserAgent('   ')).toBe(DEFAULT_USER_AGENT);
    expect(resolveUserAgent(undefined)).toBe(DEFAULT_USER_AGENT);
  });
});
