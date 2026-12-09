// The head of a turn on the server mode rides as an embedded resource block, apart from the words, replayed from the recording of three
// prompts that each carried one (context_resource_per_turn.ndjson, made by tests/probes/context_resource.mjs).
// SPDX-License-Identifier: Apache-2.0
//
// The recording's lines are written to the CLI by the probe ({dir: "in"}) and read from it (no dir); the replay wants the opposite names, so
// the lines are turned over once here. Nothing is read from the clock: each step waits on the library's own write.

import { test } from "node:test";
import assert from "node:assert/strict";

import { AcpReplay } from "./acp_replay.mjs";
import { MODEL, captureTexts, pluginFacts, withGrok, withMethod } from "./rig.mjs";

/** The model the recording ran on, and the folder mark its lines hold: both are rewritten to the case's own when the replay is played. */
const RECORDED_MODEL = "glm-5.3-flash:cloud";

/** The replay of the recording: what the probe wrote is what the library must write, what the CLI answered is played back, with the
 *  recorded model written as @p model and the recorded folder mark as the case's own session folder. */
function contextReplay(model) {
  const steps = [];
  for (const text of captureTexts("context_resource_per_turn.ndjson")) {
    const line = JSON.parse(text);
    if (line.dir === "in") steps.push({ dir: "out", line: line.line });
    else if (line.dir === undefined) steps.push({ dir: "in", line });
  }
  return new AcpReplay(steps).withFolder(RECORDED_MODEL, model);
}

/** The number of steps to play so the first session's answer has been played: the CLI sends its setup notices before the answer. */
const throughTheFirstSession = (replay) => replay.steps.findIndex((step) => step.dir === "in" && typeof step.line?.result?.sessionId === "string") + 1;

/** The written prompt of the one session/prompt the library sent, after the segment's call was answered up to the first session. */
function promptBlocks(process) {
  const prompts = withMethod(process.lines(), "session/prompt");
  assert.equal(prompts.length, 1, `${prompts.length} prompts were written`);
  return prompts[0].params.prompt;
}

const NOTE = "Context note from Beethoven: the courier's name is Marisol Quent.";
const WORDS = "and now the question";

/** Asserts the blocks are the head as a resource that names Beethoven as its source, then the words alone. */
function expectTheHeadAsAResource(blocks) {
  assert.equal(blocks.length, 2, JSON.stringify(blocks));
  assert.equal(blocks[0].type, "resource", "the context did not ride a resource block");
  assert.match(blocks[0].resource.uri, /^beethoven:context\//);
  assert.equal(blocks[0].resource.mimeType, "text/plain");
  assert.ok(blocks[0].resource.text.includes(NOTE), blocks[0].resource.text);
  assert.equal(blocks[1].type, "text");
  assert.ok(blocks[1].text.endsWith(WORDS), blocks[1].text);
  assert.ok(!blocks[1].text.includes(NOTE), "the context was also written into the words");
}

// A call whose turn carries a context segment, on the server mode of an agent that took embedded context in the recording: the prompt the
// library writes holds the context as a resource block that names Beethoven's call as its source, then the message as a text block that
// holds none of the context.
test("Recordings.TheContextResourceRecordingReplays", () =>
  withGrok({}, async (rig) => {
    await rig.call(WORDS, { segments: [{ id: "memory:note:courier:1", type: "Memory", text: NOTE }] });
    const process = await rig.server(0);
    const replay = contextReplay(MODEL);
    replay.withFolder("<session>", (await rig.sessionDir(0)) ?? "/ram/session");
    assert.ok(await replay.playUntil(process, throughTheFirstSession(replay)), replay.why);
    await process.awaitLines(4);
    expectTheHeadAsAResource(promptBlocks(process));
  }));

// A process started before any message (the chat route's warm start) reads its initialize answer too: the first message that joins it is then
// written with its head as a resource block. The process is warmed on one of the plugin's own routes (one with no address of its own).
test("Session.AWarmedProcessKeepsItsInitializeAnswer", () =>
  withGrok({}, async (rig) => {
    const route = (await rig.routes())[0];
    rig.engine.event("engine.role_routes", { routes: [{ role: "chat", route: route.name ?? route.register, model: route.model, provider: rig.id }] });
    const process = await rig.server(0);
    const replay = contextReplay(route.model);
    replay.withFolder("<session>", (await rig.sessionDir(0)) ?? "/ram/session");
    // The start's own requests (initialize, authenticate) are answered before any message exists.
    assert.ok(await replay.playUntil(process, replay.stepOf("session/new")), replay.why);
    await rig.call(WORDS, { route: route.name ?? route.register, model: route.model, segments: [{ id: "memory:note:courier:1", type: "Memory", text: NOTE }] });
    await rig.settle();
    assert.equal(rig.servers.length, 1, "the first message did not join the warm process");
    assert.ok(await replay.playUntil(process, throughTheFirstSession(replay)), replay.why);
    await process.awaitLines(4);
    expectTheHeadAsAResource(promptBlocks(process));
  }));

// The plugin's facts name the resource head for the server mode, since the recording proved the agent reads one apart from the typed words.
test("GrokCli.ItsServerModeDeclaresTheHeadAsAResource", () => {
  assert.equal(pluginFacts().modes.server.head_block, "resource");
});
