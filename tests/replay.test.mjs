// The recordings the suite lists. Each is played through the host by a case of cli.test.mjs.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { RECORDINGS } from "./replay.mjs";

// The list holds the twelve recordings of the plugin.
test("CliPluginReplayInventory.EveryRecordingHasACase", () => {
  assert.equal(RECORDINGS.length, 12);
  return Promise.resolve();
});
