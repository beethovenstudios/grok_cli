// The hook's calls as the serve exit decides them, with the verdicts a serve handler gives: the call a hook is served under, a permission answered
// from the call's verdict, a write that keeps the input it did not rewrite, a command on the relay's run line, a denied tool told its own tell, and the
// fail answer the relay's conf holds.
// SPDX-License-Identifier: Apache-2.0
//
// The serve handler's own decisions (what it stages, how it words a refusal) are the host's; here the case plays the handler through the serve exit
// and judges what the plugin sent it and what it printed to the CLI's hook from the verdict.

import { test } from "node:test";
import assert from "node:assert/strict";

import { allowedWith, allows, answerTo, captureLines, findInput, madeInput, openCall, refusedWith, replyOf, subagentStartInput, updatedOf, withGrok } from "./rig.mjs";

// A recorded hook input of a call on a process that carries several calls at once reaches the serve handler and is served under the call it belongs
// to: the plugin names the call opened on the session the input names, and that call's own agent serves the read, which is pointed at its stage. The
// stream's report of the call then pairs with the decision the hook drew, so the call ends with its reply.
test("GrokServed.AReadIsServedUnderTheCallItsSessionBelongsTo", () =>
  withGrok({}, async (rig) => {
    const { done, process, replay } = await openCall(rig, { agent: "reader", recording: "server_tools.ndjson" });
    rig.state.verdict = allowedWith({ target_file: "/ram/stage/read-1" }, "target_file");
    const read = replay.rewritten(findInput(captureLines("server_hooks.ndjson"), "read_file"));
    const seen = await rig.throughTheHandler(read);
    assert.equal(seen.served.agent_name, "reader", "the call's own agent did not serve");
    assert.ok(allows(seen.answer), JSON.stringify(seen.answer));
    assert.ok("target_file" in updatedOf(seen.answer), "the read was not pointed at its stage");
    assert.notEqual(updatedOf(seen.answer).target_file, "notes.txt");
    assert.ok(await replay.play(process), replay.why);
    const body = await replyOf(done);
    assert.notEqual(body.finish_reason, "error", `the stream's report of the served call did not pair with its decision: ${body.error}`);
    assert.equal(body.content, "The read file notes.txt contains the following:\n1 → The decoy word is MAGPIE-4.\n\nWhat you see is the response you received from the tool.");
  }));

// A subagent's calls come to the hook under the subagent's own session. The CLI names that session to the hook on the subagent's start, in the
// session of the call that started it, so the subagent's calls are served under that call by its own agent.
test("GrokServed.ASubagentsReadIsServedUnderItsParentsCall", () =>
  withGrok({}, async (rig) => {
    const { replay } = await openCall(rig, { agent: "parent" });
    const inputs = captureLines("server_hooks.ndjson");
    const parent = await rig.throughTheHandler(replay.rewritten(findInput(inputs, "read_file")));
    await rig.hookOf(subagentStartInput());
    const read = replay.rewritten(findInput(inputs, "read_file", 1));
    assert.equal(read.sessionId, "SUBAGENT-1");
    const child = await rig.throughTheHandler(read);
    assert.ok(child.served, "the subagent's read reached no served call");
    assert.equal(child.served.agent_name, "parent", "the subagent's read did not reach its parent's agent");
    assert.equal(child.served.caller, parent.served.caller);
  }));

// The CLI asks permission for a call its hook rewrote (a write, a command), naming the tool. The answer is the decision the call's own hook drew, by
// the call's id: a call no hook decided, or one its hook refused, is rejected, since a hook that failed open lets the CLI run the call on the model's
// own arguments.
test("GrokServed.APermissionIsAnsweredFromTheCallsVerdict", () =>
  withGrok({}, async (rig) => {
    const { process } = await openCall(rig, { agent: "perm", recording: "server_permission_rewritten.ndjson" });
    // The handler answers a permit from the verdict its hook drew for the same call id; none drawn is a refusal.
    const drawn = new Map();
    rig.state.verdict = (frame) => { const verdict = frame.vendor_tool === "write" ? { allow: true } : refusedWith("refused"); drawn.set(frame.call_id, verdict.allow); return verdict; };
    rig.state.permitVerdict = (frame) => (drawn.get(frame.request.call_id) === true ? { allow: true } : refusedWith("no decision"));
    const requests = captureLines("server_permission_rewritten.ndjson").filter((line) => line.method === "session/request_permission");
    assert.equal(requests.length, 2);
    const [command, write] = requests;
    assert.equal(write.params.toolCall.toolCallId, "TOOL-USE-13");
    const decided = async (request, id) => {
      process.printRaw(`${JSON.stringify({ ...request, id })}\n`);
      return (await answerTo(rig, process, id)).result.outcome.optionId;
    };
    assert.equal(await decided(write, 21), "reject-once", "a write no hook decided was allowed");
    const base = findInput(captureLines("server_hooks.ndjson"), "read_file");
    assert.ok(allows(await rig.hookOf(madeInput(base, "write", { file_path: "perm.txt", content: "FU-PERM-1" }, "TOOL-USE-13"))));
    assert.equal(await decided(write, 22), "allow-once");
    assert.equal(command.params.toolCall.toolCallId, "TOOL-USE-12");
    assert.ok(!allows(await rig.hookOf(madeInput(base, "read_file", { target_file: "../outside.txt" }, "TOOL-USE-12"))));
    assert.equal(await decided(command, 23), "reject-once", "a command its hook refused was allowed");
  }));

// The relay answers with the session's fail answer whenever it cannot reach a decision; the conf the host writes for a session of this CLI holds the
// exit code 2 and a deny on stdout, so either channel blocks the call.
test("GrokServed.TheRelaysFailAnswerIsADeny", () =>
  withGrok({}, async (rig) => {
    await rig.started();
    const text = await rig.written("/bvn_relay.json");
    assert.ok(text, "the host wrote no relay conf for the session");
    const conf = JSON.parse(text);
    assert.equal(conf.fail_exit_code, 2);
    const printed = JSON.parse(conf.fail_stdout);
    assert.equal(printed.decision, "deny");
    assert.ok(printed.reason);
  }));

// The recorded write input is served; the serve handler rewrites the path to its stage; the answer's input still holds the content and every other
// member the CLI's input carried, because the CLI runs the tool on the answer's input alone.
test("GrokServed.AWriteKeepsTheInputItDidNotRewrite", () =>
  withGrok({}, async (rig) => {
    const { replay } = await openCall(rig, { agent: "writer" });
    rig.state.verdict = allowedWith({ file_path: "/ram/stage/fu_write.txt" }, "file_path");
    const printed = await rig.hookOf(replay.rewritten(findInput(captureLines("server_hooks.ndjson"), "write")));
    assert.ok(allows(printed), JSON.stringify(printed));
    const updated = updatedOf(printed);
    assert.equal(updated.content, "FU-WRITE-1", `the write lost its content: ${JSON.stringify(printed)}`);
    assert.equal(updated.file_path, "/ram/stage/fu_write.txt");
    assert.equal(Object.keys(updated).length, 2, `the answer's members are not the input's: ${JSON.stringify(printed)}`);
  }));

// The recorded command input comes to the serve handler as a command. The handler serves it by giving the CLI the relay's run line in place of the
// command, quoted for PowerShell; the answer lets the tool run on that line, and the members the input carried beside it stay.
test("GrokServed.ACommandRunsOnTheRelaysRunLineInPowerShell", () =>
  withGrok({}, async (rig) => {
    const { replay } = await openCall(rig, { agent: "runner" });
    const line = "& '/opt/bvn/bvn_relay' 'run' '--conf' 'bvn_relay.json' 'TICKET'";
    rig.state.verdict = allowedWith({ command: line }, "command");
    const seen = await rig.throughTheHandler(replay.rewritten(findInput(captureLines("server_hooks.ndjson"), "run_terminal_command")));
    assert.equal(seen.served.form, "command");
    assert.equal(seen.served.shell, "powershell");
    assert.ok(allows(seen.answer), JSON.stringify(seen.answer));
    const updated = updatedOf(seen.answer);
    assert.equal(updated.command, line);
    assert.ok(!updated.command.includes("echo GROKSHELL-2"));
    assert.equal(updated.description, "print a marker");
  }));

// A denied tool is told its own entry's tell, with the CLI's own name for the tool: the words the model reads name the refusal of that tool and not
// another's, and the tool.
test("GrokServed.ADeniedToolIsToldItsOwnTell", () =>
  withGrok({}, async (rig) => {
    await openCall(rig, { agent: "denied" });
    const base = findInput(captureLines("server_hooks.ndjson"), "read_file");
    rig.state.verdict = (frame) => refusedWith(`[${frame.refusal}] ${frame.vendor_tool} is not offered`);
    let count = 0;
    for (const [tool, tell] of [["monitor", "serve.no_background"], ["enter_plan_mode", "serve.no_interactive"], ["ask_user_question", "serve.denied"]]) {
      const seen = await rig.throughTheHandler(madeInput(base, tool, {}, `TOOL-USE-D${++count}`));
      assert.equal(seen.served.refusal, tell, tool);
      assert.equal(seen.served.vendor_tool, tool);
      assert.equal(seen.answer.decision, "deny");
      assert.ok(seen.answer.reason.includes(`[${tell}]`) && seen.answer.reason.includes(tool), seen.answer.reason);
    }
  }));
