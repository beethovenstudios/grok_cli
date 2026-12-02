// A thought chunk of Grok's Agent Client Protocol stream stamps a heartbeat onto the caller's watch without entering the reply text.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { replayWithThought, replyOf, withGrok } from "./rig.mjs";

// The caller's watch is the host's own object; the run mode's registrar post carries the turn's `watched` flag and `heartbeat_note_ms`, and the
// library's heartbeat is its own event: the thought chunk reaches the library as a heartbeat line the engine says, and the reply stays "ready".
test("CliHeartbeat.GrokThoughtIsAHeartbeat", () =>
  withGrok({}, async (rig) => {
    const { done, process } = await rig.started("reply with the word ready", { heartbeat_note_ms: 5000 });
    const replay = replayWithThought();
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.notEqual(body.finish_reason, "error", body.error);
    assert.equal(body.content, "ready");
    const notes = done.deltas.filter((delta) => delta.heartbeat !== undefined).map((delta) => delta.heartbeat);
    assert.ok(notes.length >= 1, "grok thought chunk did not stamp a heartbeat");
    assert.ok(notes.some((note) => note.what === "thinking"), JSON.stringify(notes));
  }));
