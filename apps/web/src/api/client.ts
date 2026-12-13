import type { ApiErrorBody } from '@pennypeak/shared';
import { deviceRequest } from '../device/deviceClient';
import { getStorageMode } from '../device/storageMode';

// Same-origin by default: Vercel (production) and the Vite dev server (local) forward /api to the API.
const BASE_URL = import.meta.env.VITE_API_URL ?? '/api/v1';

/** An error returned by the API in the standard ApiErrorBody shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
  }
}

interface RequestOptions {
  body?: unknown;
  /** Access token, sent as a Bearer header. */
  token?: string;
}

const TIMEOUT_MS = 20_000;
/** File uploads (spreadsheets, scans) are given longer on slow connections. */
const UPLOAD_TIMEOUT_MS = 90_000;

export type ApiMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/**
 * Every screen asks through here. On a device the question is answered by the on-device API
 * (docs/adr/060-storage-modes.md); otherwise it goes to the server. Same paths, same answers.
 */
async function request<T>(method: ApiMethod, path: string, options: RequestOptions): Promise<T> {
  if (getStorageMode() === 'device') {
    return deviceRequest<T>(method, path, options.body);
  }
  return cloudRequest<T>(method, path, options);
}

async function cloudRequest<T>(
  method: ApiMethod,
  path: string,
  options: RequestOptions,
): Promise<T> {
  const headers: Record<string, string> = {};
  const isForm = options.body instanceof FormData;
  // A form (file upload) sets its own Content-Type with the multipart boundary.
  if (options.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  // A hung connection must end in an error the user can retry, not an endless spinner.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal: controller.signal,
      // Sends the HttpOnly refresh cookie to the auth endpoints.
      credentials: 'include',
      ...(options.body !== undefined
        ? { body: isForm ? (options.body as FormData) : JSON.stringify(options.body) }
        : {}),
    });
  } catch {
    if (controller.signal.aborted) {
      throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer. Please try again.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.');
  } finally {
    clearTimeout(timer);
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      response.status,
      error?.code ?? `HTTP_${response.status}`,
      error?.message ?? 'Something went wrong. Please try again.',
      error?.details,
    );
  }
  return data as T;
}

export function apiGet<T>(path: string, token?: string): Promise<T> {
  return request<T>('GET', path, token ? { token } : {});
}

export function apiSend<T>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  token?: string,
): Promise<T> {
  // Most DELETEs name what to remove in the address and send nothing. Deleting the account is the
  // exception: it carries the password, and without the body the server cannot check it.
  // The other methods send an empty object when no body is given.
  const payload = body === undefined && method !== 'DELETE' ? {} : body;
  return request<T>(method, path, {
    ...(payload !== undefined ? { body: payload } : {}),
    ...(token ? { token } : {}),
  });
}

export function apiPost<T>(path: string, body: unknown = {}, token?: string): Promise<T> {
  return apiSend<T>('POST', path, body, token);
}

/**
 * Always the PennyPeak server, whatever this device is set to. Moving data between a device and
 * the cloud needs to talk to the cloud while the app is still in device mode.
 */
export function cloudApi<T>(
  method: ApiMethod,
  path: string,
  body?: unknown,
  token?: string,
): Promise<T> {
  return cloudRequest<T>(method, path, {
    ...(body !== undefined ? { body } : {}),
    ...(token ? { token } : {}),
  });
}
