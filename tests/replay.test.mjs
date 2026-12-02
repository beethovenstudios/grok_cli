// The net under every change of the plugin's reader: each recorded stream is read, line after line, by the plugin's own cliLine, and the whole
// ordered list of events (with the final state) is compared with the expectation stored beside the recording (tests/replay.mjs --write writes it).
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RECORDINGS, expectedPath, loadEngine, replay } from "./replay.mjs";

/** The recording is read by the plugin's reader line after line and gives exactly the events (and final state) stored beside it. A change of a
 *  reader that moves an event, drops one or adds one shows here, whatever the per-case tests pin. */
function replaysToItsStoredExpectation(file) {
  return async () => {
    const recording = RECORDINGS.find((one) => one.file === file);
    assert.ok(recording, `${file} is not in the list of recordings replayed`);
    const engine = await loadEngine();
    try {
      const now = await replay(engine, recording);
      assert.equal(now.failure, "", `the reader threw while replaying ${file}`);
      const stored = JSON.parse(readFileSync(expectedPath(file), "utf8"));
      assert.deepEqual(now, stored, `${file} no longer replays to its stored expectation`);
    } finally { engine.stop(); }
  };
}

test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_text_ndjson", replaysToItsStoredExpectation("text.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_text_files_ndjson", replaysToItsStoredExpectation("text_files.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_text_error_ndjson", replaysToItsStoredExpectation("text_error.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_no_login_text_ndjson", replaysToItsStoredExpectation("no_login_text.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_server_ndjson", replaysToItsStoredExpectation("server.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_server_tools_ndjson", replaysToItsStoredExpectation("server_tools.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_mcp_ndjson", replaysToItsStoredExpectation("mcp.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_server_permission_ndjson", replaysToItsStoredExpectation("server_permission.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_server_permission_rewritten_ndjson", replaysToItsStoredExpectation("server_permission_rewritten.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_server_hooks_ndjson", replaysToItsStoredExpectation("server_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_mcp_hooks_ndjson", replaysToItsStoredExpectation("mcp_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/grok_cli_text_hooks_partial_ndjson", replaysToItsStoredExpectation("text_hooks_partial.ndjson"));

// Every recording listed is one of the twelve above.
test("CliPluginReplayInventory.EveryRecordingHasACase", () => {
  assert.equal(RECORDINGS.length, 12);
  return Promise.resolve();
});
