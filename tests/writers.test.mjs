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

/** The TOML text the plugin's writer gives for the table built by the JavaScript expression @p table (it may call literal() and inline()). */
const tomlOf = (table) => textOf(TOML, `text = tomlText(${table});`);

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

// The three writers (TOML, agent definition, hook command file) are one file each, in the shared cli_host library, and the vendors import them from
// there: the library holds them.
test("GrokWriters.TheSharedLibraryHoldsTheThreeWriters", async () => {
  const text = await textOf(
    'import * as toml from "plugin:cli_host/lib/toml.js";\nimport * as definition from "plugin:cli_host/lib/definition.js";\nimport * as hookFile from "plugin:cli_host/lib/hook_file.js";',
    'text = [typeof toml.tomlText, typeof definition.definitionText, typeof hookFile.hookCommandFile];');
  assert.deepEqual(text, ["function", "function", "function"], "cli_host lacks one of the three writers");
});
