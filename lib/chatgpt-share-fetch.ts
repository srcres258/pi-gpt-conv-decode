import { ShareError } from "./chatgpt-share.ts";

export const SHARE_ORIGIN = "https://chatgpt.com";
export const DEFAULT_TIMEOUT_MS = 20_000;

export interface FetchShareOptions {
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Aborted when the calling tool or command is cancelled. */
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function shareDataUrl(shareId: string): string {
  return `${SHARE_ORIGIN}/share/${shareId}.data`;
}

function statusError(status: number): ShareError {
  if (status === 404) {
    return new ShareError(
      "not-found",
      "This share link is unavailable: it was deleted, revoked, or never public",
    );
  }
  if (status === 403) {
    return new ShareError(
      "blocked",
      "chatgpt.com refused the request: the share may be private, or bot protection blocked it",
    );
  }
  if (status === 429) {
    return new ShareError(
      "rate-limited",
      "chatgpt.com rate-limited the request; try again later",
    );
  }
  return new ShareError("network", `chatgpt.com returned HTTP ${status}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Fetches the React Router data payload for a public share.
 *
 * The page itself is SSR HTML; `<share-id>.data` returns the same loader data
 * in a turbo-stream document without requiring authentication.
 */
export async function fetchShareData(
  shareId: string,
  options: FetchShareOptions = {},
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  let response: Response;
  try {
    response = await fetchImpl(shareDataUrl(shareId), {
      signal,
      headers: {
        accept: "text/x-script,text/html;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new ShareError("cancelled", "The share request was cancelled");
    }
    if (timeout.aborted) {
      throw new ShareError(
        "timeout",
        `Fetching the share timed out after ${timeoutMs} ms`,
      );
    }
    throw new ShareError(
      "network",
      `Could not reach chatgpt.com: ${errorMessage(error)}`,
    );
  }

  if (!response.ok) {
    throw statusError(response.status);
  }

  const body = await response.text();
  if (!body.trimStart().startsWith("[")) {
    throw new ShareError(
      "format-changed",
      "chatgpt.com returned an unexpected payload for this share link",
    );
  }
  return body;
}
