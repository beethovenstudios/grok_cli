// The writers of the shared library the plugin's start uses (the TOML writer, the agent definition writer, the hook's command file), called one by
// one in the plugin's own module world, as the plugin imports them.
// SPDX-License-Identifier: Apache-2.0
//
// A case's module stands at the plugin's root, imports a writer by the path the plugin imports it by, and leaves the text the writer returned in
// globalThis.bvnCase.

import { test } from "node:test";
import assert from "node:assert/strict";

import { withGrok } from "./rig.mjs";
import { runVendor } from "./harness.mjs";

/** Runs @p body (statements that leave the text in `text`) after @p imports in the plugin's own world; answers that text. */
async function textOf(imports, body) {
  let said;
  await withGrok({}, async ({ engine }) => {
    said = await runVendor(engine, `${imports}\nlet text;\n${body}\nglobalThis.bvnCase = JSON.stringify(text);\n`);
  });
  return said;
}

const TOML = 'import { tomlText, literal, inline } from "plugin:cli_host/lib/toml.js";';
const DEFINITION = 'import { definitionText } from "plugin:cli_host/lib/definition.js";';

/** The TOML text the plugin's writer gives for the table built by the JavaScript expression @p table (it may call literal() and inline()). */
const tomlOf = (table) => textOf(TOML, `text = tomlText(${table});`);
/** The definition the plugin's writer gives for the front matter built by @p fields and the body built by @p body. */
const definitionOf = (fields, body) => textOf(DEFINITION, `text = definitionText(${fields}, ${body});`);

// The home's configuration of a process on a route, as the start builds it: the update and memory switches, the models, an entry for each route
// model keyed by its name, and the hook before every tool and at a subagent's start, each group's hook written on its key's line. Every line is the
// line the start writes today.
test("GrokWriters.TheTomlWriterSpellsTheHomeConfiguration", async () => {
  const text = await tomlOf(String.raw`{
    cli: { auto_update: false },
    memory: { enabled: false },
    models: { default: "minicpm5-local", web_search: "minicpm5-local", session_summary: "minicpm5-local" },
    model: { "minicpm5-local": { model: "minicpm5-local", base_url: "http://127.0.0.1:11434/v1",
                                 env_key: "BVN_ROUTE_KEY", api_backend: "chat_completions" } },
    hooks: {
      PreToolUse: [{ hooks: inline([{ type: "command", command: literal("C:\\bvn_served\\s1\\bvn_hook.cmd"),
                                      timeout: 35 }]) }],
      SubagentStart: [{ hooks: inline([{ type: "command", command: literal("C:\\bvn_served\\s1\\bvn_hook.cmd"),
                                         timeout: 35 }]) }],
    },
  }`);
  assert.equal(text, "[cli]\n" +
    "auto_update = false\n" +
    "\n" +
    "[memory]\n" +
    "enabled = false\n" +
    "\n" +
    "[models]\n" +
    'default = "minicpm5-local"\n' +
    'web_search = "minicpm5-local"\n' +
    'session_summary = "minicpm5-local"\n' +
    "\n" +
    '[model."minicpm5-local"]\n' +
    'model = "minicpm5-local"\n' +
    'base_url = "http://127.0.0.1:11434/v1"\n' +
    'env_key = "BVN_ROUTE_KEY"\n' +
    'api_backend = "chat_completions"\n' +
    "\n" +
    "[[hooks.PreToolUse]]\n" +
    "hooks = [ { type = \"command\", command = 'C:\\bvn_served\\s1\\bvn_hook.cmd', timeout = 35 } ]\n" +
    "\n" +
    "[[hooks.SubagentStart]]\n" +
    "hooks = [ { type = \"command\", command = 'C:\\bvn_served\\s1\\bvn_hook.cmd', timeout = 35 } ]\n");
});

// A hook path PowerShell would split is called through its call operator, a command that holds single quotes: it is a multi-line literal string,
// which keeps the backslashes as they are. A path whose doubled quotes make three one after another cannot be one, and is a basic string.
test("GrokWriters.AHookCommandHoldingQuotesIsAMultiLineLiteralWhenItCanBe", async () => {
  const text = await tomlOf(String.raw`{ hooks: {
    PreToolUse: [{ hooks: inline([{ type: "command",
      command: literal("& 'C:\\bvn''s cli\\s1\\bvn_hook.cmd'; exit $LASTEXITCODE"), timeout: 35 }]) }],
    SubagentStart: [{ hooks: inline([{ type: "command",
      command: literal("& 'C:\\a''''b\\s1\\bvn_hook.cmd'; exit $LASTEXITCODE") }]) }],
  } }`);
  assert.equal(text,
    "[[hooks.PreToolUse]]\n" +
    "hooks = [ { type = \"command\", command = '''& 'C:\\bvn''s cli\\s1\\bvn_hook.cmd'; exit $LASTEXITCODE''', timeout = 35 } ]\n" +
    "\n" +
    "[[hooks.SubagentStart]]\n" +
    "hooks = [ { type = \"command\", command = \"& 'C:\\\\a''''b\\\\s1\\\\bvn_hook.cmd'; exit $LASTEXITCODE\" } ]\n");
});

// A route model's name is the key of its entry, always quoted, and quoted as a string: a name holding a double quote is escaped, and a name holding
// a backslash is a literal string.
test("GrokWriters.AModelsNameIsAQuotedKey", async () => {
  const text = await tomlOf(String.raw`{ model: {
    "minicpm5-local": { model: "minicpm5-local" },
    "a\"b": { model: "a\"b" },
    "dir\\model": { model: "dir\\model" },
  } }`);
  assert.equal(text, '[model."minicpm5-local"]\n' +
    'model = "minicpm5-local"\n' +
    "\n" +
    '[model."a\\"b"]\n' +
    'model = "a\\"b"\n' +
    "\n" +
    "[model.'dir\\model']\n" +
    'model = "dir\\\\model"\n');
});

// The values written on a key's line: a boolean, a number, an empty list, an inline table and an inline list of two tables, in the object's order.
test("GrokWriters.InlineValuesAndAnEmptyListStayOnTheirKeysLine", async () => {
  const text = await tomlOf(String.raw`{ cli: {
    auto_update: false, retries: 3, paths: [], hook: inline({ type: "command", timeout: 5 }),
    hooks: inline([{ order: 1 }, { name: "x" }]),
  } }`);
  assert.equal(text, "[cli]\n" +
    "auto_update = false\n" +
    "retries = 3\n" +
    "paths = []\n" +
    'hook = { type = "command", timeout = 5 }\n' +
    'hooks = [ { order = 1 }, { name = "x" } ]\n');
});

// A basic string keeps every character it is given: a control character is escaped, never dropped.
test("GrokWriters.ABasicStringEscapesAControlCharacterInsteadOfDroppingIt", async () => {
  const text = await tomlOf(String.raw`{ models: { default: "a\u0007b\tc" } }`);
  assert.equal(text, '[models]\ndefault = "a\\u0007b\\tc"\n');
});

// The writer's definition and a carried subagent's, as the start builds them: the front matter's lines in the fields' order, the tools as one line of
// names, and the body after a blank line. Every line is the line the start writes today.
test("GrokWriters.TheDefinitionWriterSpellsTheStartsDefinitions", async () => {
  const writer = await definitionOf(
    String.raw`{ name: "writer", description: "Writes the code of one task.", tools: "search_tool, use_tool", background: false }`,
    String.raw`"\nClaim your task first."`);
  assert.equal(writer, "---\nname: writer\ndescription: Writes the code of one task.\ntools: search_tool, use_tool\nbackground: false\n---\n\nClaim your task first.\n");
  const carried = await definitionOf(
    String.raw`{ name: "bvn-1", description: "Reviews one file.", tools: "search_tool, use_tool", model: "minicpm-local" }`,
    String.raw`"\nReview it."`);
  assert.equal(carried, "---\nname: bvn-1\ndescription: Reviews one file.\ntools: search_tool, use_tool\nmodel: minicpm-local\n---\n\nReview it.\n");
});

// A front matter value YAML would read as something else is quoted: a value holding ": " (a mapping), one that starts with a quote, one that reads
// as a boolean or a number, an empty one and one holding " #" (a comment). An empty list is written as one.
test("GrokWriters.AFrontMatterValueYamlWouldMisreadIsQuoted", async () => {
  const text = await definitionOf(
    String.raw`{ name: "bvn-1", description: "Reads: the plan", model: "\"quoted\" model", flag: "true", count: "12", note: "", hash: "a #b", tools: [] }`,
    '"body"');
  assert.equal(text, "---\nname: bvn-1\n" +
    'description: "Reads: the plan"\n' +
    'model: "\\"quoted\\" model"\n' +
    'flag: "true"\n' +
    'count: "12"\n' +
    'note: ""\n' +
    'hash: "a #b"\n' +
    "tools: []\n---\nbody\n");
});

// The command file the home's hooks run holds the relay's line as it came, behind an @ and ended by \r\n; the Grok hook passes no argument on. A
// start with no relay line still gets its file.
test("GrokWriters.TheHookCommandFileIsTheRelaysLine", async () => {
  const line = '"C:\\bvn\\bvn_relay.exe" hook --conf "C:\\bvn_served\\s1\\bvn_relay.json"';
  const text = await textOf('import { hookCommandFile } from "plugin:cli_host/lib/hook_file.js";',
    `const line = ${JSON.stringify(line)};\n` +
    "text = [hookCommandFile({ hook_line: line }, false), hookCommandFile({ hook_line: line }, true), hookCommandFile(undefined, false), hookCommandFile({}, false)];");
  assert.deepEqual(text, [`@${line}\r\n`, `@${line} %1\r\n`, "@\r\n", "@\r\n"]);
});

// The three writers (TOML, agent definition, hook command file) are one file each, in the shared cli_host library, and the vendors import them from
// there: the library holds them.
test("GrokWriters.TheSharedLibraryHoldsTheThreeWriters", async () => {
  const text = await textOf(
    'import * as toml from "plugin:cli_host/lib/toml.js";\nimport * as definition from "plugin:cli_host/lib/definition.js";\nimport * as hookFile from "plugin:cli_host/lib/hook_file.js";',
    'text = [typeof toml.tomlText, typeof definition.definitionText, typeof hookFile.hookCommandFile];');
  assert.deepEqual(text, ["function", "function", "function"], "cli_host lacks one of the three writers");
});
