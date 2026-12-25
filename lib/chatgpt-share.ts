export type ShareErrorCode =
  | "invalid-url"
  | "not-found"
  | "blocked"
  | "rate-limited"
  | "network"
  | "timeout"
  | "cancelled"
  | "format-changed"
  | "empty";

export class ShareError extends Error {
  readonly code: ShareErrorCode;

  constructor(code: ShareErrorCode, message: string) {
    super(message);
    this.name = "ShareError";
    this.code = code;
  }
}

export interface ShareRef {
  shareId: string;
  /** Canonical share URL, without query string or trailing slash. */
  url: string;
}

export interface ShareMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createTime: number | null;
}

export interface ShareConversation {
  shareId: string;
  url: string;
  title: string;
  model: string | null;
  messages: ShareMessage[];
}

export interface ShareTurn {
  /** 1-based index among all turns, so callers can refer to a slice. */
  index: number;
  user: ShareMessage[];
  assistant: ShareMessage[];
}

export interface RenderTranscriptOptions {
  /** Keep only the last N turns. Omit for the full transcript. */
  lastTurns?: number;
  /** Upper bound for the rendered text. Default: 120000 characters. */
  maxChars?: number;
  /** Include assistant thoughts / reasoning recaps. Default: false. */
  includeReasoning?: boolean;
}

export interface RenderedTranscript {
  text: string;
  totalTurns: number;
  shownTurns: number;
  shownMessages: number;
  /** True when maxChars forced content to be dropped. */
  truncated: boolean;
  chars: number;
}

export const DEFAULT_MAX_CHARS = 120_000;

const SHARE_PATH =
  /^\/share\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

const TEXT_CONTENT_TYPES = new Set(["text", "multimodal_text", "code"]);
const REASONING_CONTENT_TYPES = new Set(["thoughts", "reasoning_recap"]);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Accepts only public ChatGPT share URLs and returns a canonical form.
 * The share id is extracted here so callers never fetch an arbitrary host.
 */
export function parseShareUrl(raw: string): ShareRef {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new ShareError("invalid-url", `Not a valid URL: ${raw}`);
  }

  if (parsed.protocol !== "https:") {
    throw new ShareError("invalid-url", "Share links must use https://");
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "chatgpt.com" && host !== "chat.openai.com") {
    throw new ShareError(
      "invalid-url",
      `Expected a chatgpt.com share link, got host ${host}`,
    );
  }

  const match = SHARE_PATH.exec(parsed.pathname);
  if (!match?.[1]) {
    throw new ShareError(
      "invalid-url",
      `Expected https://chatgpt.com/share/<uuid>, got path ${parsed.pathname}`,
    );
  }

  const shareId = match[1].toLowerCase();
  return { shareId, url: `https://chatgpt.com/share/${shareId}` };
}

/**
 * Parses the JSON payload served by the share API. The conversation object is
 * returned at the top level.
 */
export function parseSharePayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) {
    throw new ShareError(
      "format-changed",
      "chatgpt.com returned an unexpected share payload (not a JSON object)",
    );
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!asRecord(parsed)) {
      throw new Error("payload is not an object");
    }
    return parsed;
  } catch (error) {
    throw new ShareError(
      "format-changed",
      `Could not decode the share payload: ${errorMessage(error)}`,
    );
  }
}

function partsToText(
  parts: unknown[] | undefined,
  contentType: string | undefined,
): string {
  if (!Array.isArray(parts)) {
    return "";
  }

  if (contentType === "code") {
    return typeof parts[0] === "string" ? parts[0].trim() : "";
  }

  const chunks = parts.map((part) => {
    if (typeof part === "string") {
      return part;
    }
    const record = asRecord(part);
    if (!record) {
      return "";
    }
    switch (record.content_type) {
      case "image_asset_pointer":
        return "[image]";
      case "audio_asset_pointer":
        return "[audio]";
      case "video_asset_pointer":
        return "[video]";
      default:
        return asString(record.text) ?? "";
    }
  });

  return chunks.join("").trim();
}

const LINK_SELF_CLOSING_TAG = /<Link\b([^>]*)\/>/gi;
const LINK_PAIRED_TAG = /<Link\b([^>]*)>([\s\S]*?)<\/Link>/gi;
const CITE_TAG = /<Cite\b[^>]*\/>/gi;
// ChatGPT renders some rich answers with GenUI tags. Wrapper tags carry layout
// attributes rather than content, so drop them and keep their text.
const GENUI_TAG =
  /<\/?(?:box|row|col|text|icon|divider|grid-item|grid|caption|slider|card|title|spacer)\b[^>]*>/gi;
const GENUI_OPEN_TAG = /<(?:box|row|col|text|grid-item|grid|card|title)\b[^>]*>/gi;
const GENUI_CLOSE_TAG = /<\/(?:box|row|col|text|grid-item|grid|card|title)\s*>/gi;
const GENUI_INDENT = 2;

// Rich components: chart data, diagrams, and runtime-only widgets.
const CHART_COMPONENT = /<Chart\b[\s\S]*?\/>/gi;
const SVG_BLOCK = /<svg\b[\s\S]*?<\/svg>/gi;
const LEARNING_VIZ_BLOCK = /<LearningViz\b[^>]*>([\s\S]*?)<\/LearningViz>/gi;
const MATH_TAG = /<math\b([^>]*)\/>/gi;
const GENERIC_COMPONENT = /<([A-Z][A-Za-z0-9]*)\b[\s\S]*?\/>/g;
// Interactive blocks may carry `=>` inside attributes, so match whole pairs
// instead of stopping at the first `>`.
const CHECKBOX_BLOCK = /<checkbox\b[\s\S]*?<\/checkbox>/gi;
const CHECKBOX_SELF_CLOSING = /<checkbox\b[\s\S]*?\/>/gi;
const BUTTON_BLOCK = /<button\b[\s\S]*?<\/button>/gi;
const BUTTON_SELF_CLOSING = /<button\b[\s\S]*?\/>/gi;
const UI_COMPONENT = /<(?:SuggestAutomation|MemoryCite)\b[\s\S]*?\/>/gi;

// DIL/Svelte runtime directives and simple interpolations.
const DIL_DIRECTIVE = /^\s*\{(?:@|#|\/|:)/;
const DIL_INTERPOLATION = /^\s*\{\w[\w.]*\}\s*$/;

// ChatGPT stores preserveWhitespace text as a JS template literal: {`...`}.
const TEMPLATE_LITERAL_BLOCK = /\{`([\s\S]*?)`\}/g;
const TAG_ATTRIBUTE = /([A-Za-z_][\w-]*)="([^"]*)"/g;

function attributeValue(attributes: string, name: string): string | undefined {
  for (const attribute of attributes.matchAll(TAG_ATTRIBUTE)) {
    if (attribute[1] === name) {
      return attribute[2];
    }
  }
  return undefined;
}

function renderLinkTag(attributes: string): string {
  const url = attributeValue(attributes, "url");
  const title = attributeValue(attributes, "title");
  if (url && title) {
    return `[${title}](${url})`;
  }
  return url ?? title ?? "";
}

function renderPairedLinkTag(attributes: string, inner: string): string {
  const url = attributeValue(attributes, "url");
  const title = inner.trim() || attributeValue(attributes, "title");
  if (url && title) {
    return `[${title}](${url})`;
  }
  return url ?? title ?? "";
}

function renderMathTag(attributes: string): string {
  const raw =
    attributes.match(/value=\{String\.raw`([^`]*)`\}/i)?.[1] ??
    attributes.match(/value=\{`([^`]*)`\}/i)?.[1] ??
    attributes.match(/value="([^"]*)"/i)?.[1];
  if (!raw || raw.includes("${")) {
    return "[math]";
  }
  return `$${raw.trim()}$`;
}

/**
 * ChatGPT stores some UI widgets inline as custom tags. Links and citations are
 * rewritten, rich components are replaced with short placeholders, GenUI
 * wrappers are removed, and fenced code blocks are left untouched so real
 * markup inside code stays intact.
 */
export function simplifyMarkup(text: string): string {
  return text
    .split(/(```[\s\S]*?```)/g)
    .map((part, index) => (index % 2 === 1 ? part : simplifyProse(part)))
    .join("");
}

/**
 * Wrapper tags leave their indentation behind, which Markdown reads as code
 * blocks. Dedent by the removed nesting depth, keeping relative indentation
 * for lists and ASCII trees.
 */
function simplifyProse(chunk: string): string {
  const prepared = chunk
    .replace(SVG_BLOCK, "[diagram]")
    .replace(CHART_COMPONENT, "[chart]")
    .replace(LEARNING_VIZ_BLOCK, (_match, inner: string) => {
      const latex = inner.trim();
      return latex ? `$${latex}$` : "";
    })
    .replace(CHECKBOX_BLOCK, "")
    .replace(CHECKBOX_SELF_CLOSING, "")
    .replace(BUTTON_BLOCK, "")
    .replace(BUTTON_SELF_CLOSING, "")
    .replace(UI_COMPONENT, "");

  let depth = 0;
  const lines = prepared.split("\n").map((line) => {
    const openCount = (line.match(GENUI_OPEN_TAG) ?? []).length;
    const closeCount = (line.match(GENUI_CLOSE_TAG) ?? []).length;
    const wrapperIndent = depth * GENUI_INDENT;

    let content = line
      .replace(LINK_PAIRED_TAG, (_match, attributes: string, inner: string) =>
        renderPairedLinkTag(attributes, inner),
      )
      .replace(LINK_SELF_CLOSING_TAG, (_match, attributes: string) =>
        renderLinkTag(attributes),
      )
      .replace(CITE_TAG, "")
      .replace(MATH_TAG, (_match, attributes: string) => renderMathTag(attributes))
      .replace(GENUI_TAG, "")
      .replace(GENERIC_COMPONENT, (_match, name: string) => `[${name.toLowerCase()}]`);

    // A directive can be wrapped in a GenUI tag, so check the stripped text too.
    const stripped = content.trim();
    if (DIL_DIRECTIVE.test(stripped) || DIL_INTERPOLATION.test(stripped)) {
      content = "";
    }

    if (content.trim()) {
      const indent = content.length - content.trimStart().length;
      content = content.slice(Math.min(indent, wrapperIndent));
    }

    depth = Math.max(0, depth + openCount - closeCount);
    return content;
  });

  const text = lines
    .join("\n")
    .replace(/^[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n");

  return unwrapTemplateLiteralBlocks(text);
}

/**
 * A multi-line template literal is rendered as one long inline code span and
 * loses its line structure. Turn it into a fenced block instead; single-line
 * literals and content that already contains a fence are left alone.
 */
function unwrapTemplateLiteralBlocks(text: string): string {
  return text.replace(TEMPLATE_LITERAL_BLOCK, (match, inner: string) => {
    if (!inner.includes("\n") || inner.includes("```")) {
      return match;
    }
    return `\n\`\`\`\n${inner.replace(/^\n+|\n+$/g, "")}\n\`\`\`\n`;
  });
}

/**
 * Keeps only messages that belong to the visible transcript.
 *
 * Shared conversations store system prompts, merged fragments, redacted tool
 * output and reasoning as separate nodes. Fragments must be dropped: the
 * merged message already contains their text.
 */
export function normalizeMessages(
  nodes: unknown[],
  options: { includeReasoning?: boolean } = {},
): ShareMessage[] {
  const messages: ShareMessage[] = [];

  for (const node of nodes) {
    const nodeRecord = asRecord(node);
    const message = asRecord(nodeRecord?.message);
    if (!message) {
      continue;
    }

    const metadata = asRecord(message.metadata) ?? {};
    if (
      metadata.is_message_fragment === true ||
      metadata.is_visually_hidden_from_conversation === true
    ) {
      continue;
    }

    const author = asRecord(message.author);
    const role = author?.role;
    if (role !== "user" && role !== "assistant") {
      continue;
    }

    const content = asRecord(message.content);
    const contentType = asString(content?.content_type);
    if (!contentType) {
      continue;
    }
    const keep =
      TEXT_CONTENT_TYPES.has(contentType) ||
      (options.includeReasoning === true && REASONING_CONTENT_TYPES.has(contentType));
    if (!keep) {
      continue;
    }

    const parts = Array.isArray(content?.parts) ? content.parts : undefined;
    const text = simplifyMarkup(partsToText(parts, contentType));
    if (!text) {
      continue;
    }

    messages.push({
      id: asString(nodeRecord?.id) ?? "",
      role,
      text,
      createTime:
        typeof message.create_time === "number" ? message.create_time : null,
    });
  }

  return messages;
}

/** Groups messages into turns: a user message starts a turn. */
export function groupTurns(messages: ShareMessage[]): ShareTurn[] {
  const turns: ShareTurn[] = [];

  for (const message of messages) {
    if (message.role === "user" || turns.length === 0) {
      turns.push({ index: turns.length + 1, user: [], assistant: [] });
    }
    const turn = turns[turns.length - 1]!;
    turn[message.role].push(message);
  }

  return turns;
}

/**
 * Extracts a conversation from the decoded share payload, validating the shape
 * so a ChatGPT format change produces a clear error instead of an empty result.
 */
export function extractConversation(
  payload: unknown,
  ref: ShareRef,
): ShareConversation {
  const conversation = asRecord(payload);
  if (!conversation) {
    throw new ShareError(
      "format-changed",
      "The share payload is not a JSON object",
    );
  }

  if (conversation.is_public === false) {
    throw new ShareError("blocked", "This share link is not public");
  }

  const nodes = conversation.linear_conversation;
  if (!Array.isArray(nodes)) {
    throw new ShareError(
      "format-changed",
      "The share payload no longer contains a linear_conversation array",
    );
  }

  const model =
    asString(conversation.default_model_slug)?.trim() ||
    asString(asRecord(conversation.model)?.slug)?.trim() ||
    null;

  return {
    shareId: ref.shareId,
    url: ref.url,
    title: asString(conversation.title)?.trim() || "(untitled share)",
    model,
    messages: normalizeMessages(nodes),
  };
}

function renderTurn(turn: ShareTurn): string {
  const blocks: string[] = [];
  for (const message of turn.user) {
    blocks.push(`## Turn ${turn.index} · user\n\n${message.text}`);
  }
  for (const message of turn.assistant) {
    blocks.push(`## Turn ${turn.index} · assistant\n\n${message.text}`);
  }
  return blocks.join("\n\n");
}

function renderTranscriptText(
  conversation: ShareConversation,
  turns: ShareTurn[],
  totalTurns: number,
): string {
  const header = [
    `# ChatGPT share: ${conversation.title}`,
    `- url: ${conversation.url}`,
    `- model: ${conversation.model ?? "unknown"}`,
    `- turns: ${totalTurns}${
      turns.length < totalTurns ? ` (showing last ${turns.length})` : ""
    }`,
  ].join("\n");

  return `${header}\n\n${turns.map(renderTurn).join("\n\n")}`;
}

/**
 * Renders a model-friendly Markdown transcript and enforces a size budget.
 * Explicit `lastTurns` selections are not reported as truncation; only a
 * budget-driven cut is.
 */
export function renderTranscript(
  conversation: ShareConversation,
  options: RenderTranscriptOptions = {},
): RenderedTranscript {
  const turns = groupTurns(conversation.messages);
  if (turns.length === 0) {
    throw new ShareError("empty", "This share contains no readable messages");
  }

  const maxChars = Math.max(1000, options.maxChars ?? DEFAULT_MAX_CHARS);
  const requested =
    options.lastTurns && options.lastTurns > 0
      ? Math.min(options.lastTurns, turns.length)
      : turns.length;

  let selected = turns.slice(turns.length - requested);
  let truncated = false;
  let text = renderTranscriptText(conversation, selected, turns.length);

  while (text.length > maxChars && selected.length > 1) {
    selected = selected.slice(1);
    truncated = true;
    text = renderTranscriptText(conversation, selected, turns.length);
  }

  if (text.length > maxChars) {
    const notice = `\n\n[truncated: message text exceeded max_chars (${maxChars})]`;
    text = `${text.slice(0, Math.max(0, maxChars - notice.length)).trimEnd()}${notice}`;
    truncated = true;
  } else if (truncated) {
    text += `\n\n[truncated: showing the last ${selected.length} of ${turns.length} turns to stay under max_chars (${maxChars})]`;
  }

  const shownMessages = selected.reduce(
    (count, turn) => count + turn.user.length + turn.assistant.length,
    0,
  );

  return {
    text,
    totalTurns: turns.length,
    shownTurns: selected.length,
    shownMessages,
    truncated,
    chars: text.length,
  };
}
