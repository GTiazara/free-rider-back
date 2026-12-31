import { BadGatewayException, GatewayTimeoutException } from '@nestjs/common';

export interface HttpFetchOptions {
  url: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export async function fetchJsonWithTimeout<T>(options: HttpFetchOptions): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  const doFetch = options.fetchImpl ?? fetch;

  try {
    const response = await doFetch(options.url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...options.headers,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new BadGatewayException('Le service de recherche d’adresses est temporairement indisponible.');
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof BadGatewayException || error instanceof GatewayTimeoutException) {
      throw error;
    }
    if (isAbortError(error)) {
      throw new GatewayTimeoutException('Le service de recherche d’adresses a mis trop de temps à répondre.');
    }
    throw new BadGatewayException('Impossible de joindre le service de recherche d’adresses.');
  } finally {
    clearTimeout(timer);
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}
