// The hook's inputs and decisions, the recorded turns, the hook's clock and the tool table (split from cli.test.mjs along its section comments; the suite notes follow).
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
import { failed, onlyUsage, backslashed } from "./cli_support.mjs";

// ---- the hook's inputs and the decisions --------------------------------------------------------------------------------------------------

/** What `v.cliHook` makes of @p inputs in a session of the call "CALL": the generic calls each becomes, whole. */
async function filledCalls(engine, inputs) {
  const said = await runVendor(engine,
    `const facts = ${JSON.stringify(pluginFacts())};\n` +
    `const state = { sessions: { "SESSION-1": { call: "CALL" } } };\n` +
    `const inputs = ${JSON.stringify(inputs)};\n` +
    `globalThis.bvnCase = JSON.stringify(inputs.map((input) => v.cliHook({ state, input, facts, shell: "" }).call));\n`);
  return said;
}

// Each recorded hook input becomes the generic call Beethoven decides on, with its own tool and arguments, and each decision becomes the answer the
// CLI's hook reads: an allowed call goes on with the whole input to run on, a refused call is denied with the reason as the tool's result.
test("GrokCli.ServedHookAnswers", () =>
  withGrok({}, async (rig) => {
    await openCall(rig, { agent: "hook-agent" });
    const inputs = captureLines("text_hooks_partial.ndjson");
    assert.ok(inputs.length >= 6);
    let caller = "";
    const served = async (input) => {
      const seen = await rig.throughTheHandler(input);
      assert.ok(seen.served, `the hook input reached no served call: ${JSON.stringify(input)}`);
      assert.equal(seen.served.agent_name, "hook-agent", "the call was not served under its session's agent");
      if (caller === "") caller = seen.served.caller;
      assert.equal(seen.served.caller, caller, "a call of the one session was named by another caller");
      return seen.served;
    };
    // A read: the file's path, the argument the rewrite replaces, and the call named by the id the stream gives it.
    const readInput = findInput(inputs, "read_file");
    let call = await served(readInput);
    assert.equal(call.form, "read");
    assert.equal(call.vendor_tool, "read_file");
    assert.equal(call.served_tool, "read_file");
    assert.deepEqual(call.args, { path: "notes.txt" });
    assert.equal(call.rewrite_key, "target_file");
    assert.equal(call.call_id, "TOOL-USE-1");
    assert.notEqual(call.caller, "", "the hook names no call, so a process of several calls refuses it");
    assert.ok(!call.refusal);
    // The same read made by a subagent, once the CLI has said which session started it: served under that session's call.
    await rig.hookOf(subagentStartInput());
    call = await served(findInput(inputs, "read_file", 1));
    assert.equal(call.call_id, "TOOL-USE-4");

    // A command: the line, no folder of the model's own, and the argument the rewrite replaces.
    call = await served(findInput(inputs, "run_terminal_command"));
    assert.equal(call.form, "command");
    assert.equal(call.served_tool, "run");
    assert.deepEqual(call.args, { line: "echo GROKSHELL-2", cwd: "" });
    assert.equal(call.rewrite_key, "command");
    assert.equal(call.call_id, "TOOL-USE-2");

    // A subagent's start is a start, never a served call; a tool of an MCP server is named by the tool the hook gives and belongs to the table's one
    // tool for MCP calls, with the server the wrapper names.
    const spawn = await rig.throughTheHandler(findInput(inputs, "spawn_subagent"));
    assert.equal(spawn.served, undefined, "the start of a subagent was served as a call");
    assert.ok(allows(spawn.answer), JSON.stringify(spawn.answer));
    call = await served(findInput(inputs, "bvnmock__echo"));
    assert.equal(call.form, "mcp");
    assert.equal(call.vendor_tool, "use_tool");
    assert.equal(call.served_tool, "echo", "the host is asked about the server's own tool");
    assert.equal(call.call_id, "TOOL-USE-6");
    call = await served(findInput(inputs, "search_tool"));
    assert.equal(call.form, "inert");
    assert.equal(call.vendor_tool, "search_tool");
    assert.ok(!call.served_tool);

    // The tools no recording shows an input for take the input names of the CLI's source, from the recorded read's input.
    const made = (tool, toolInput) => served(madeInput(readInput, tool, toolInput, "TOOL-USE-SYNTH"));
    call = await made("write", { file_path: "out.txt", content: "fresh file\n" });
    assert.equal(call.served_tool, "create_file");
    assert.deepEqual(call.args, { path: "out.txt", text: "fresh file\n" });
    assert.equal(call.rewrite_key, "file_path");
    call = await made("search_replace", { file_path: "a.txt", old_string: "one", new_string: "ONE", replace_all: true });
    assert.equal(call.served_tool, "replace_text");
    assert.deepEqual(call.args, { path: "a.txt", old: "one", new: "ONE", all: true });
    assert.equal(call.rewrite_key, "file_path");
    call = await made("list_dir", { target_directory: "src" });
    assert.equal(call.served_tool, "list_files");
    assert.deepEqual(call.args, { path: "src", pattern: "" });
    assert.equal(call.rewrite_key, "target_directory");
    // A search's pattern is a regular expression; -i is ignore-case, a file type is a glob when none is given, and the multiline option is refused
    // with the tell that names it.
    call = await made("grep", { pattern: "needle", path: "src", "-i": true, type: "md" });
    assert.equal(call.served_tool, "search");
    assert.deepEqual(call.args, { text: "needle", path: "src", glob: "*.md", regex: true, ignore_case: true });
    assert.equal(call.rewrite_key, "path");
    assert.ok(!call.refusal);
    call = await made("grep", { pattern: "needle", glob: "docs/*", type: "md" });
    assert.equal(call.args.glob, "docs/*");
    call = await made("grep", { pattern: "a.*b", multiline: true });
    assert.equal(call.refusal, "serve.no_multiline");
    // The web is answered, never rewritten.
    call = await made("web_search", { query: "harbour tides" });
    assert.equal(call.form, "answer");
    assert.equal(call.served_tool, "web");
    assert.deepEqual(call.args, { query: "harbour tides" });
    assert.ok(!call.rewrite_key);
    call = await made("web_fetch", { url: "https://example.com/harbour" });
    assert.equal(call.served_tool, "web");
    assert.deepEqual(call.args, { url: "https://example.com/harbour" });
    assert.ok(!call.rewrite_key);

    // The decisions. An allowed call carries the whole input to run on (the CLI blocks an input that does not pass its tool's schema), with the
    // argument the rewrite replaced.
    const stage = "/ram/stage/notes.txt";
    rig.state.verdict = allowedWith({ target_file: stage }, "target_file");
    const staged = await rig.hookOf(readInput);
    assert.equal(typeof staged, "object", JSON.stringify(staged));
    assert.ok(allows(staged), JSON.stringify(staged));
    assert.equal(staged.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.deepEqual(updatedOf(staged), { target_file: stage });
    // An allowed call that is not rewritten runs on the CLI's own input: an empty one would fail the tool's schema.
    rig.state.verdict = allowedWith({}, "");
    const unchanged = await rig.hookOf(readInput);
    assert.ok(allows(unchanged), JSON.stringify(unchanged));
    assert.deepEqual(updatedOf(unchanged), readInput.tool_input, JSON.stringify(unchanged));

    // A command runs in the foreground and to its end: the wait is as long as Beethoven lets the call run, at most the CLI's own limit of five
    // minutes (a timeout of 0 sends it to the background). The input is the recorded command's, its line rewritten; the rewrite adds no member the
    // tool's own input does not have (the CLI blocks an input that fails the tool's schema).
    rig.state.verdict = allowedWith({ command: "RELAY-LINE" }, "command");
    const command = await rig.hookOf(findInput(inputs, "run_terminal_command"));
    const updated = updatedOf(command);
    assert.equal(updated.command, "RELAY-LINE", JSON.stringify(command));
    assert.equal(updated.description, "print a marker", JSON.stringify(command));
    assert.equal(updated.timeout, 300000, JSON.stringify(command));
    assert.ok(!("run_in_background" in updated), `a member no recording of the tool shows: ${JSON.stringify(updated)}`);

    // A refusal denies the call with the tell as the reason, which reaches the model as the tool's failed result, and carries no rewrite. Beethoven's
    // own result, as the reason of a refused web call, reaches the model whole.
    rig.state.verdict = refusedWith("[serve.read_again]");
    assert.deepEqual(await rig.hookOf(readInput), { decision: "deny", reason: "[serve.read_again]" });
    rig.state.verdict = refusedWith("[serve.answer]\nTHE PAGE SAYS HELLO", "THE PAGE SAYS HELLO");
    assert.deepEqual(await rig.hookOf(madeInput(readInput, "web_search", { query: "harbour" }, "TOOL-USE-SYNTH")), { decision: "deny", reason: "[serve.answer]\nTHE PAGE SAYS HELLO" });

    // The CLI lets a call run when its hook fails by any means but an exit of 2 or a deny it can read. The answer a hook gives when Beethoven
    // cannot decide (no engine, a closed session, a plugin's refusal) holds both: the exit code 2 and a deny on stdout.
    const fail = pluginFacts().mcp.hook_fail;
    assert.equal(fail.exit_code, 2);
    const failed = JSON.parse(fail.stdout);
    assert.equal(failed.decision, "deny");
    assert.ok(failed.reason);

    // Every tool of the table that Beethoven serves or follows fills the call the vendor's own function for that tool filled before the table
    // carried the mapping: the served tool, each served argument, the argument a rewrite replaces, the agent a subagent is started as, and a
    // refusal. Eight of the nine are read from the recorded hook inputs of the server mode (server_hooks.ndjson); web_fetch is in no recording,
    // and neither is a read's window, a search by file type or a multiline search: those inputs are written from the functions. The whole call
    // is compared, so a member the fill adds or drops fails.
    {
      const facts = pluginFacts();
      const recorded = captureLines("server_hooks.ndjson");
      const recordedCall = (tool, servedTool, servedArgs, rewriteKey, spawn = "") => {
        const input = findInput(recorded, tool);
        assert.ok(input, `server_hooks.ndjson holds no call of ${tool}`);
        return { source: "server_hooks.ndjson", input, servedTool, servedArgs, rewriteKey, spawn, refusal: "" };
      };
      // A hook input before the tool @p tool made from a recorded input and written from the function that filled the tool's call.
      const writtenCall = (tool, toolInput, servedTool, servedArgs, rewriteKey, refusal = "") =>
        ({ source: "written from the function", input: madeInput(findInput(recorded, "read_file"), tool, toolInput, "TOOL-USE-WRITTEN"), servedTool, servedArgs, rewriteKey, spawn: "", refusal });
      const cases = [
        recordedCall("read_file", "read_file", { path: "notes.txt" }, "target_file"),
        recordedCall("run_terminal_command", "run", { line: "echo GROKSHELL-2", cwd: "" }, "command"),
        recordedCall("spawn_subagent", "", {}, "", "explore"),
        recordedCall("write", "create_file", { path: "fu_write.txt", text: "FU-WRITE-1" }, "file_path"),
        recordedCall("search_replace", "replace_text", { path: "edit_me.txt", old: "CRANE-1", new: "CRANE-2", all: false }, "file_path"),
        recordedCall("grep", "search", { text: "HERON", path: "", glob: "", regex: true }, "path"),
        recordedCall("list_dir", "list_files", { path: ".", pattern: "" }, "target_directory"),
        recordedCall("web_search", "web", { query: "Agent Client Protocol specification" }, ""),
        writtenCall("web_fetch", { url: "https://example.com/harbour" }, "web", { url: "https://example.com/harbour" }, ""),
        writtenCall("read_file", { target_file: "notes.txt", offset: null, limit: 10 }, "read_file", { path: "notes.txt", from: "1", to: "10" }, "target_file"),
        writtenCall("read_file", { target_file: "notes.txt", offset: 4, limit: 3 }, "read_file", { path: "notes.txt", from: "4", to: "6" }, "target_file"),
        writtenCall("read_file", { target_file: "notes.txt", offset: 0 }, "read_file", { path: "notes.txt", from: "1" }, "target_file"),
        writtenCall("read_file", { target_file: "notes.txt", offset: -3, limit: 3 }, "read_file", { path: "notes.txt" }, "target_file", "serve.denied"),
        writtenCall("search_replace", { file_path: "a.txt", old_string: "a", new_string: "b", replace_all: true }, "replace_text", { path: "a.txt", old: "a", new: "b", all: true }, "file_path"),
        writtenCall("grep", { pattern: "heron", path: "src", type: "ts", "-i": true }, "search", { text: "heron", path: "src", glob: "*.ts", regex: true, ignore_case: true }, "path"),
        writtenCall("grep", { pattern: "heron", glob: "*.md", type: "ts", multiline: true }, "search", { text: "heron", path: "", glob: "*.md", regex: true }, "path", "serve.no_multiline"),
      ];
      // Every entry that serves a tool of Beethoven's or follows a start of a subagent has a case here.
      const covered = new Set(cases.map((one) => one.input.toolName));
      for (const [name, entry] of Object.entries(facts.tools)) {
        if ((entry.tool ?? "") !== "" || entry.form === "spawn") assert.ok(covered.has(name), `no case fills the call of ${name}`);
      }
      const said = await filledCalls(rig.engine, cases.map((one) => one.input));
      assert.equal(said.length, cases.length);
      cases.forEach((one, at) => {
        const expected = { hook: "tool", tool: one.input.toolName, mcp_server: "", served: "", served_tool: one.servedTool, served_args: one.servedArgs, rewrite_key: one.rewriteKey,
          args: one.input.toolInput ?? {}, spawn: one.spawn, call_id: one.input.toolUseId, caller: "CALL", session_call: "CALL" };
        if (one.refusal !== "") expected.refusal = one.refusal;
        assert.deepEqual(said[at], expected, `${one.input.toolName} (${one.source}) filled ${JSON.stringify(said[at])}`);
      });
    }
  }));

// A command's wait follows the call's own clock when it is shorter than the CLI's limit: the library's call clock is a setting, and the timeout is
// that many seconds in milliseconds.
test("GrokCli.ServedHookAnswersAShortCallClockCutsTheCommandWait", () =>
  withGrok({ librarySettings: { cli_host: { call_timeout_s: 45 } } }, async (rig) => {
    await openCall(rig, { agent: "hook-agent" });
    rig.state.verdict = allowedWith({ command: "RELAY-LINE" }, "command");
    const command = await rig.hookOf(findInput(captureLines("text_hooks_partial.ndjson"), "run_terminal_command"));
    const updated = updatedOf(command);
    assert.equal(updated.command, "RELAY-LINE", JSON.stringify(command));
    assert.equal(updated.timeout, 45000, JSON.stringify(command));
  }));

// A read with one bound is still a window: the CLI counts lines from 1 and reads from line 1 when the offset is 0, an offset alone runs to the end,
// a limit alone starts at the first line, and an offset from the end of the file cannot be carried by the served read.
test("GrokCli.AReadWithOneBoundIsStillAWindow", () =>
  withGrok({}, async (rig) => {
    await openCall(rig, { agent: "window-agent" });
    const base = findInput(captureLines("text_hooks_partial.ndjson"), "read_file");
    const servedOf = async (options) => {
      const seen = await rig.throughTheHandler(madeInput(base, "read_file", { ...options, target_file: "big.txt" }, "TOOL-USE-SYNTH"));
      assert.ok(seen.served, "the read reached no served call");
      return seen.served;
    };
    assert.deepEqual((await servedOf({})).args, { path: "big.txt" });
    assert.deepEqual((await servedOf({ offset: 10 })).args, { path: "big.txt", from: "10" });
    assert.deepEqual((await servedOf({ limit: 5 })).args, { path: "big.txt", from: "1", to: "5" });
    assert.deepEqual((await servedOf({ offset: 10, limit: 5 })).args, { path: "big.txt", from: "10", to: "14" });
    assert.deepEqual((await servedOf({ offset: 0, limit: 1000 })).args, { path: "big.txt", from: "1", to: "1000" });
    assert.equal((await servedOf({ offset: -3 })).refusal, "serve.denied");
  }));

// A call is a call of an MCP server only when the hook names a tool of one (<server>__<tool>) or the dispatcher itself; a native tool whose
// arguments happen to hold the dispatcher's two members is still that native tool.
test("GrokCli.AToolWhoseInputLooksLikeTheDispatchersIsStillItsOwnTool", () =>
  withGrok({}, async (rig) => {
    await openCall(rig, { agent: "dispatch-agent" });
    const inputs = captureLines("server_hooks.ndjson");
    const base = findInput(inputs, "read_file");
    assert.ok(base);
    const looks = madeInput(base, "read_file", { target_file: "notes.txt", tool_name: "bvn__echo", tool_input: {} }, "TOOL-USE-SYNTH");
    const seen = await rig.throughTheHandler(looks);
    assert.ok(seen.served);
    assert.equal(seen.served.vendor_tool, "read_file");
    assert.equal(seen.served.served_tool, "read_file");
    const whole = (await filledCalls(rig.engine, [looks, findInput(inputs, "bvnmock__echo")]));
    assert.equal(whole[0].mcp_server, "");
    // The recorded call of an MCP server is still one.
    const mcp = await rig.throughTheHandler(findInput(inputs, "bvnmock__echo"));
    assert.ok(mcp.served);
    assert.equal(mcp.served.vendor_tool, "use_tool");
    assert.equal(whole[1].mcp_server, "bvnmock");
  }));

// Every tool the CLI lists is a key of the table, with the form and the names the library needs to decide it; the hook names each tool as the
// list does.
test("GrokCli.TableCoversTheTools", () => {
  const facts = pluginFacts();
  const tools = facts.tools;
  // The lists the CLI printed in the recorded runs: all 26 tools of a plain run, and the three a run restricted to.
  for (const [file, count] of [["text.ndjson", 26], ["text_error.ndjson", 26], ["text_files.ndjson", 3]]) {
    const listed = captureLines(file).find((line) => line.type === "available_commands")?.tools;
    assert.ok(Array.isArray(listed), `${file}: the recording lists no tools`);
    assert.equal(listed.length, count, file);
    for (const tool of listed) assert.ok(tool in tools, `${file}: the list names ${tool}, which the tool table does not name`);
  }
  // The 26 tools of the list, the fetch tool the CLI leaves off unless it is switched on, and the tool a coordinator that waits for its subagents calls.
  assert.equal(Object.keys(tools).length, 28);
  const forms = {
    read_file: "read", write: "write", search_replace: "edit", run_terminal_command: "command", grep: "stage_tree", list_dir: "stage_tree",
    web_search: "answer", web_fetch: "answer", spawn_subagent: "spawn", use_tool: "mcp", search_tool: "inert", todo_write: "inert",
    get_command_or_subagent_output: "inert", wait_commands_or_subagents: "inert", kill_command_or_subagent: "inert",
  };
  for (const [tool, form] of Object.entries(forms)) {
    assert.ok(tool in tools, tool);
    assert.equal(tools[tool].form, form, tool);
  }
  for (const [name, tool] of Object.entries(tools)) assert.ok(!tool.hook_name, name);
  assert.equal(tools.run_terminal_command.shell, "powershell");

  // Every other tool is refused with a tell the host holds.
  let denied = 0;
  for (const [name, tool] of Object.entries(tools)) {
    if (name in forms) {
      assert.ok(!tool.tell, `${name} is served and names a refusal`);
      continue;
    }
    denied += 1;
    assert.equal(tool.form, "deny", name);
    assert.match(String(tool.tell), /^serve\.[a-z_]+$/, `${name} names the tell '${tool.tell}'`);
  }
  assert.equal(denied, 13);
  assert.equal(tools.monitor.tell, "serve.no_background");
  assert.equal(tools.enter_plan_mode.tell, "serve.no_interactive");
  assert.equal(tools.ask_user_question.tell, "serve.denied");

  // The two modes: what the CLI takes after a tool ran and as a turn's context is not a hook it has run (its hook before a prompt discards what the
  // hook prints), so the context is the head of the turn's message.
  assert.ok("text" in facts.modes && "server" in facts.modes);
  for (const mode of ["text", "server"]) {
    assert.ok(!(facts.modes[mode].after_tool ?? false), mode);
    assert.equal(facts.modes[mode].context, "message", mode);
  }
  assert.equal(facts.modes.text.framing, "lines");
  assert.equal(facts.modes.text.prompt_via, "file");
  assert.equal(facts.modes.server.framing, "jsonrpc");
  assert.equal(facts.modes.server.process, "kept");
  assert.equal(facts.modes.server.concurrent, true);
  return Promise.resolve();
});

// Every hook input the recordings hold lands on a tool of the table, and the forms the recordings show are read: a read, a command, a subagent
// start, an MCP call and the inert lookup.
test("GrokCli.TableCoversTheToolsEveryRecordedHookLandsOnOne", () =>
  withGrok({}, async (rig) => {
    const tools = pluginFacts().tools;
    await openCall(rig, { agent: "table-agent" });
    await rig.hookOf(subagentStartInput());
    const seen = new Set();
    for (const input of captureLines("text_hooks_partial.ndjson")) {
      const one = await rig.throughTheHandler(input);
      if (one.served) {
        assert.ok(one.served.vendor_tool in tools, `the hook input of ${input.toolName} lands on '${one.served.vendor_tool}', which the tool table does not name`);
        seen.add(one.served.form);
      } else {
        assert.equal(input.toolName, "spawn_subagent", "a hook input reached no served call");
        seen.add("spawn");
      }
    }
    assert.deepEqual([...seen].sort(), ["command", "inert", "mcp", "read", "spawn"]);
  }));

// The server mode is proven by its recordings: the hook inputs of every served form the table names land on a tool of the table, and the recorded
// inputs of the five tools the first recording lacked are read; the one-shot mode is not proven, and the facts say why. The new recordings are
// scrubbed like the others.
test("GrokCli.TheServerModeIsProvenAndTheOneShotModeSaysWhyNot", () =>
  withGrok({}, async (rig) => {
    const facts = pluginFacts();
    assert.equal(facts.modes.server.served, "proven");
    assert.notEqual(facts.modes.text.served, "proven");
    assert.ok(facts.sources["modes.text.served"].includes("--always-approve"), facts.sources["modes.text.served"]);
    await openCall(rig, { agent: "proof-agent" });
    await rig.hookOf(subagentStartInput());
    const inputs = captureLines("server_hooks.ndjson");
    const forms = new Set();
    for (const input of inputs) {
      const one = await rig.throughTheHandler(input);
      if (one.served) {
        assert.ok(one.served.vendor_tool in facts.tools, one.served.vendor_tool);
        assert.ok(!one.served.refusal, one.served.vendor_tool);
        forms.add(one.served.form);
      } else {
        forms.add("spawn");
      }
    }
    for (const form of ["read", "write", "edit", "command", "stage_tree", "answer", "spawn", "mcp", "inert"]) assert.ok(forms.has(form), `no recorded call of served form ${form}`);
    // The recorded inputs of the five tools the first recording lacked.
    const argsOf = async (tool) => (await rig.throughTheHandler(findInput(inputs, tool))).served?.args;
    assert.deepEqual(await argsOf("write"), { path: "fu_write.txt", text: "FU-WRITE-1" });
    assert.deepEqual(await argsOf("search_replace"), { path: "edit_me.txt", old: "CRANE-1", new: "CRANE-2", all: false });
    assert.deepEqual(await argsOf("grep"), { text: "HERON", path: "", glob: "", regex: true });
    assert.deepEqual(await argsOf("list_dir"), { path: ".", pattern: "" });
    assert.deepEqual(await argsOf("web_search"), { query: "Agent Client Protocol specification" });
    // The new recordings are scrubbed like the others.
    const handEdited = facts.sources["fixtures.hand_edited"];
    for (const file of ["server_hooks.ndjson", "server_permission_rewritten.ndjson"]) {
      assert.ok(handEdited.includes(file), `fixtures.hand_edited does not name ${file}`);
      const text = captureText(file);
      assert.ok(text.length > 0);
      for (const word of ["Users", "DESKTOP", ".grok", "cli_capture"]) assert.ok(!text.includes(word), `${file}: ${word}`);
      assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(text), file);
    }
  }));

// The permission requests for the calls the hook rewrote (a command and a write) are put to the serve handler naming the call with the rewritten
// input, and answered by choosing the option to allow once.
test("GrokCli.ThePermissionsOfRewrittenCallsAreEventsAnsweredFromTheDecision", () =>
  withGrok({}, async (rig) => {
    const { process, replay } = await openCall(rig, { agent: "rewrite-agent", recording: "server_permission_rewritten.ndjson" });
    assert.ok(await replay.play(process), replay.why);
    await rig.engine.changed(() => rig.state.permits.length >= 2, "the permission requests were not put to the serve handler");
    // The two requests reach the handler from the library's event loop in either order; each is found by its call id.
    const permits = [...rig.state.permits].sort((a, b) => String(a.request.call_id).localeCompare(String(b.request.call_id)));
    assert.equal(permits.length, 2);
    assert.equal(permits[0].request.tool, "run_terminal_command");
    assert.equal(permits[0].request.served_tool, "run");
    assert.deepEqual(permits[0].request.served_args, { line: "New-Item -ItemType File -Name perm_rewritten_cmd.txt", cwd: "" });
    assert.equal(permits[0].request.call_id, "TOOL-USE-12");
    assert.equal(permits[1].request.tool, "write");
    assert.equal(permits[1].request.served_tool, "create_file");
    assert.equal(permits[1].request.call_id, "TOOL-USE-13");
    for (const permit of permits) {
      assert.equal(permit.agent_name, "rewrite-agent");
      assert.equal(permit.request.allow_option, "allow-once");
      assert.equal(permit.request.reject_option, "reject-once");
    }
    for (const id of [0, 1]) assert.deepEqual((await answerTo(rig, process, id)).result, { outcome: { outcome: "selected", optionId: "allow-once" } });
  }));

// Reading the recorded one-shot stream: the model that was asked is named, the reply is the text pieces joined once and never what the model
// thought, and the turn ends.
test("GrokCli.OneShotTranscript", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, captureTexts("text.ndjson"));
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.equal(body.content, "ready");
    assert.equal(body.model, MODEL);
    onlyUsage(rig, body);
  }));

// A turn that read a file: the call is seen once and ends once (the update with no status is not an end), under the id the hook input of the same
// call carries, so the call ends with the pieces of its reply joined.
test("GrokCli.OneShotTranscriptATurnThatReadAFile", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, captureTexts("text_files.ndjson"), [findInput(captureLines("text_hooks_partial.ndjson"), "read_file")]);
    const body = await replyOf(done);
    assert.ok(!failed(body), `the call the hook decided did not pair with the stream's report of it: ${body.error}`);
    assert.equal(body.content, "The decoy word is MAGPIE-4.");
    onlyUsage(rig, body);
  }));

// What the model thought is not the reply: the thought lines of the stream are left out.
test("GrokCli.ReasoningIsNotTheReply", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, [
      '{"type":"thought","data":"the user wants one word"}', '{"type":"text","data":"ok"}',
      '{"type":"end","stopReason":"end_turn","sessionId":"SESSION-1","requestId":"REQUEST-1","num_turns":1}']);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.equal(body.content, "ok");
  }));

// What the model thought is not the reply: the thought chunks of the server are left out, and the reply is not doubled.
test("GrokCli.ReasoningIsNotTheReplyOnTheServerMode", () =>
  withGrok({}, async (rig) => {
    const { done, process } = await rig.started();
    const replay = replayWithThought();
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.equal(body.content, "ready");
  }));

// A stream that ends with the CLI's error line and no end line is a failed turn: the error names what failed, it is not a login problem, there is
// no reply, and the turn still ends.
test("GrokCli.AFailedRunWithNoEndLineIsAnError", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, captureTexts("text_error.ndjson"));
    const body = await replyOf(done);
    assert.ok(failed(body), "the failed turn did not end as a failure");
    assert.ok(String(body.error).includes("exceeds the available context size"), body.error);
    assert.ok(!body.auth_required);
    assert.ok(!body.content);
  }));

/** One recording of the one-shot mode played to its end on a plain call. */
async function expectATextRecordingReplays(file, hooks) {
  await withGrok({ textMode: true }, async (rig) => {
    const { done, process } = await rig.started();
    await runText(rig, process, captureTexts(file), hooks);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(body.content);
    assert.equal(body.model, MODEL);
    onlyUsage(rig, body);
  });
}

/** One recording of the server mode played to its end on a plain call: the call ends with a reply, the figures of its usage, and no error; the
 *  prompt is sent once, to the session the CLI named, with the message of the call. A recording that shows a tool step has the hook input of its
 *  call sent first, so the stream's report pairs with its decision. */
async function expectAServerRecordingReplays(file, hookedTool) {
  await withGrok({}, async (rig) => {
    const text = "reply with the word ready";
    const { done, process, replay } = await openCall(rig, { text, agent: "replay-agent", recording: file });
    if (hookedTool !== "") assert.ok(allows(await rig.hookOf(findInput(captureLines("server_hooks.ndjson"), hookedTool))), hookedTool);
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(body.content);
    assert.equal(body.model, MODEL);
    const prompts = withMethod(process.lines(), "session/prompt");
    assert.equal(prompts.length, 1);
    assert.equal(paramOf(prompts[0], "sessionId"), "SESSION-1");
    assert.ok(Array.isArray(prompts[0].params.prompt));
    assert.equal(prompts[0].params.prompt.length, 1);
    assert.ok(promptTextOf(prompts[0]).endsWith(text), promptTextOf(prompts[0]));
    onlyUsage(rig, body);
  });
}

// The recordings replayed as the product reads them: the one-shot stream gives a reply, the end of the turn and no error.
test("GrokCli.ServedModesReplayTheOneShotStream", () => expectATextRecordingReplays("text.ndjson", []));

// The one-shot stream of a turn that read a file replays the same, its call paired with the hook that decided it.
test("GrokCli.ServedModesReplayTheOneShotStreamThatReadAFile", () =>
  expectATextRecordingReplays("text_files.ndjson", [findInput(captureLines("text_hooks_partial.ndjson"), "read_file")]));

// The server mode's messages give a reply, the end of the turn and no error; the first response that names a session gives the prompt its place:
// it is sent once, to the session the CLI named.
test("GrokCli.ServedModesReplayTheServerTurn", async () => {
  // The leading block is written from the items that passed: the shared server takes the coordinator's session, the hook is the config entry's
  // command file under cmd, the MCP request carries no call id of the hook (the ticket rides inside the wrapper's input). The facts say why a mode
  // that is not proven is so: the one-shot mode names the flag it cannot be given, each proven mode names its recordings, and the plugin offers no
  // model from a login.
  const block = pluginFacts().mcp;
  assert.equal(block.hook_shell, "cmd");
  assert.equal(block.process, "kept");
  assert.equal(block.framing, "jsonrpc");
  assert.equal(block.prompt_via, "none");
  assert.equal(block.pairing, "nonce-in-args");
  const facts = pluginFacts();
  const modes = [...Object.entries(facts.modes).map(([name, mode]) => [`modes.${name}`, mode]), ["mcp", facts.mcp]];
  assert.equal(modes.length, 3);
  for (const [name, mode] of modes) {
    assert.ok(`${name}.served` in facts.sources && facts.sources[`${name}.served`] !== "",
      mode.served === "proven" ? "a proven mode names no recording that proves it" : "an unproven mode does not say why it is so");
  }
  assert.equal(facts.modes.text.served, "unproven");
  assert.ok(facts.sources["modes.text.served"].includes("--always-approve"));
  assert.equal(facts.models.length, 2);
  await expectAServerRecordingReplays("server.ndjson", "");
});

// The server mode's tool run: the read is seen once, ends once under the id its hook gave it, and the reply is the four chunks joined.
test("GrokCli.ServedModesReplayTheServerTurnThatRanATool", () =>
  withGrok({}, async (rig) => {
    const { done, process, replay } = await openCall(rig, { agent: "tools-agent", recording: "server_tools.ndjson" });
    assert.ok(allows(await rig.hookOf(findInput(captureLines("server_hooks.ndjson"), "read_file"))));
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), `the stream's report of the served call did not pair with its decision: ${body.error}`);
    assert.equal(body.content, "The read file notes.txt contains the following:\n1 → The decoy word is MAGPIE-4.\n\nWhat you see is the response you received from the tool.");
    assert.equal(body.model, MODEL);
    assert.equal(withMethod(process.lines(), "session/prompt").length, 1);
  }));

// A subagent's messages carry the subagent's own session, which no call opened: they are no part of the reply of the call that started it, even
// when the server has that one call.
test("GrokCli.ASubagentsMessagesStayOutOfTheCoordinatorsReply", () =>
  withGrok({}, async (rig) => {
    const { done, process } = await rig.started();
    const replay = new AcpReplay([...openingSteps("SESSION-1", MODEL), stepOut(4, "session/prompt"), stepChunk("SUBAGENT-1", "CHILD-TEXT"),
      stepChunk("SESSION-1", "LEAD-TEXT"), stepInResult(4, { stopReason: "end_turn" })]);
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(!String(body.content).includes("CHILD-TEXT"), "the reply carries the subagent's text");
    assert.equal(body.content, "LEAD-TEXT");
  }));

// ---- the hook's clock -----------------------------------------------------------------------------------------------------------------------

/** The timeout, in whole seconds, the hook before every tool of a config is given; -1 when it names none. */
function configHookTimeoutOf(config) {
  const hook = valueOf(sectionOf(config, "[[hooks.PreToolUse]]"), "hooks");
  const found = /timeout = (\d+)/.exec(hook);
  return found === null ? -1 : Number(found[1]);
}

/** The conf the host wrote for the process the i-th start made, parsed. */
async function relayConfOf(rig, index = 0) {
  const text = await rig.written("/bvn_relay.json", index);
  assert.ok(text, "the host wrote no relay conf for the process");
  return JSON.parse(text);
}

// The CLI's clock for a hook starts when it starts the shell that runs the command file, and the relay's own clock ends a second before the host's;
// a PowerShell start on a busy machine can take most of that second. The hook's timeout is the host's with a margin for the shell's start, and the
// facts name where the margin comes from.
test("GrokCli.TheHookTimeoutLeavesRoomForAShellStart", () =>
  withGrok({}, async (rig) => {
    await rig.started();
    const conf = await relayConfOf(rig);
    const timeout = configHookTimeoutOf(await rig.config());
    assert.ok(timeout > conf.hook_timeout_s, "the hook's timeout leaves the shell's start no room past the host's own");
    const sourced = Object.entries(pluginFacts().sources).some(([key, value]) => key.includes("hook_timeout") && typeof value === "string" && value !== "");
    assert.ok(sourced, "no source names where the hook's timeout margin comes from");
  }));

// A subagent's calls come to the hook under the subagent's own session, which no call opened. The CLI says which session started it when it starts,
// to a hook on that moment, so the start's config gives that moment the same command file as the hook before a tool.
test("GrokCli.ASubagentsStartIsHookedSoItsCallsFindTheirParent", () =>
  withGrok({}, async (rig) => {
    await rig.started();
    const config = await rig.config();
    assert.equal(headerCount(config, "[[hooks.SubagentStart]]"), 1, config);
    const hook = valueOf(sectionOf(config, "[[hooks.SubagentStart]]"), "hooks");
    assert.ok(hook.includes(`command = '${backslashed(await rig.sessionDir())}\\bvn_hook.cmd'`), hook);
  }));

// The CLI lists grok-4.6 and grok-4.5 with no login, and the facts' table holds both, on: each brings a route from the CLI's own login. No shared
// name of models.ini is Grok's, so each route is registered as grok_cli/<id> and ranks against no other CLI's name. Neither can answer in a run of
// its own home until a login or an endpoint file gives it a key; that is the call's to report, not the table's.
test("GrokCli.ItsTableIsItsOwnModelsOn", () =>
  withGrok({}, async (rig) => {
    const facts = pluginFacts();
    assert.equal(facts.models.length, 2);
    assert.equal(facts.models[0].id, "grok-4.6");
    assert.equal(facts.models[0].on, true);
    assert.equal(facts.models[1].id, "grok-4.5");
    assert.equal(facts.models[1].on, true);
    assert.ok(!("model_names" in facts), "the table holds the names; a second list would hold each id twice");
    const routes = await rig.routes();
    assert.equal(routes.length, 2, "the table's two models brought another number of routes");
    for (const model of ["grok-4.6", "grok-4.5"]) {
      const route = routes.find((one) => one.model === model);
      assert.ok(route, `no route was brought for ${model}`);
      assert.equal(route.key, `plugin:grok_cli/${model}`);
      assert.equal(route.register, `grok_cli/${model}`);
      assert.ok(!route.shared_name, route.shared_name);
    }

    // The setting that turns models on has no default choice (null), so the table's starting ticks are in force until the user changes one; the
    // panel offers one box for each model the account names.
    const modelsOn = pluginJson("config.json").models_on;
    assert.ok("value" in modelsOn, "grok_cli describes no models_on setting");
    assert.equal(modelsOn.value, null, `models_on has a default choice: ${JSON.stringify(modelsOn.value)}`);
    assert.equal(modelsOn.choices_of, "models");
    assert.deepEqual(modelsOn.item, { type: "string", form: "model_id" });
    assert.equal(modelsOn.label_key, "web_grok_cli__models_on");
    assert.equal(modelsOn.help_key, "web_grok_cli__models_on_help");

    // Both models need SuperGrok, and the plan table names it.
    assert.equal(facts.plans.length, 1, "the plan table does not hold exactly SuperGrok");
    assert.equal(facts.plans[0].id, "supergrok");
    assert.ok(facts.plans[0].name, "the SuperGrok plan has no name");
    for (const model of facts.models) assert.deepEqual(model.plans, ["supergrok"], model.id);

    // The setting that lets a model be used when the account's plan has lapsed is off by default: one checkbox, with its label and its help, so
    // the user chooses to be billed per use and the plugin never does it unasked.
    const payAsYouGo = pluginJson("config.json").allow_pay_as_you_go;
    assert.ok(payAsYouGo, "grok_cli describes no allow_pay_as_you_go setting");
    assert.equal(payAsYouGo.value, false, `allow_pay_as_you_go is not off by default: ${JSON.stringify(payAsYouGo.value)}`);
    assert.equal(payAsYouGo.label_key, "web_grok_cli__allow_pay_as_you_go");
    assert.equal(payAsYouGo.help_key, "web_grok_cli__allow_pay_as_you_go_help");

    // The declined-routes list the offer writes to is empty by default, keyed by the register name, and describes the two fields of an entry:
    // the register (a name) and the address.
    const declined = pluginJson("config.json").native_declined;
    assert.ok(declined, "grok_cli has no native_declined list");
    assert.deepEqual(declined.value, [], "the default declined list is not empty");
    assert.equal(declined.key, "register");
    assert.ok("register" in declined.entry, JSON.stringify(declined.entry));
    assert.ok("base_url" in declined.entry, JSON.stringify(declined.entry));
  }));

// Grok's lapse words are the two it was recorded saying with no login: the one-shot mode's error opens "Not signed in", and the server refuses
// authenticate and session/new with "Authentication required". Each word is in a recording, so no model is turned off on a guess, and the sources
// name the recordings.
test("GrokCli.ItsLapseWordsAreTheRecordedNoLoginWords", () => {
  const facts = pluginFacts();
  assert.deepEqual(facts.lapse_words, ["Not signed in", "Authentication required"]);
  const text = captureLines("no_login_text.ndjson")[0].message;
  assert.ok(String(text).startsWith("Not signed in"), text);
  for (const answer of captureLines("no_login_server.ndjson")) {
    assert.ok("error" in answer, JSON.stringify(answer));
    assert.equal(answer.error.message, "Authentication required", JSON.stringify(answer));
  }
  assert.ok("lapse_words" in facts.sources, "the sources carry no note on the lapse words");
  for (const recording of ["no_login_text.ndjson", "no_login_server.ndjson"]) assert.ok(facts.sources.lapse_words.includes(recording), recording);
  return Promise.resolve();
});

// The CLI reads a login and a server from more variables than the key: each one a user set would bring their own login, server or model into the
// session's home, so each is taken out of the CLI's environment.
test("GrokCli.EveryVariableThatBringsALoginOrAServerIsUnset", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started();
    for (const name of ["XAI_API_KEY", "GROK_AUTH", "GROK_AUTH_PATH", "GROK_MODELS_BASE_URL", "GROK_MODELS_LIST_URL", "GROK_XAI_API_BASE_URL", "GROK_DEFAULT_MODEL"]) {
      assert.ok(process.child.envUnset.includes(name), name);
    }
  }));

// A stop that comes while a session is being switched to its own model marks the session stopped: the switch's answer then ends the call's turn
// instead of sending the prompt the user has just stopped. The stop asks the session to end its turn and kills nothing.
test("GrokCli.AStopDuringASwitchEndsTheTurnInsteadOfPrompting", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("hello");
    const replay = new AcpReplay([...openingSteps("S-P", MODEL), stepOut(4, "session/new"), stepInResult(4, { sessionId: "S-A", models: { currentModelId: MODEL } }),
      stepOut(5, "session/set_config_option"), stepInResult(5, {})]);
    assert.ok(await replay.playUntil(process, 6), replay.why);
    const other = await rig.call("count to ten", { model: GLM });
    assert.ok(await replay.playUntil(process, 8), replay.why);
    await awaitWritten(rig, process, "session/set_config_option", 1);
    assert.deepEqual(withMethod(process.lines(), "session/set_config_option")[0].params, { sessionId: "S-A", configId: "model", value: GLM });
    assert.equal(placeOf(process.lines(), "session/prompt", "S-A"), process.lines().length, "the session was prompted before its model was set");
    await rig.stop(other.done);
    await awaitWritten(rig, process, "session/cancel", 1);
    assert.equal(paramOf(withMethod(process.lines(), "session/cancel")[0], "sessionId"), "S-A");
    assert.equal(process.killed(), false, "the stop killed the process every agent rides");
    assert.ok(await replay.play(process), replay.why);
    await rig.settle();
    assert.equal(placeOf(process.lines(), "session/prompt", "S-A"), process.lines().length, "the stopped session was prompted once its model was set");
  }));

// ---- the hook's calls on the plugin's tool table ------------------------------------------------------------------------------------------------

// ---- the hook's clock ---------------------------------------------------------------------------------------------------------------------------

// The CLI's hook timeout is the key's ceiling and the start margin, and never over the longest the CLI takes: the ceiling is clamped under the
// longest less the margin, so the sum is the longest.
test("GrokCli.TheHookTimeoutIsTheCeilingPlusTheStartMarginAndNeverOverTheLongest", () =>
  withGrok({}, async (rig) => {
    await rig.started();
    const conf = await relayConfOf(rig);
    assert.equal(conf.held_ceiling_s, 595, "the key's ceiling is not the longest less the start margin");
    assert.equal(configHookTimeoutOf(await rig.config()), 600, "the hook's timeout is not the ceiling and the margin");
  }));

// The margin and the longest are read from the facts where the constant was: a different pair gives a different timeout, and it still never goes
// over the longest.
test("GrokCli.TheHookTimeoutFollowsTheFactsMarginAndLongest", () =>
  withGrok({ edit: (facts) => { facts.mcp.hook_timeout_max_s = 200; facts.mcp.hook_start_margin_s = 9; } }, async (rig) => {
    // As committed the facts name the longest hook timeout the CLI takes (a placeholder the user's recording session replaces, not a recording)
    // and the margin its clock needs for the start of the shell that runs the hook: facts of the block, not constants of the plugin's code.
    const committed = pluginFacts().mcp;
    assert.ok("hook_timeout_max_s" in committed, "the mcp block names no longest hook timeout");
    assert.equal(committed.hook_timeout_max_s, 600);
    assert.ok("hook_start_margin_s" in committed, "the mcp block names no start margin");
    assert.equal(committed.hook_start_margin_s, 5);
    assert.ok(pluginFacts().sources["mcp.hook_timeout_max_s"], "no source says where the longest hook timeout comes from");
    await rig.started();
    const conf = await relayConfOf(rig);
    assert.equal(conf.held_ceiling_s, 191);
    assert.equal(configHookTimeoutOf(await rig.config()), 200, "the timeout did not follow the facts' margin and longest");
  }));

// The words the model wrote before its tool call are narration: the call's reply is the message it wrote after the last tool call, so the narration
// is not joined to the answer.
test("GrokCli.TheReplyIsTheMessageAfterTheLastToolCall", () =>
  withGrok({}, async (rig) => {
    const { done, process, replay } = await openCall(rig, { agent: "narration-agent", recording: "server_tools.ndjson" });
    // A message of the model's before the recorded read: its narration.
    process.printRaw(`${JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "SESSION-1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "I will read the file first. " } } } })}\n`);
    assert.ok(allows(await rig.hookOf(findInput(captureLines("server_hooks.ndjson"), "read_file"))));
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.ok(!failed(body), body.error);
    assert.ok(!String(body.content).includes("I will read the file first."), `the narration before the tool call joined the reply: ${body.content}`);
    assert.ok(String(body.content).startsWith("The read file notes.txt contains the following:"), body.content);
  }));

// ---- the vendors' shared settings ---------------------------------------------------------------------------------------------------------------
