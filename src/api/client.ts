import type { components } from './types.gen.js';

export type ApiSpace = components['schemas']['Space'];
export type ApiEntry = components['schemas']['Entry'];
export type ApiGlobal = components['schemas']['Global'];
export type ApiPin = components['schemas']['Pin'];
export type ApiAsset = components['schemas']['Asset'];
export type ApiRedirect = components['schemas']['Redirect'];
export type ApiSchemaVersion = components['schemas']['SchemaVersion'];
export type ApiSchemaPushResult = components['schemas']['SchemaPushResult'];
export type ApiSchemaChange = components['schemas']['SchemaChange'];
export type TokenScope = components['schemas']['TokenScope'];

export const API_VERSION = 'v1';

export interface ClientOptions {
    /** Base URL of the CMS, e.g. `https://talored.ddev.site`. A trailing `/v1` is tolerated. */
    apiUrl: string;
    token: string;
    fetch?: typeof fetch;
}

export class TaloredApiError extends Error {
    override name = 'TaloredApiError';

    constructor(
        message: string,
        readonly status: number | null,
        readonly body: unknown = null,
    ) {
        super(message);
    }
}

/** `https://cms.example/v1/` → `https://cms.example` */
export function normalizeApiUrl(apiUrl: string): string {
    return apiUrl.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
}

const TLS_CODES = new Set([
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'CERT_HAS_EXPIRED',
    'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/**
 * Minimal JSON client for the Talored API. Every error carries a message that
 * says what to do (wrong token, wrong scope, TLS with ddev, …).
 */
export class TaloredClient {
    readonly baseUrl: string;
    private readonly fetchImpl: typeof fetch;

    constructor(private readonly options: ClientOptions) {
        this.baseUrl = normalizeApiUrl(options.apiUrl);
        this.fetchImpl = options.fetch ?? globalThis.fetch;
    }

    async get<T>(
        path: string,
        query: Record<string, string | number | undefined | null> = {},
    ): Promise<{ status: number; body: T }> {
        const url = new URL(`${this.baseUrl}/${API_VERSION}${path}`);

        for (const [key, value] of Object.entries(query)) {
            if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
        }

        return this.request<T>(url, { method: 'GET' });
    }

    async post<T>(
        path: string,
        body: unknown,
        acceptStatus: number[] = [],
    ): Promise<{ status: number; body: T }> {
        const url = new URL(`${this.baseUrl}/${API_VERSION}${path}`);

        return this.request<T>(
            url,
            {
                method: 'POST',
                body: JSON.stringify(body),
                headers: { 'Content-Type': 'application/json' },
            },
            acceptStatus,
        );
    }

    private async request<T>(
        url: URL,
        init: RequestInit,
        acceptStatus: number[] = [],
    ): Promise<{ status: number; body: T }> {
        let response: Response;

        try {
            response = await this.fetchImpl(url, {
                ...init,
                headers: {
                    Accept: 'application/json',
                    Authorization: `Bearer ${this.options.token}`,
                    'User-Agent': '@talored/astro',
                    ...(init.headers as Record<string, string> | undefined),
                },
            });
        } catch (error) {
            throw networkError(url, error);
        }

        const text = await response.text();
        let body: unknown = null;

        try {
            body = text === '' ? null : JSON.parse(text);
        } catch {
            body = text;
        }

        if (response.ok || acceptStatus.includes(response.status)) {
            return { status: response.status, body: body as T };
        }

        throw httpError(url, response.status, body);
    }
}

function networkError(url: URL, error: unknown): TaloredApiError {
    const cause = (error as { cause?: { code?: string; message?: string } })?.cause;
    const code = cause?.code ?? (error as { code?: string })?.code;

    if (code && TLS_CODES.has(code)) {
        return new TaloredApiError(
            `TLS error talking to ${url.origin} (${code}). For a local ddev CMS, let Node trust the mkcert CA:\n` +
                `  NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"`,
            null,
        );
    }

    const detail = cause?.message ?? (error instanceof Error ? error.message : String(error));

    return new TaloredApiError(
        `Could not reach the Talored API at ${url.origin}: ${detail}. Check TALORED_API_URL.`,
        null,
    );
}

function httpError(url: URL, status: number, body: unknown): TaloredApiError {
    const serverMessage =
        body && typeof body === 'object' && 'message' in body
            ? String((body as { message: unknown }).message)
            : '';
    const where = `${url.pathname}${url.search}`;

    switch (status) {
        case 401:
            return new TaloredApiError(
                `The Talored API rejected the token (401 on ${where}). Check the token is complete, not revoked and belongs to this CMS.`,
                status,
                body,
            );
        case 403:
            return new TaloredApiError(
                `The token's scope does not allow ${where} (403)${serverMessage ? `: ${serverMessage}` : ''}. ` +
                    'Builds need a delivery or preview token (TALORED_TOKEN), schema push a management token (TALORED_MANAGEMENT_TOKEN).',
                status,
                body,
            );
        case 404:
            return new TaloredApiError(
                `Not found (404 on ${where})${serverMessage ? `: ${serverMessage}` : ''}.`,
                status,
                body,
            );
        case 410:
            return new TaloredApiError(
                `This content state is older than the space's version retention and can no longer be built (410 on ${where})${serverMessage ? `: ${serverMessage}` : ''}. ` +
                    'Build the current release instead (leave TALORED_RELEASE / TALORED_REVISION empty), or publish again.',
                status,
                body,
            );
        case 422:
            return new TaloredApiError(
                `The Talored API refused the request (422 on ${where}): ${serverMessage}${formatValidationErrors(body)}`,
                status,
                body,
            );
        case 429:
            return new TaloredApiError(
                `Rate limit of the token exceeded (429 on ${where}). Try again in a minute.`,
                status,
                body,
            );
        default:
            return new TaloredApiError(
                `The Talored API answered ${status} on ${where}${serverMessage ? `: ${serverMessage}` : ''}.`,
                status,
                body,
            );
    }
}

export function formatValidationErrors(body: unknown): string {
    if (!body || typeof body !== 'object' || !('errors' in body)) return '';

    const errors = (body as { errors: Record<string, string[]> }).errors;

    return Object.entries(errors)
        .map(([key, messages]) => `\n  - ${key}: ${messages.join(' ')}`)
        .join('');
}
