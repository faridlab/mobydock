/**
 * Injectable HTTP transport (fetch-compatible).
 *
 * Generated API clients call `httpRequest`, which defaults to the global
 * `fetch`. An application overrides it once at startup with any fetch-compatible
 * client (e.g. `ky`, which extends fetch) to reuse its auth/refresh/error
 * pipeline:
 *
 *   import ky from 'ky';
 *   import { setHttpRequest } from '@/generated/shared/http';
 *   setHttpRequest((input, init) => ky(input as string, init));
 *
 * @module shared/http
 */

export type HttpRequestFn = (input: string, init?: RequestInit) => Promise<Response>;

let _request: HttpRequestFn = (input, init) => fetch(input, init);

/** Override the transport used by every generated API client. */
export function setHttpRequest(fn: HttpRequestFn): void {
  _request = fn;
}

/** Perform an HTTP request through the configured transport. */
export function httpRequest(input: string, init?: RequestInit): Promise<Response> {
  return _request(input, init);
}
