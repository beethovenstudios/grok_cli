// Usage, limits, context, stops and the notice, and several agents in one process (split from cli.test.mjs along its section comments; the suite notes follow).
// The Grok plugin as it comes with Beethoven in files/plugins/grok_cli, run on the cli_host library: its start on both modes, its hook and the
// generic calls the hook's inputs become, the decisions becoming the hook's answers, its permission requests, its turns replayed from the recorded
// captures, several agents carried in its one process, its account, its routes and its facts.
// SPDX-License-Identifier: Apache-2.0
//
// Each case loads the plugin and the library into the engine's run mode (tests/rig.mjs). The made-up Grok behind the process spawner is played
// from the captures committed under tests/fixtures/ by tests/acp_replay.mjs, which answers each request the library wrote with the recorded
// response for its method under the library's own id. A recorded hook input is sent on the process's relay key as the CLI's hook command sends
// it. The one-shot text mode is proven by no recording, so the cases of that mode run on the plugin's facts re-edited with the text mode proven
// and the server mode not (`textMode`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AcpReplay } from "./acp_replay.mjs";
import { runVendor } from "./harness.mjs";
import {
  GLM, ID, LOCAL, MODEL, allowedWith, allows, answerTo, awaitWritten, captureJson, captureLines, captureText, captureTexts, findInput, headerCount,
  madeInput, manifest, message, openCall, openingSteps, paramOf, placeOf, pluginDir, pluginFacts, pluginJson, pluginText, promptTextOf, recordedReplay,
  refusedWith, replayWithThought, replyOf, runText, sectionOf, stepChunk, stepInResult, stepOut, stepUpdate, subagentStartInput, textModeOnly,
  topLevelOf, updatedOf, valueOf, withGrok, withMethod,
} from "./rig.mjs";
import { NOTICE_KEY, packWords, failed, onlyUsage } from "./cli_support.mjs";

/** The key of the notice the plugin's section shows: the section is pushed with the first status answer, and the notice is its Note `notice`. */
async function sectionNoticeKey(engine) {
  const frame = await engine.section();
  const found = [];
  const walk = (node) => {
    if (node && typeof node === "object") {
      if (node.id === "notice") found.push(node.words?.key);
      for (const child of node.children ?? []) walk(child);
    }
  };
  walk(frame?.tree ?? frame);
  return found[0];
}


// ---- usage, limits, context, stops and the notice -------------------------------------------------------------------------------------------------

/** Plays the lines @p lines of the one-shot mode to a plain call and answers its usage record. */
async function textUsageOf(lines, hooks) {
  let usage;
  await withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, lines, hooks);
    usage = onlyUsage(rig, await replyOf(done));
  });
  return usage;
}

/** Plays the server mode's recording @p file to a plain call, @p hooks sent first, and answers its usage record. */
async function serverUsageOf(file, hooks) {
  let usage;
  await withGrok({}, async (rig) => {
    const { done, process, replay } = await openCall(rig, { agent: "usage-agent", recording: file });
    for (const input of hooks) await rig.hookOf(input);
    assert.ok(await replay.play(process), replay.why);
    usage = onlyUsage(rig, await replyOf(done));
  });
  return usage;
}

/** A server call whose prompt is answered with a result that carries @p usage in its metadata; its usage record. */
async function answeredUsageOf(usage) {
  let record;
  await withGrok({}, async (rig) => {
    const { done, process } = await rig.started();
    const replay = new AcpReplay([...openingSteps("SESSION-1", MODEL), stepOut(4, "session/prompt"), stepInResult(4, { stopReason: "end_turn", _meta: { usage } })]);
    assert.ok(await replay.play(process), replay.why);
    record = onlyUsage(rig, await replyOf(done));
  });
  return record;
}

// A turn's usage is its own: the one-shot reads it from the end line (the lines before it are one for each model response and are not counted
// again). Input counts every token charged for, cached or not; the cost is the CLI's own and is left out when it reports none. The end line:
// 11,595 uncached input, 6 read from the cache, 54 output.
test("GrokCli.UsageIsTheTurnsOwn", async () => {
  const usage = await textUsageOf(captureTexts("text.ndjson"), []);
  assert.equal(usage.tokens_in, 11601);
  assert.equal(usage.tokens_cached, 6);
  assert.equal(usage.tokens_out, 54);
  assert.ok(usage.cost_usd === undefined || usage.cost_usd === null, "the CLI reported no cost");
});

// A turn that read a file: the figures of its end line, with a cache of 3,086.
test("GrokCli.UsageIsTheTurnsOwnForATurnThatReadAFile", async () => {
  const usage = await textUsageOf(captureTexts("text_files.ndjson"), [findInput(captureLines("text_hooks_partial.ndjson"), "read_file")]);
  assert.equal(usage.tokens_in, 3133);
  assert.equal(usage.tokens_cached, 3086);
  assert.equal(usage.tokens_out, 152);
});

// A cost on the end line is carried as it stands.
test("GrokCli.UsageIsTheTurnsOwnACostOnTheEndLineIsCarried", async () => {
  const usage = await textUsageOf([
    '{"type":"text","data":"ok"}',
    '{"type":"end","stopReason":"end_turn","usage":{"input_tokens":10,"cache_read_input_tokens":5,"cache_creation_input_tokens":2,"output_tokens":3},"total_cost_usd":0.5}'], []);
  assert.equal(usage.tokens_in, 17);
  assert.equal(usage.tokens_cached, 5);
  assert.equal(usage.cost_usd, 0.5);
});

// The server's usage is the figures of the answer to the prompt, which count the cache inside the input; the notices around it (a figure for each
// model response, a figure for the turn) add nothing.
test("GrokCli.UsageIsTheTurnsOwnOnTheServerMode", async () => {
  const usage = await serverUsageOf("server.ndjson", []);
  assert.equal(usage.tokens_in, 10560);
  assert.equal(usage.tokens_cached, 6);
  assert.equal(usage.tokens_out, 32);
  assert.ok(usage.cost_usd === undefined || usage.cost_usd === null);
});

// The server's tool run is one turn with one record, whatever figures its notices carry.
test("GrokCli.UsageIsTheTurnsOwnOnTheServerModeForATurnThatRanATool", async () => {
  const usage = await serverUsageOf("server_tools.ndjson", [findInput(captureLines("server_hooks.ndjson"), "read_file")]);
  assert.equal(usage.tokens_in, 21143);
  assert.equal(usage.tokens_cached, 17513);
  assert.equal(usage.tokens_out, 179);
});

// The cost of a turn is the ticks the answer reports, ten billion to the dollar.
test("GrokCli.UsageIsTheTurnsOwnTheCostIsTheTicksTheAnswerReports", async () => {
  const usage = await answeredUsageOf({ inputTokens: 100, outputTokens: 10, cachedReadTokens: 40, costUsdTicks: 25000000, costIsPartial: false });
  assert.equal(usage.cost_usd, 0.0025);
});

// A cost the CLI says is only a part is left out.
test("GrokCli.UsageIsTheTurnsOwnAPartialCostIsLeftOut", async () => {
  const usage = await answeredUsageOf({ inputTokens: 100, outputTokens: 10, cachedReadTokens: 40, costUsdTicks: 25000000, costIsPartial: true });
  assert.ok(usage.cost_usd === undefined || usage.cost_usd === null);
});

// The CLI's documents name a rate limit (the answer to a prompt fails with the error code -32003 and the stop reason rate_limit) but no run recorded
// one, so the plugin sends no `limit` event and no recording of a limit is claimed: the recorded streams and server runs hold none, and each holds
// its first event.
test("GrokCli.NoRecordedRunHoldsARateLimit", () => {
  for (const file of ["text.ndjson", "text_files.ndjson", "text_error.ndjson"]) {
    const text = captureText(file);
    assert.ok(text.includes('"available_commands"'), `${file}: the recording holds no first event`);
    for (const word of ["rate_limit", "-32003", '"limit"', "plan_limits"]) assert.ok(!text.includes(word), `${file}: ${word}`);
  }
  for (const file of ["server.ndjson", "server_tools.ndjson"]) {
    const text = captureText(file);
    assert.ok(text.includes('"tag":"initialize"'), `${file}: the recording holds no first event`);
    for (const word of ["rate_limit", "-32003", "plan_limits"]) assert.ok(!text.includes(word), `${file}: ${word}`);
  }
  return Promise.resolve();
});

/** The turn's context rides the head of the turn's message: the CLI discards what a hook before a prompt prints and the hook after a tool is not
 *  one it has run, so the facts name the channel `message` and the config registers neither. */
async function expectTheContextRidesTheMessage(textMode) {
  const modes = pluginFacts().modes;
  const mode = textMode ? "text" : "server";
  assert.equal(modes[mode].context, "message");
  assert.ok(!(modes[mode].after_tool ?? false));
  await withGrok({ textMode }, async (rig) => {
    await rig.started();
    const config = await rig.config();
    assert.ok(!config.includes("UserPromptSubmit"));
    assert.ok(!config.includes("PostToolUse"));
  });
}

// The turn's context rides the head of the turn's message on the server mode, and the config registers no hook for it.
test("GrokCli.TheTurnsContextRidesTheMessage", () => expectTheContextRidesTheMessage(false));

// The same holds on the text mode.
test("GrokCli.TheTurnsContextRidesTheMessageOnTheTextMode", () => expectTheContextRidesTheMessage(true));

// A turn that carries a context segment sends it ahead of the message in the prompt sent to the session, as a resource block apart from the
// words (this recording's agent takes embedded context), and the message follows whole as the text block.
test("GrokCli.TheTurnsContextLeadsTheMessageInThePromptOfItsSession", () =>
  withGrok({}, async (rig) => {
    const note = "Context note from Beethoven: the courier's name is Marisol Quent.";
    const text = "and now the question";
    const segment = { id: "memory:note:courier:1", type: "Memory", text: note };
    const { process } = await openCall(rig, { text, extra: { segments: [segment] } });
    const prompts = withMethod(process.lines(), "session/prompt");
    assert.equal(prompts.length, 1);
    assert.equal(paramOf(prompts[0], "sessionId"), "SESSION-1");
    const blocks = prompts[0].params.prompt;
    assert.equal(blocks.length, 2, JSON.stringify(blocks));
    assert.equal(blocks[0].type, "resource");
    assert.ok(blocks[0].resource.text.includes(note), blocks[0].resource.text);
    assert.equal(blocks[1].type, "text");
    assert.ok(blocks[1].text.endsWith(text), blocks[1].text);
  }));

// A plain call whose ask holds three messages (a question, its answer and the next question) reaches the CLI with all three, in the order of the
// chat: the session's prompt holds the history, not only the last message.
test("GrokCli.APlainCallIsOpenedWithTheWholeTranscript", () =>
  withGrok({}, async (rig) => {
    const text = "and what is the second harbour called";
    const asked = "name the first harbour on the coast";
    const answered = "The first harbour is Tern Quay.";
    const { process } = await openCall(rig, { text, extra: { earlier: [message("user", asked), message("assistant", answered)] } });
    const prompts = withMethod(process.lines(), "session/prompt");
    assert.equal(prompts.length, 1);
    const sent = promptTextOf(prompts[0]);
    const firstAt = sent.indexOf(asked);
    const answerAt = sent.indexOf(answered);
    const lastAt = sent.indexOf(text);
    assert.notEqual(firstAt, -1, `the first message is missing from the prompt: ${sent}`);
    assert.notEqual(answerAt, -1, `the answer is missing from the prompt: ${sent}`);
    assert.notEqual(lastAt, -1, sent);
    assert.ok(firstAt < answerAt, `the history is out of order: ${sent}`);
    assert.ok(answerAt < lastAt, `the history is out of order: ${sent}`);
  }));

// A stop on the server cancels the call's session and leaves the server up; the cancel is a notification, so no answer is awaited.
test("GrokCli.AStopCancelsTheServersSessionAndKillsTheOneShot", () =>
  withGrok({}, async (rig) => {
    const { process, done } = await openCall(rig, {});
    await rig.stop(done);
    await awaitWritten(rig, process, "session/cancel", 1);
    const cancels = withMethod(process.lines(), "session/cancel");
    assert.equal(cancels.length, 1);
    assert.equal(paramOf(cancels[0], "sessionId"), "SESSION-1");
    assert.ok(!("id" in cancels[0]), "the cancel is a request that awaits an answer");
    assert.ok(!("tag" in cancels[0]));
    await rig.settle();
    assert.equal(process.killed(), false, "the stop killed the process every agent rides");
  }));

// A stop on the one-shot mode kills the one-shot, whose process is the call's alone.
test("GrokCli.AStopKillsTheOneShot", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { process, done } = await rig.started();
    await rig.stop(done);
    await rig.engine.changed(() => process.killed(), "the stopped one-shot still runs");
    await rig.settle();
    assert.equal(process.killed(), true);
  }));

// A stop of a call whose session the CLI has not named yet (its session/new still in flight) kills nothing and writes nothing: the one process
// carries every other agent. When the CLI then names the session, it is never prompted.
test("GrokCli.AStopWithNoSessionYetKillsNothing", () =>
  withGrok({}, async (rig) => {
    const { process, done } = await rig.started("count to ten");
    const replay = new AcpReplay(openingSteps("SESSION-A", MODEL));
    assert.ok(await replay.playUntil(process, 5), replay.why);
    const before = process.lines().length;
    await rig.stop(done);
    await rig.settle();
    assert.equal(process.killed(), false, "a stop with no session to cancel killed the process every agent rides");
    assert.equal(process.lines().length, before, "a stop with no session to cancel wrote a line");
    assert.equal(withMethod(process.lines(), "session/cancel").length, 0);
    assert.ok(await replay.play(process), replay.why);
    await rig.settle();
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "the stopped call's session was prompted");
    assert.equal(process.killed(), false);
  }));

// The sentence the Endpoints panel shows under the CLI's routes: what the CLI does to the user's machine that no setting stops. It looks through
// the user's Claude Code plugin folder at start-up even with its Claude readers off, and it asks x.ai for its model list at start-up even when only
// a model of the user's own is in use. The account hands it to the panel, and each route carries it.
test("GrokCli.ItsFactsDeclareTheirNotice", () =>
  withGrok({ settings: { models_on: [], routes: [{ register: "grok-near", model: MODEL, base_url: "http://127.0.0.1:11434/v1" }] } }, async (rig) => {
    assert.equal(pluginFacts().notice, true);
    for (const [lang, text] of packWords(NOTICE_KEY)) assert.equal(typeof text, "string", `${lang} pack holds no notice`);
    const notice = packWords(NOTICE_KEY).find(([lang]) => lang === "en")[1];
    assert.ok(notice.includes("~/.claude/plugins/"), notice);
    assert.ok(notice.includes("x.ai"), notice);
    assert.ok(notice.includes("start"), notice);
    await rig.engine.ask("account", "status", {});
    assert.equal(await sectionNoticeKey(rig.engine), NOTICE_KEY, "the section is not given the plugin's notice key");
    const routes = await rig.routes();
    assert.equal(routes.length, 1);
    assert.ok(!("notice" in routes[0]), "a route carries no notice; the account holds it");
  }));

// ---- several agents carried in one Grok process, one recorded capture per case ------------------------------------------------------------------

/** The `field` of the run tagged @p tag in the JSON capture @p file, and what a recorded run says each session's turns gave. */
function runOf(capture, tag) { return capture.runs.find((run) => run.tag === tag); }
const stepLine = (step) => (step && typeof step === "object" && step.line && typeof step.line === "object" ? step.line : null);

/** The text of the first prompt the recording's driver sent to session @p session, empty when it sent none. */
function recordedPromptOf(protocol, session) {
  for (const step of protocol) {
    const line = stepLine(step);
    if (step.dir === "out" && line?.method === "session/prompt" && line.params?.sessionId === session) return promptTextOf(line);
  }
  return "";
}

/** The first turn's reply of session @p session in @p protocol: its message chunks joined up to the answer of its prompt; empty when it had none. */
function firstReplyOf(protocol, session) {
  const prompted = new Map();
  let soFar = "";
  for (const step of protocol) {
    const line = stepLine(step);
    if (line === null) continue;
    if (step.dir === "out" && line.method === "session/prompt") prompted.set(line.id, line.params?.sessionId);
    else if (step.dir === "in" && line.method === "session/update" && line.params?.sessionId === session) {
      if (line.params.update?.sessionUpdate === "agent_message_chunk") soFar += line.params.update.content?.text ?? "";
    } else if (step.dir === "in" && line.method === undefined && "result" in line && prompted.get(line.id) === session) return soFar;
  }
  return "";
}

/** The request fields two agents of the plugin's one process can differ in, read off its facts: the model, the effort where a mode the process
 *  runs takes one and the facts name its levels, each role's own prompt; where the process carries sessions, also each session's own folder and
 *  what a coordinator sets that a plain call does not. */
function fieldsAgentsDifferIn(facts) {
  const block = facts.process;
  const carried = block.carries ?? [];
  const fields = ["model"];
  const modes = [facts.modes[block.mode], facts.mcp];
  for (const name of carried) modes.push(name === "mcp" ? facts.mcp : facts.modes[name]);
  if (modes.some((mode) => mode?.takes_effort === true) && (facts.effort?.values ?? []).length > 0) fields.push("effort");
  fields.push("system_prompt");
  if (carried.length > 0) fields.push("cwd", "mcp", "served", "max_turns");
  return fields;
}

// The process block, as the captures of several agents in one Grok process decided it: the server mode starts the one process; plain calls and
// coordinators ride it; each session sets its own model and effort (session/set_config_option), its system prompt, its folder, its MCP server and
// its served tools. No session carries an address or a key; no session starts subagents; the manifest names the captures the block rests on; and it
// carries each field two agents of the plugin can differ in.
test("GrokCli.ProcessBlockCarriesWhatTheCapturesShowed", () => {
  const facts = pluginFacts();
  assert.ok(facts.process && typeof facts.process === "object", "grok_cli has no process block, though its captures held");
  const block = facts.process;
  assert.equal(block.mode, "server");
  assert.deepEqual([...block.carries].sort(), ["mcp", "server"]);
  for (const field of ["model", "effort", "system_prompt", "cwd", "mcp", "served"]) assert.ok(block.per_session.includes(field), `per_session does not list ${field}`);
  for (const field of ["base_url", "key_env"]) assert.ok(!block.per_session.includes(field), `per_session lists ${field}`);
  assert.ok(!("host" in block), "no session of this process starts subagents");
  for (const field of fieldsAgentsDifferIn(facts)) assert.ok(block.per_session.includes(field), `two agents can differ in ${field}, which no session sets for itself`);
  assert.equal(manifest().capabilities.process.per, "plugin", "the plugin runs one process for each model");
  assert.ok("process" in facts.sources, "sources has no 'process'");
  for (const file of ["process_session_model_effort.json", "process_coordinator_beside_plain.json", "process_stop_one.json"]) {
    assert.ok(facts.sources.process.includes(file), `sources.process does not name ${file}`);
  }
  return Promise.resolve();
});

// Two sessions of one process, each on its own model and effort (process_session_model_effort.json): the process starts on the first session's
// model with no effort and no profile; the second session is switched to its own model, then its own effort, with session/set_config_option before
// its first prompt, and the first, already on the process's model, is switched to nothing. Each session's first turn ends with that turn's own
// reply. (A plain call opens a session of its own, so the later prompts the capture's driver sent to the same sessions are no call's.)
test("GrokCli.SharedProcessReplay", () =>
  withGrok({}, async (rig) => {
    const capture = captureJson("process_session_model_effort.json");
    const run = runOf(capture, "oc0_grok_c2a");
    const protocol = run.protocol;
    const replay = AcpReplay.ofRun(capture, "oc0_grok_c2a");
    const first = await rig.call(recordedPromptOf(protocol, "A"), { model: LOCAL, system: "Do exactly what the user asks. Answer in one short line." });
    const process = await rig.server(0);
    const args = process.child.argv;
    assert.deepEqual(args, ["agent", "-m", LOCAL, "--no-leader", "stdio"]);
    assert.ok(!args.includes("--reasoning-effort"));
    assert.ok(!args.includes("--agent-profile"));
    // The first session is opened before the second call is sent, so the sessions are opened in the recorded order.
    assert.ok(await replay.playUntil(process, replay.stepOf("session/new", 1)), replay.why);
    const second = await rig.call(recordedPromptOf(protocol, "B"), { model: GLM, effort: "low", system: "Do exactly what the user asks. Answer in one short line." });
    assert.ok(await replay.playUntil(process, replay.stepOf("session/prompt", 2)), replay.why);
    const a = await replyOf(first.done);
    const b = await replyOf(second.done);
    assert.ok(!failed(a), a.error);
    assert.ok(!failed(b), b.error);
    assert.equal(a.content, "Ready.");
    assert.equal(b.content, "ready");
    assert.equal(a.model, LOCAL, "the session's first event does not name its own model");
    assert.equal(b.model, GLM, "the session's first event does not name its own model");
    const lines = process.lines();
    const switches = withMethod(lines, "session/set_config_option");
    assert.equal(switches.length, 2, "the switches written are not the recording's two, both for B");
    assert.deepEqual(switches[0].params, { sessionId: "B", configId: "model", value: GLM });
    assert.deepEqual(switches[1].params, { sessionId: "B", configId: "reasoning_effort", value: "low" });
    let lastSwitch = 0;
    lines.forEach((line, at) => { if (line?.method === "session/set_config_option" && paramOf(line, "sessionId") === "B") lastSwitch = at; });
    assert.ok(lastSwitch < placeOf(lines, "session/prompt", "B"), "B was prompted before its model and effort were set");
    for (const prompt of withMethod(lines, "session/prompt")) {
      assert.ok(promptTextOf(prompt).endsWith(recordedPromptOf(protocol, paramOf(prompt, "sessionId"))), `the prompt sent to ${paramOf(prompt, "sessionId")} is not its own`);
    }
  }));

// One session's stop leaves the other running (process_stop_one.json): the stop of A is the server's cancel of A's session alone and kills nothing;
// A's turn ends; B, switched to its own model before its prompt, runs on past A's stop to the end of its reply. The CLI lets the stopped turn's
// model request run to its end, which the plugin cannot change.
test("GrokCli.SharedProcessReplayStopsOneSessionOnly", () =>
  withGrok({}, async (rig) => {
    const capture = captureJson("process_stop_one.json");
    const protocol = runOf(capture, "oc0_grok_c5").protocol;
    const replay = AcpReplay.ofRun(capture, "oc0_grok_c5");
    const a = await rig.call(recordedPromptOf(protocol, "A"), { model: LOCAL });
    const process = await rig.server(0);
    assert.ok(await replay.playUntil(process, replay.stepOf("session/new", 1)), replay.why);
    const b = await rig.call(recordedPromptOf(protocol, "B"), { model: GLM });
    assert.ok(await replay.playUntil(process, replay.stepOf("session/cancel")), replay.why);
    await rig.stop(a.done);
    // The cancel's step waits for the library's own session/cancel; then the run plays on to the end of B's turn (the capture's later prompt of A is no
    // plain call's: a call opens a session of its own).
    assert.ok(await replay.playUntil(process, replay.stepOf("session/cancel") + 1), replay.why);
    let bEnded = false;
    b.done.then(() => { bEnded = true; }, () => {});
    await rig.settle();
    assert.equal(bEnded, false, "the other session's turn ended with the stop");
    assert.ok(await replay.playUntil(process, replay.stepOf("session/prompt", 2)), replay.why);
    const reply = await replyOf(b.done);
    assert.equal(process.killed(), false, "the stop of one agent killed the process every agent rides");
    const lines = process.lines();
    const cancels = withMethod(lines, "session/cancel");
    assert.equal(cancels.length, 1);
    assert.deepEqual(cancels[0].params, { sessionId: "A" });
    const switches = withMethod(lines, "session/set_config_option");
    assert.equal(switches.length, 1, "the switches written are not the recording's one, for B");
    assert.deepEqual(switches[0].params, { sessionId: "B", configId: "model", value: GLM });
    assert.ok(!failed(reply), reply.error);
    assert.equal(reply.content, firstReplyOf(protocol, "B"), "the other session's turn lost its text");
    assert.ok(reply.content);
  }));

// A tool step the CLI never ran is no call it ran without Beethoven deciding it: the model called the CLI's own read_file with arguments it could
// not read, the CLI answered "Failed to parse arguments for tool `read_file`" and ran nothing, so no hook fired. The turn's answer stands. Counted
// as undecided, one such step failed a writer's finished turn and cooled its route (live combination #10; the update's form as the CLI reports a
// failed step, recorded on 1.0.25).
test("GrokCli.AToolStepTheCliCouldNotParseIsNoUndecidedRun", () =>
  withGrok({}, async (rig) => {
    const { done, process } = await rig.started("read the tests", { agent: "writer-agent" });
    const replay = new AcpReplay([...openingSteps("S-W", MODEL), stepOut(4, "session/prompt"),
      stepUpdate("S-W", { sessionUpdate: "tool_call", toolCallId: "call_euhue3t3", title: "read_file", rawInput: { path: "tests/test_pipeline.py" }, _meta: { "x.ai/tool": { name: "read_file" } } }),
      stepUpdate("S-W", { sessionUpdate: "tool_call_update", toolCallId: "call_euhue3t3", status: "failed", content: [{ type: "content", content: { type: "text",
        text: "Failed to parse arguments for tool `read_file`: missing field `target_file`\n\nYour original arguments:\n{\"path\":\"tests/test_pipeline.py\"}" } }] }),
      stepChunk("S-W", "done"), stepInResult(4, { stopReason: "end_turn" })]);
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(!String(body.error ?? "").includes("without Beethoven deciding it"), body.error);
    assert.equal(body.content, "done");
  }));

// The process's home defines every model the plugin's routes name, each with the route's endpoint and key variable, so a session switched to any of
// them runs on its own entry. Each model is defined once.
test("GrokCli.TheStartDefinesEveryRouteModel", () => {
  const address = "http://127.0.0.1:11434/v1";
  const routes = [{ register: "grok-near", model: MODEL, base_url: address, api_key_env: "BVN_GROK_KEY" },
    { register: "grok-far", model: GLM, base_url: address, api_key_env: "BVN_GROK_KEY" }];
  return withGrok({ settings: { routes } }, async (rig) => {
    await rig.started("reply with the word ready", { route: "grok-near", base_url: address, api_key_env: "BVN_GROK_KEY", has_key: true, key: "route-key-0001" });
    const config = await rig.config();
    for (const model of [MODEL, GLM]) {
      const header = `[model."${model}"]`;
      assert.equal(headerCount(config, header), 1, `the home does not define the route model once: ${config}`);
      const section = sectionOf(config, header);
      assert.equal(valueOf(section, "model"), `"${model}"`, config);
      assert.equal(valueOf(section, "base_url"), `"${address}"`, config);
      assert.equal(valueOf(section, "env_key"), '"BVN_ROUTE_KEY"', config);
    }

    // The prompt a Grok coordinator is given is told redactions may appear while redaction is on: its section has a `.redaction` sibling, carried
    // only by the book that holds the tag, whose words name the stand-in labels such as [GIVEN_1]; the coordinator's own words stay free of them.
    const xml = pluginText("prompts/system/grok_cli.en.xml");
    const promptSection = (id) => {
      const found = new RegExp(`<bvn-section id="${id.split(".").join("[.]")}"([^>]*)>([^]*?)</bvn-section>`).exec(xml);
      return found === null ? undefined : { attributes: found[1], text: found[2].replace(/<[^>]+>/g, "") };
    };
    const body = promptSection("grok_cli.coordinator_body");
    const note = promptSection("grok_cli.coordinator_body.redaction");
    assert.ok(body, "the section 'grok_cli.coordinator_body' is missing");
    assert.ok(note, "the file has no section 'grok_cli.coordinator_body.redaction'");
    assert.match(note.attributes, /tags="redaction"/);
    assert.ok(note.text.includes("[GIVEN_1]"), note.text);
    assert.ok(!body.text.includes("[GIVEN_1]"), "the coordinator's own words carry the note while redaction is off");
  });
});

// A route model's name is the key of its entry in the home's configuration, always quoted, and quoted as a string: a name holding a double quote is
// escaped, a name holding a backslash is a literal string, and a control character in a name is escaped, never dropped.
test("GrokCli.AModelsNameIsAQuotedKeyInTheHomeConfig", () => {
  const address = "http://127.0.0.1:11434/v1";
  const names = { quoted: 'a"b', backslash: "dir\\model", control: "a\u0007b\tc" };
  const routes = [{ register: "grok-near", model: MODEL, base_url: address, api_key_env: "BVN_GROK_KEY" },
    ...Object.entries(names).map(([register, model]) => ({ register: `grok-${register}`, model, base_url: address, api_key_env: "BVN_GROK_KEY" }))];
  return withGrok({ settings: { routes } }, async (rig) => {
    await rig.started("reply with the word ready", { route: "grok-near", base_url: address, api_key_env: "BVN_GROK_KEY", has_key: true, key: "route-key-0001" });
    const config = await rig.config();
    assert.ok(config.includes('[model."a\\"b"]'), config);
    assert.ok(config.includes('model = "a\\"b"'), config);
    assert.ok(config.includes("[model.'dir\\model']"), config);
    assert.ok(config.includes('model = "dir\\\\model"'), config);
    assert.ok(config.includes('model = "a\\u0007b\\tc"'), config);
  });
});

// The one-shot stream of a run with no login ends in the CLI's own words, and the call fails with them.
test("GrokCli.ServedModesReplayTheOneShotStreamWithNoLogin", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, captureTexts("no_login_text.ndjson"), []);
    const body = await replyOf(done);
    assert.ok(failed(body), "a run with no login did not fail");
    assert.ok(String(body.error).includes("Not signed in"), body.error);
  }));

// The server mode's turn of the coordinator's recording (mcp.ndjson), its hook inputs sent as the CLI's hook command sends them: the call ends
// with a reply and no error, on the model of the call.
test("GrokCli.ServedModesReplayTheMcpTurn", () =>
  withGrok({}, async (rig) => {
    const { done, process, replay } = await openCall(rig, { agent: "mcp-agent", recording: "mcp.ndjson" });
    for (const input of captureLines("mcp_hooks.ndjson")) await rig.hookOf(replay.rewritten(input));
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(body.content);
    assert.equal(body.model, MODEL);
  }));

// A session whose model takes no reasoning effort (a routed model: the CLI lists only the model among the session's options) is not given one, and
// is prompted: set, the CLI refused it ("Invalid params", "unknown reasoning_effort value"), the call failed and its route cooled (checked by hand on
// 1.0.25 with glm-5.3-flash:cloud, 2026-11-08). An effort the options do list is set.
test("GrokCli.AnEffortTheSessionDoesNotOfferIsNotSet", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("count to ten", { effort: "medium" });
    const steps = openingSteps("S-A", MODEL);
    steps[5].line.result.configOptions = [{ id: "model", category: "model", type: "select", currentValue: MODEL, options: [{ value: MODEL, name: MODEL }] }];
    const replay = new AcpReplay(steps);
    assert.ok(await replay.play(process), replay.why);
    await awaitWritten(rig, process, "session/prompt", 1);
    assert.equal(withMethod(process.lines(), "session/set_config_option").length, 0, "an effort the session does not offer was set");
  }));

// The process starts with no effort: each session sets its own (a session on the same effort as the request that started the process included), and
// a session that asks for none runs on the CLI's own default, so no session's effort reaches another.
test("GrokCli.TheProcessStartsWithNoEffortAndEverySessionSetsItsOwn", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("count to ten", { effort: "high" });
    assert.ok(!process.child.argv.includes("--reasoning-effort"), `the process starts on one request's effort: ${JSON.stringify(process.child.argv)}`);
    const replay = new AcpReplay([...openingSteps("S-A", MODEL), stepOut(4, "session/new"), stepInResult(4, { sessionId: "S-B", models: { currentModelId: MODEL } })]);
    assert.ok(await replay.playUntil(process, 6), replay.why);
    await awaitWritten(rig, process, "session/set_config_option", 1);
    const aSwitches = withMethod(process.lines(), "session/set_config_option");
    assert.equal(aSwitches.length, 1);
    assert.deepEqual(aSwitches[0].params, { sessionId: "S-A", configId: "reasoning_effort", value: "high" });
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "A was prompted before its effort was set");
    await rig.call("count to five", {});
    assert.ok(await replay.playUntil(process, 8), replay.why);
    await awaitWritten(rig, process, "session/prompt", 1);
    assert.equal(withMethod(process.lines(), "session/set_config_option").length, 1, "a session that asks for no effort was given one");
    assert.equal(paramOf(withMethod(process.lines(), "session/prompt")[0], "sessionId"), "S-B");
  }));

