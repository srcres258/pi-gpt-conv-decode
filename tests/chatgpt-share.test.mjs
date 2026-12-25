import assert from "node:assert/strict";
import test from "node:test";

const {
  DEFAULT_MAX_CHARS,
  ShareError,
  parseSharePayload,
  extractConversation,
  groupTurns,
  normalizeMessages,
  parseShareUrl,
  renderTranscript,
  simplifyMarkup,
} = await import("../lib/chatgpt-share.ts");
const { fetchShareData, shareDataUrl } = await import(
  "../lib/chatgpt-share-fetch.ts"
);

const SHARE_ID = "6ae56d3d-ed8c-83e9-9688-427423100381";
const SHARE_URL = `https://chatgpt.com/share/${SHARE_ID}`;

const conversationPayload = {
  title: "Test share",
  default_model_slug: "gpt-test",
  is_public: true,
  linear_conversation: [
    { id: "root", message: null },
    {
      id: "system",
      message: {
        author: { role: "system" },
        content: { content_type: "text", parts: ["hidden system prompt"] },
        metadata: { is_visually_hidden_from_conversation: true },
      },
    },
    {
      id: "user-1",
      message: {
        author: { role: "user" },
        content: { content_type: "text", parts: ["first question"] },
        metadata: {},
        create_time: 1,
      },
    },
    {
      id: "fragment-1",
      message: {
        author: { role: "assistant" },
        content: { content_type: "text", parts: ["fragment that was merged"] },
        metadata: { is_message_fragment: true },
      },
    },
    {
      id: "assistant-1",
      message: {
        author: { role: "assistant" },
        content: {
          content_type: "text",
          parts: ["first answer with <Link url=\"https://example.test\" title=\"docs\"/> and <Cite ref=\"turn1\"/>"],
        },
        metadata: { is_merged_message: true },
        create_time: 2,
      },
    },
    {
      id: "tool-1",
      message: {
        author: { role: "tool" },
        content: { content_type: "text", parts: ["The output of this plugin was redacted."] },
      },
    },
    {
      id: "user-2",
      message: {
        author: { role: "user" },
        content: { content_type: "text", parts: ["second question"] },
      },
    },
    {
      id: "thoughts-1",
      message: {
        author: { role: "assistant" },
        content: { content_type: "thoughts", parts: ["internal reasoning"] },
      },
    },
    {
      id: "assistant-2",
      message: {
        author: { role: "assistant" },
        content: {
          content_type: "text",
          parts: ["second answer", { content_type: "image_asset_pointer" }],
        },
      },
    },
  ],
};

function serializeSharePayload(conversation) {
  return JSON.stringify(conversation);
}

async function loadConversation(conversation = conversationPayload) {
  const raw = serializeSharePayload(conversation);
  return extractConversation(parseSharePayload(raw), {
    shareId: SHARE_ID,
    url: SHARE_URL,
  });
}

test("parseShareUrl accepts canonical share URLs and normalizes them", () => {
  assert.deepEqual(parseShareUrl(SHARE_URL), { shareId: SHARE_ID, url: SHARE_URL });
  assert.deepEqual(parseShareUrl(`${SHARE_URL}/`), { shareId: SHARE_ID, url: SHARE_URL });
  assert.deepEqual(parseShareUrl(`${SHARE_URL}?model=gpt-6`), {
    shareId: SHARE_ID,
    url: SHARE_URL,
  });
  assert.deepEqual(parseShareUrl(`https://chat.openai.com/share/${SHARE_ID.toUpperCase()}`), {
    shareId: SHARE_ID,
    url: SHARE_URL,
  });
});

test("parseShareUrl rejects other hosts, schemes and paths", () => {
  for (const url of [
    "http://chatgpt.com/share/" + SHARE_ID,
    "https://evil.test/share/" + SHARE_ID,
    "https://chatgpt.com/c/" + SHARE_ID,
    "https://chatgpt.com/share/not-a-uuid",
    "not a url",
  ]) {
    assert.throws(
      () => parseShareUrl(url),
      (error) => error instanceof ShareError && error.code === "invalid-url",
      url,
    );
  }
});

test("parse + extract keeps only visible transcript messages", async () => {
  const conversation = await loadConversation();
  assert.equal(conversation.title, "Test share");
  assert.equal(conversation.model, "gpt-test");
  assert.deepEqual(
    conversation.messages.map((message) => `${message.role}:${message.id}`),
    ["user:user-1", "assistant:assistant-1", "user:user-2", "assistant:assistant-2"],
  );
  assert.equal(conversation.messages[1].text, "first answer with [docs](https://example.test) and ");
  assert.equal(conversation.messages[3].text, "second answer[image]");
});

test("reasoning is excluded by default and included on request", async () => {
  const raw = serializeSharePayload(conversationPayload);
  const payload = parseSharePayload(raw);
  const ref = { shareId: SHARE_ID, url: SHARE_URL };
  const defaultConversation = extractConversation(payload, ref);
  assert.equal(
    defaultConversation.messages.some((message) => message.text.includes("internal reasoning")),
    false,
  );

  const nodes = payload.linear_conversation;
  const withReasoning = normalizeMessages(nodes, { includeReasoning: true });
  assert.equal(
    withReasoning.some((message) => message.text === "internal reasoning"),
    true,
  );
});

test("simplifyMarkup leaves fenced code blocks untouched", () => {
  const input = [
    "before <Link url=\"https://example.test\" title=\"docs\"/> after",
    "```html",
    "<Link url=\"https://inside.test\" title=\"code\"/>",
    "```",
  ].join("\n");
  const output = simplifyMarkup(input);
  assert.match(output, /before \[docs\]\(https:\/\/example\.test\) after/);
  assert.match(output, /<Link url="https:\/\/inside\.test" title="code"\/>/);
});

test("simplifyMarkup removes GenUI wrapper tags outside code", () => {
  const input = [
    "<box gap={3}>",
    "  <row align=start gap={3}>",
    '    <icon name="github" size="xl"/>',
    '    <text color="secondary" size="xs">community template</text>',
    "  </row>",
    '  <divider color="subtle"/>',
    "  <box>keep <box>nested</box> text</box>",
    "</box>",
    "```html",
    "<box>code</box>",
    "```",
  ].join("\n");
  const output = simplifyMarkup(input);
  const [prose, code] = output.split("```html");
  assert.doesNotMatch(prose, /<\/?(?:box|row|col|text|icon|divider)\b/i);
  assert.match(prose, /community template/);
  assert.match(prose, /keep\s+nested\s+text/);
  assert.match(code, /<box>code<\/box>/);
});

test("simplifyMarkup dedents text left behind by GenUI wrappers", () => {
  const input = [
    "<box>",
    "  <row>",
    "    <text>hello</text>",
    "    **card**",
    "",
    "    paragraph",
    "  </row>",
    "</box>",
  ].join("\n");
  const output = simplifyMarkup(input);
  assert.match(output, /^hello$/m);
  assert.match(output, /^\*\*card\*\*$/m);
  assert.match(output, /^paragraph$/m);
  assert.doesNotMatch(output, /^ {2,}\S/m);
});

test("simplifyMarkup keeps tree and list indentation inside wrappers", () => {
  const tree = [
    "<text preserveWhitespace>{`tree",
    "├── a",
    "│   └── b",
    "└── c`}</text>",
  ].join("\n");
  const treeOutput = simplifyMarkup(tree);
  assert.match(treeOutput, /^├── a$/m);
  assert.match(treeOutput, /^│   └── b$/m);

  const list = ["<box>", "  - item", "    - nested", "</box>"].join("\n");
  assert.match(simplifyMarkup(list), /^- item\n {2}- nested$/m);
});

test("simplifyMarkup turns template-literal blocks into fenced code", () => {
  const input = [
    "<text preserveWhitespace>{`tree",
    "├── a",
    "│   └── b",
    "└── c`}</text>",
  ].join("\n");
  const output = simplifyMarkup(input);
  assert.doesNotMatch(output, /\{`|`\}/);
  assert.match(output, /```\ntree\n├── a\n│   └── b\n└── c\n```/);
  assert.match(simplifyMarkup("inline {`x`} stays"), /\{`x`\}/);
});

test("simplifyMarkup replaces heavy GenUI components", () => {
  const input = [
    'Before <Chart content={{"chartType":"line","data":[{"n":1}]}}/> after',
    '<svg viewBox="0 0 10 10"><line x1="0" y1="0" x2="1" y2="1"/>{#each xs as p}{p.t}{/each}</svg>',
    "<caption>axis note</caption>",
    '<grid columns={3}><grid-item>cell one</grid-item><grid-item>cell two</grid-item></grid>',
    '<math value={String.raw`D=x\\frac{d}{dx}`}/>',
    "<math value={`D(x^{${n}})`}/>",
    '<LearningViz type_id="INTEGRAL">\\int_0^x f(t)\\,dt</LearningViz>',
    "{@body const [n,setN] = DIL.useState(3)}",
    '<text weight="medium" tabularNums>{n}</text>',
    '<slider min={0} max={6}/>',
    "选择幂次 n",
    "```html",
    '<Chart content={{x:1}}/>',
    "```",
  ].join("\n");
  const output = simplifyMarkup(input);
  assert.match(output, /Before \[chart\] after/);
  assert.match(output, /\[diagram\]/);
  assert.match(output, /axis note/);
  assert.match(output, /cell one/);
  assert.match(output, /cell two/);
  assert.match(output, /\$D=x\\frac\{d\}\{dx\}\$/);
  assert.match(output, /\[math\]/);
  assert.match(output, /\$\\int_0\^x f\(t\)\\,dt\$/);
  assert.doesNotMatch(output, /\{@body|<slider|<svg|<grid|<math|LearningViz|<caption|\{n\}/);
  assert.match(output, /```html\n<Chart content=\{\{x:1\}\}\/>\n```/);
});

test("groupTurns starts a new turn on each user message", async () => {
  const conversation = await loadConversation();
  const turns = groupTurns(conversation.messages);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].index, 1);
  assert.deepEqual(turns[0].user.map((message) => message.id), ["user-1"]);
  assert.deepEqual(turns[0].assistant.map((message) => message.id), ["assistant-1"]);
  assert.equal(turns[1].index, 2);
});

test("renderTranscript includes all turns and turn indexes", async () => {
  const conversation = await loadConversation();
  const rendered = renderTranscript(conversation);
  assert.equal(rendered.totalTurns, 2);
  assert.equal(rendered.shownTurns, 2);
  assert.equal(rendered.truncated, false);
  assert.match(rendered.text, /^# ChatGPT share: Test share/m);
  assert.match(rendered.text, /## Turn 1 · user/);
  assert.match(rendered.text, /## Turn 2 · assistant/);
  assert.ok(rendered.chars > 0);
});

test("lastTurns selects the tail without reporting truncation", async () => {
  const conversation = await loadConversation();
  const rendered = renderTranscript(conversation, { lastTurns: 1 });
  assert.equal(rendered.totalTurns, 2);
  assert.equal(rendered.shownTurns, 1);
  assert.equal(rendered.truncated, false);
  assert.match(rendered.text, /showing last 1/);
  assert.doesNotMatch(rendered.text, /## Turn 1 · user/);
  assert.match(rendered.text, /## Turn 2 · user/);
});

test("maxChars drops turns and reports truncation", async () => {
  const longTurn = (id) => ({
    id: `user-${id}`,
    message: {
      author: { role: "user" },
      content: { content_type: "text", parts: [`question ${id} ` + "x".repeat(900)] },
    },
  });
  const longAnswer = (id) => ({
    id: `assistant-${id}`,
    message: {
      author: { role: "assistant" },
      content: { content_type: "text", parts: [`answer ${id} ` + "y".repeat(900)] },
    },
  });
  const conversation = await loadConversation({
    title: "Long",
    default_model_slug: "gpt-test",
    is_public: true,
    linear_conversation: [
      longTurn(1),
      longAnswer(1),
      longTurn(2),
      longAnswer(2),
      longTurn(3),
      longAnswer(3),
    ],
  });

  const rendered = renderTranscript(conversation, { maxChars: 1000 });
  assert.equal(rendered.truncated, true);
  assert.equal(rendered.totalTurns, 3);
  assert.ok(rendered.shownTurns < rendered.totalTurns);
  assert.ok(rendered.chars <= 1000);
  assert.match(rendered.text, /truncated/);
});

test("default budget is 120k characters", () => {
  assert.equal(DEFAULT_MAX_CHARS, 120_000);
});

test("extractConversation fails loudly on payload shape changes", () => {
  const ref = { shareId: SHARE_ID, url: SHARE_URL };
  for (const payload of [
    {},
    { title: "x" },
    { title: "x", linear_conversation: "nope" },
    { is_public: true, linear_conversation: null },
  ]) {
    assert.throws(
      () => extractConversation(payload, ref),
      (error) => error instanceof ShareError && error.code === "format-changed",
    );
  }
});

test("extractConversation rejects non-public shares", () => {
  assert.throws(
    () => extractConversation(
      { ...conversationPayload, is_public: false },
      { shareId: SHARE_ID, url: SHARE_URL },
    ),
    (error) => error instanceof ShareError && error.code === "blocked",
  );
});

test("extractConversation falls back to the legacy model.slug field", () => {
  const payload = { ...conversationPayload, model: { slug: "legacy-model" } };
  delete payload.default_model_slug;
  const conversation = extractConversation(payload, { shareId: SHARE_ID, url: SHARE_URL });
  assert.equal(conversation.model, "legacy-model");
});

test("parseSharePayload rejects non-JSON payloads", () => {
  for (const raw of ["", "<html>blocked</html>", '[{"_1":2}]', "{broken"]) {
    assert.throws(
      () => parseSharePayload(raw),
      (error) => error instanceof ShareError && error.code === "format-changed",
      raw,
    );
  }
});

test("empty conversations are rejected instead of rendering a bare header", async () => {
  const conversation = await loadConversation({
    title: "Empty",
    linear_conversation: [],
  });
  assert.throws(
    () => renderTranscript(conversation),
    (error) => error instanceof ShareError && error.code === "empty",
  );
});

test("shareDataUrl targets the anonymous share API", () => {
  assert.equal(shareDataUrl(SHARE_ID), `https://chatgpt.com/backend-anon/share/${SHARE_ID}`);
});

test("fetchShareData maps HTTP failures to distinct share errors", async () => {
  const cases = [
    [404, "not-found"],
    [403, "blocked"],
    [429, "rate-limited"],
    [500, "network"],
  ];
  for (const [status, code] of cases) {
    await assert.rejects(
      () => fetchShareData(SHARE_ID, {
        fetchImpl: async () => new Response("nope", { status }),
      }),
      (error) => error instanceof ShareError && error.code === code,
      `status ${status}`,
    );
  }
});

test("fetchShareData rejects HTML error pages and returns valid payloads", async () => {
  await assert.rejects(
    () => fetchShareData(SHARE_ID, {
      fetchImpl: async () => new Response("<html>blocked</html>", { status: 200 }),
    }),
    (error) => error instanceof ShareError && error.code === "format-changed",
  );

  const raw = serializeSharePayload(conversationPayload);
  const body = await fetchShareData(SHARE_ID, {
    fetchImpl: async () => new Response(raw, { status: 200 }),
  });
  assert.equal(body, raw);
});

test("fetchShareData reports transport failures as network errors", async () => {
  await assert.rejects(
    () => fetchShareData(SHARE_ID, {
      fetchImpl: async () => {
        throw new Error("socket closed");
      },
    }),
    (error) => error instanceof ShareError && error.code === "network",
  );
});

test("fetchShareData surfaces structured 404 detail", async () => {
  const body = JSON.stringify({
    detail: {
      description: "Conversation has been deleted. Start a new chat.",
      message: "Conversation has been deleted. Start a new chat.",
      reason: "not_found",
      code: "shared_conversation_deleted",
    },
  });
  await assert.rejects(
    () => fetchShareData(SHARE_ID, {
      fetchImpl: async () => new Response(body, { status: 404 }),
    }),
    (error) =>
      error instanceof ShareError &&
      error.code === "not-found" &&
      error.message.includes("Conversation has been deleted"),
  );
});

test("simplifyMarkup converts paired Link tags", () => {
  const input = 'See <Link url="https://example.test">docs</Link> and <Link url="https://other.test"/> now';
  const output = simplifyMarkup(input);
  assert.match(output, /See \[docs\]\(https:\/\/example\.test\) and https:\/\/other\.test now/);
});

test("simplifyMarkup removes new wrappers and interactive blocks", () => {
  const input = [
    '<card gap={2}>',
    '  <title size="md">Trend</title>',
    '  <spacer/>',
    '  <checkbox checked={done.includes(i)} onChange={v=>setDone(old=>v?[...old,i]:old)}>{task.s}</checkbox>',
    '  <button variant="outline" onClick={()=>GenUI.copy(tasks)}> 复制行动清单</button>',
    '  Body text',
    '</card>',
    '<SuggestAutomation label="weekly" emoji="x"/>',
    '<MemoryCite />',
    "```html",
    "<card>code</card>",
    "```",
  ].join("\n");
  const output = simplifyMarkup(input);
  const [prose, code] = output.split("```html");
  assert.doesNotMatch(prose, /<card|<title|<spacer|<checkbox|<button|SuggestAutomation|MemoryCite/i);
  assert.match(prose, /Trend/);
  assert.match(prose, /Body text/);
  assert.doesNotMatch(prose, /复制行动清单|done\.includes|GenUI/);
  assert.match(code, /<card>code<\/card>/);
});
