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
  return `${SHARE_ORIGIN}/backend-anon/share/${shareId}`;
}

interface ErrorDetail {
  message?: string;
  code?: string;
}

async function readErrorDetail(response: Response): Promise<ErrorDetail> {
  try {
    const parsed: unknown = JSON.parse(await response.text());
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    const detail = (parsed as { detail?: unknown }).detail;
    if (typeof detail === "string") {
      return { message: detail };
    }
    if (detail && typeof detail === "object") {
      const record = detail as { message?: unknown; code?: unknown };
      return {
        message: typeof record.message === "string" ? record.message : undefined,
        code: typeof record.code === "string" ? record.code : undefined,
      };
    }
  } catch {
    // Non-JSON error pages (for example Cloudflare HTML) fall through.
  }
  return {};
}

async function statusError(response: Response): Promise<ShareError> {
  const detail = await readErrorDetail(response);
  const detailText = detail.message ?? detail.code;
  if (response.status === 404) {
    return new ShareError(
      "not-found",
      detailText
        ? `This share link is unavailable: ${detailText}`
        : "This share link is unavailable: it was deleted, revoked, or never public",
    );
  }
  if (response.status === 403) {
    return new ShareError(
      "blocked",
      `chatgpt.com refused the request: the share may be private, or bot protection blocked it${
        detailText ? ` (${detailText})` : ""
      }`,
    );
  }
  if (response.status === 429) {
    return new ShareError(
      "rate-limited",
      `chatgpt.com rate-limited the request; try again later${
        detailText ? ` (${detailText})` : ""
      }`,
    );
  }
  return new ShareError(
    "network",
    `chatgpt.com returned HTTP ${response.status}${
      detailText ? ` (${detailText})` : ""
    }`,
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Fetches the JSON payload for a public share.
 *
 * The share page's `.data` route now only carries an empty shell; the
 * conversation is served by the anonymous share API as plain JSON.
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
        accept: "application/json, text/plain;q=0.9, */*;q=0.8",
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
    throw await statusError(response);
  }

  const body = await response.text();
  if (!body.trimStart().startsWith("{")) {
    throw new ShareError(
      "format-changed",
      "chatgpt.com returned an unexpected payload for this share link",
    );
  }
  return body;
}
