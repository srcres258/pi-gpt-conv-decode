import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
  ShareError,
  decodeSharePayload,
  extractConversation,
  parseShareUrl,
  renderTranscript,
  type ShareConversation,
  type ShareRef,
} from "../lib/chatgpt-share.ts";
import { fetchShareData } from "../lib/chatgpt-share-fetch.ts";

const CACHE_TTL_MS = 5 * 60_000;

const SHARE_LINK_PATTERN =
  /https?:\/\/(?:chatgpt\.com|chat\.openai\.com)\/share\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const SHARE_HINT =
  "The user's message contains a ChatGPT share link. Call chatgpt_share with that URL instead of guessing its content, and pass last_turns when the user asks to trim the conversation.";

interface ShareToolDetails {
  ok: boolean;
  url: string;
  shareId?: string;
  title?: string;
  model?: string | null;
  totalTurns?: number;
  shownTurns?: number;
  messages?: number;
  chars?: number;
  truncated?: boolean;
  cached?: boolean;
  error?: { code: string; message: string };
}

const shareParameters = Type.Object({
  url: Type.String({
    description:
      "Public ChatGPT share URL, for example https://chatgpt.com/share/<uuid>",
  }),
  last_turns: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        "Include only the last N turns. A turn is one user message plus its assistant replies. " +
        "Use 1 or 2 when the user asks for the last turns or the conversation is too long; omit for the full transcript.",
    }),
  ),
  max_chars: Type.Optional(
    Type.Integer({
      minimum: 1000,
      description:
        "Upper bound for the returned transcript in characters. Default 120000. Older turns are dropped and the result is marked truncated.",
    }),
  ),
  include_reasoning: Type.Optional(
    Type.Boolean({
      description:
        "Include assistant thoughts and reasoning recaps. Default false: only visible messages are returned.",
    }),
  ),
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toErrorDetail(error: unknown): { code: string; message: string } {
  if (error instanceof ShareError) {
    return { code: error.code, message: error.message };
  }
  return { code: "unexpected", message: errorMessage(error) };
}

function parsePositiveInteger(raw: string, flag: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${flag} expects a positive integer, got "${raw}"`);
  }
  return value;
}

function parseCommandArgs(raw: string): { url: string; lastTurns?: number } {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  let url: string | undefined;
  let lastTurns: number | undefined;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token === "--last" || token === "-n") {
      const value = tokens[index + 1];
      if (!value) {
        throw new Error(`${token} requires a number, for example --last 2`);
      }
      lastTurns = parsePositiveInteger(value, token);
      index += 1;
    } else if (token.startsWith("--last=")) {
      lastTurns = parsePositiveInteger(token.slice("--last=".length), "--last");
    } else if (!url) {
      url = token;
    } else {
      throw new Error(`Unexpected argument: ${token}`);
    }
  }

  if (!url) {
    throw new Error("Usage: /gpt-share <chatgpt.com/share/...> [--last N]");
  }
  return { url, lastTurns };
}

function messageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .flatMap((part) => {
      if (!part || typeof part !== "object") {
        return [];
      }
      const record = part as { type?: unknown; text?: unknown };
      return record.type === "text" && typeof record.text === "string"
        ? [record.text]
        : [];
    })
    .join("\n");
}

export default function (pi: ExtensionAPI) {
  const cache = new Map<
    string,
    { at: number; conversation: ShareConversation }
  >();

  async function loadShare(
    ref: ShareRef,
    signal: AbortSignal | undefined,
    onProgress?: (message: string) => void,
  ): Promise<{ conversation: ShareConversation; cached: boolean }> {
    const cached = cache.get(ref.shareId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return { conversation: cached.conversation, cached: true };
    }

    onProgress?.("Fetching ChatGPT share…");
    const raw = await fetchShareData(ref.shareId, { signal });
    onProgress?.("Decoding conversation…");
    const payload = await decodeSharePayload(raw);
    const conversation = extractConversation(payload, ref);
    cache.set(ref.shareId, { at: Date.now(), conversation });
    return { conversation, cached: false };
  }

  function detailsFor(
    ref: ShareRef,
    conversation: ShareConversation,
    rendered: ReturnType<typeof renderTranscript>,
    cached: boolean,
  ): ShareToolDetails {
    return {
      ok: true,
      url: conversation.url,
      shareId: conversation.shareId,
      title: conversation.title,
      model: conversation.model,
      totalTurns: rendered.totalTurns,
      shownTurns: rendered.shownTurns,
      messages: rendered.shownMessages,
      chars: rendered.chars,
      truncated: rendered.truncated,
      cached,
    };
  }

  pi.registerTool({
    name: "chatgpt_share",
    label: "ChatGPT Share",
    description:
      "Fetch the visible transcript of a public ChatGPT share link and return it as Markdown so the agent can reason about it in the current conversation.",
    promptSnippet:
      "chatgpt_share: read a public ChatGPT share link into context",
    promptGuidelines: [
      "When the user pastes a chatgpt.com/share link, call chatgpt_share with that URL instead of guessing the conversation or asking the user to paste it.",
      "Pass last_turns (1 or 2) when the user asks to trim the conversation or when the full transcript would be too long.",
    ],
    parameters: shareParameters,
    async execute(_toolCallId, params, signal, onUpdate) {
      let ref: ShareRef | undefined;
      try {
        ref = parseShareUrl(params.url);
        const loaded = await loadShare(ref, signal, (message) => {
          onUpdate?.({
            content: [{ type: "text", text: message }],
            details: { ok: true, url: ref!.url },
          });
        });
        const rendered = renderTranscript(loaded.conversation, {
          lastTurns: params.last_turns,
          maxChars: params.max_chars,
          includeReasoning: params.include_reasoning,
        });
        return {
          content: [{ type: "text", text: rendered.text }],
          details: detailsFor(ref, loaded.conversation, rendered, loaded.cached),
        };
      } catch (error) {
        const detail = toErrorDetail(error);
        return {
          content: [
            {
              type: "text",
              text: `chatgpt_share failed (${detail.code}): ${detail.message}`,
            },
          ],
          details: { ok: false, url: ref?.url ?? params.url, error: detail },
          isError: true,
        };
      }
    },
    renderCall(args, theme) {
      let text = theme.fg("toolTitle", theme.bold("chatgpt_share "));
      text += theme.fg("accent", args.url);
      if (args.last_turns !== undefined) {
        text += theme.fg("dim", ` last_turns=${args.last_turns}`);
      }
      return new Text(text, 0, 0);
    },
    renderResult(result, { expanded }, theme) {
      const details = result.details as ShareToolDetails | undefined;
      if (!details) {
        return new Text("", 0, 0);
      }
      if (details.error) {
        return new Text(
          theme.fg("error", `${details.error.code}: ${details.error.message}`),
          0,
          0,
        );
      }

      let text =
        theme.fg("success", "→ ") +
        theme.fg("text", `${details.title ?? "ChatGPT share"}`);
      text += theme.fg(
        "dim",
        ` · ${details.shownTurns ?? "?"}/${details.totalTurns ?? "?"} turns · ${
          details.chars ?? 0
        } chars${details.truncated ? " · truncated" : ""}`,
      );
      if (expanded) {
        text += `\n${theme.fg(
          "dim",
          `${details.url} · model ${details.model ?? "unknown"}${
            details.cached ? " · cached" : ""
          }`,
        )}`;
      }
      return new Text(text, 0, 0);
    },
  });

  pi.registerCommand("gpt-share", {
    description:
      "Fetch a ChatGPT share link into the conversation (usage: /gpt-share <url> [--last N])",
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      let parsed: { url: string; lastTurns?: number };
      try {
        parsed = parseCommandArgs(args);
      } catch (error) {
        if (ctx.hasUI) {
          ctx.ui.notify(errorMessage(error), "error");
          return;
        }
        throw error;
      }

      let ref: ShareRef;
      try {
        ref = parseShareUrl(parsed.url);
      } catch (error) {
        const detail = toErrorDetail(error);
        if (ctx.hasUI) {
          ctx.ui.notify(`chatgpt-share failed (${detail.code}): ${detail.message}`, "error");
          return;
        }
        throw error;
      }

      if (ctx.hasUI) {
        ctx.ui.notify("Fetching ChatGPT share…", "info");
      }

      try {
        const loaded = await loadShare(ref, ctx.signal);
        const rendered = renderTranscript(loaded.conversation, {
          lastTurns: parsed.lastTurns,
        });
        pi.sendMessage({
          customType: "chatgpt-share",
          content: rendered.text,
          display: true,
          details: detailsFor(ref, loaded.conversation, rendered, loaded.cached),
        });
        if (ctx.hasUI) {
          ctx.ui.notify(
            `Loaded ${rendered.shownTurns}/${rendered.totalTurns} turns into context.`,
            "info",
          );
        }
      } catch (error) {
        const detail = toErrorDetail(error);
        if (ctx.hasUI) {
          ctx.ui.notify(
            `chatgpt-share failed (${detail.code}): ${detail.message}`,
            "error",
          );
          return;
        }
        throw error;
      }
    },
  });

  pi.registerMessageRenderer<ShareToolDetails>(
    "chatgpt-share",
    (message, options, theme) => {
      const details = message.details;
      const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
      box.addChild(
        new Text(
          theme.fg("accent", `[chatgpt-share] ${details?.title ?? "ChatGPT share"}`),
          0,
          0,
        ),
      );
      if (details?.url) {
        box.addChild(new Text(theme.fg("dim", details.url), 0, 0));
      }
      if (details?.totalTurns !== undefined) {
        box.addChild(
          new Text(
            theme.fg(
              "muted",
              `${details.shownTurns ?? details.totalTurns}/${details.totalTurns} turns${
                details.truncated ? " · truncated" : ""
              }`,
            ),
            0,
            0,
          ),
        );
      }
      if (options.expanded) {
        const text = messageText(message.content);
        if (text) {
          box.addChild(new Text(theme.fg("text", text), 0, 0));
        }
      }
      return box;
    },
  );

  // Detect a share link in the current prompt and append one guideline for this
  // run only. No network work happens here, so the input path stays fast.
  pi.on("before_agent_start", async (event) => {
    if (event.messageType !== "user") {
      return;
    }
    if (!SHARE_LINK_PATTERN.test(event.prompt)) {
      return;
    }
    const guidelines = event.systemPromptOptions.promptGuidelines;
    if (!guidelines.includes(SHARE_HINT)) {
      guidelines.push(SHARE_HINT);
    }
  });
}
