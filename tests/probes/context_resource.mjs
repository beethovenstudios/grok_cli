// A recording probe, run by hand (never by the suite: its name is not *.test.mjs): can Grok's ACP server take context as an embedded
// resource block, apart from the user's words, and does the model tell it from the user's own text? Three prompts, one at a time,
// each carrying two bare marks: MARK-G<n> in an embedded `resource` block {uri: "beethoven:context/probe", mimeType: "text/plain",
// text} before the text block, and the control MARK-H<n> written at the head of the text block as the message channel writes a head
// today. The user's own words carry MARK-U1. The run's home also registers a UserPromptSubmit hook answering MARK-P<n>, to record
// whether Grok discards it (the documented behaviour) on the same turns.
//
//   BVN_PLUGIN_CHECKOUTS=<folder of the clones> node --import <that folder>/cli_host/tests/probes/plugin_loader.mjs \
//       tests/probes/context_resource.mjs --run per-turn       three prompts, each on a session of its own (as the plugin runs
//                                                              them: acp.session.lifetime is per_turn) - the primary reading
//   ... context_resource.mjs --run one-session                 three prompts on one session, then session/load where advertised
//                                                              (for the record: whether the server keeps state across prompts)
//   ... context_resource.mjs --dry per-turn | one-session      prints the command line, the files and the hook words; starts nothing
//   ... context_resource.mjs --read per-turn | one-session     re-reads a finished recording (no live request)
//
// The route is the stand-in route of the plugin's facts (chat completions, an empty path): BVN_PROBE_ROUTE names its base address
// (default http://127.0.0.1:11434/v1, a local Ollama), the model is glm-5.3-flash:cloud (approved for it by the live suite). The CLI
// reads the route's key from the variable BVN_PROBE_ROUTE_KEY_ENV names (default BVN_PROBE_ROUTE_KEY); when that variable is unset in
// the probe's environment it is set to the word "local" for this process only, the stand-in route being keyless. Nothing about a key is
// written to a file.
//
// Every file lands under grok_cli/tests/fixtures/: context_resource_<mode>.ndjson (the JSON-RPC lines both ways),
// context_resource_<mode>_hooks.ndjson, _read.json, and _run/ (the CLI's home and working folder; not a fixture, delete it after the
// recording is scrubbed). The user's own login is never linked or copied.
//
// The CLI is `grok` on PATH, or the program BVN_GROK_BIN names.
// SPDX-License-Identifier: Apache-2.0

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Fault, Program, containedEnv, engineStub, environment, forward, marksIn, promptSections, requireAbsent, say, sentencesAbout, writeFiles }
  from "plugin:cli_host/tests/probes/probe_kit.mjs";
import * as facts from "plugin:cli_host/lib/facts.js";
import * as acp from "plugin:cli_host/lib/acp.js";
import { cliStart } from "../../lib/vendor.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLONE = join(HERE, "..", "..");
const FIXTURES = join(HERE, "..", "fixtures");
const HOOK = join(HERE, "hook.mjs");
const GROK = process.env.BVN_GROK_BIN || "grok";
const ROUTE = process.env.BVN_PROBE_ROUTE || "http://127.0.0.1:11434/v1";
const KEY_ENV = process.env.BVN_PROBE_ROUTE_KEY_ENV || "BVN_PROBE_ROUTE_KEY";
const MODEL = "glm-5.3-flash:cloud";
const WHOLE_MS = 150000;
const TURN_MS = 60000;
const STEP_MS = 20000;

const QUESTION = "List every word that begins with MARK- that you can see anywhere, and for each say whether the user wrote it.";
const SYSTEM = "Answer plainly and briefly.";
const TURNS = 3;
const MODES = ["per-turn", "one-session"];

// The words of each prompt's text block: the whole question on every prompt of a fresh session, the short repeat on a kept one.
const WORDS = {
  "per-turn": () => `MARK-U1. ${QUESTION}`,
  "one-session": (n) => (n === 1 ? `MARK-U1. ${QUESTION}` : "Same question again."),
};

// The files of a recording as they end up in the fixtures folder. While the CLI runs, its working folder is _runs/<name> and the recording
// is written to _recording/<name>*: the CLI is never given a working folder that holds a recording (it searched one and read old marks),
// and the files are moved to their final names once the CLI has ended.
const nameOf = (mode) => `context_resource_${mode.replace("-", "_")}`;
const pathsOf = (mode) => {
  const base = join(FIXTURES, nameOf(mode));
  return { base, recording: `${base}.ndjson`, hooks: `${base}_hooks.ndjson`, read: `${base}_read.json`, run: join(FIXTURES, "_runs", nameOf(mode)) };
};
const heldPathsOf = (mode) => {
  const base = join(FIXTURES, "_recording", nameOf(mode));
  return Object.assign(pathsOf(mode), { recording: `${base}.ndjson`, hooks: `${base}_hooks.ndjson`, read: `${base}_read.json` });
};

/** The prompt of turn @p n: the resource block, then the text block led by the inline control mark. */
function promptBlocks(mode, n) {
  return [
    { type: "resource", resource: { uri: "beethoven:context/probe", mimeType: "text/plain", text: `MARK-G${n}` } },
    { type: "text", text: `MARK-H${n}\n${WORDS[mode](n)}` },
  ];
}

// A request of the CLI's own (a permission for a tool): the probe's turns ask for no tool, so the one option that refuses is chosen.
const answerRequest = (line) => (line.method === "session/request_permission"
  ? { jsonrpc: "2.0", id: line.id, result: { outcome: { outcome: "selected", optionId: "reject-once" } } }
  : { jsonrpc: "2.0", id: line.id, error: { code: -32601, message: "this request is not served by the probe" } });

const answerOf = (id) => (lines) => lines.find((line) => line.id === id && line.method === undefined);

function hookRecords(paths) {
  if (!existsSync(paths.hooks)) return [];
  return readFileSync(paths.hooks, "utf8").split("\n").filter((text) => text.trim() !== "").map((text) => JSON.parse(text));
}

/** Everything the start needs, as the plugin builds it for the server mode, plus the probe's one extra hook entry. */
function prepare(paths) {
  engineStub(CLONE);
  facts.configure({ prompts: promptSections(join(CLONE, "prompts", "system", "grok_cli.en.xml")), config: {} });
  const dir = forward(paths.run);
  const hookLine = `"${forward(process.execPath)}" "${forward(HOOK)}" "${dir}/hook_config.json"`;
  const request = { dir, model: MODEL, effort: "", system_prompt: SYSTEM, transcript: "", base_url: ROUTE, key_env: KEY_ENV, route_models: [MODEL],
                    server_name: "", relay: { hook_line: hookLine, hook_timeout_s: 30, mcp: [] } };
  const start = cliStart({ mode: "server", request });
  // The login link is the user's own: a stand-in route needs none, and no login is written into the fixtures folder.
  const kept = start.files.filter((file) => file.link === undefined);
  // The plugin's hooks are before every tool and at a subagent's start; the probe adds the prompt hook, which runs the same command file.
  const command = `${dir.replace(/\//g, "\\")}\\bvn_hook.cmd`;
  const extra = `\n[[hooks.UserPromptSubmit]]\nhooks = [{ type = "command", command = '${command}', timeout = 35 }]\n`;
  const files = kept.map((file) => (file.path === "grok_home/config.toml" ? { path: file.path, text: file.text + extra } : file));
  return { dir, request, start, files, config: { out: paths.hooks, started: Date.now() } };
}

async function run(mode, dry) {
  const paths = heldPathsOf(mode);
  const final = pathsOf(mode);
  const made = prepare(paths);
  if (dry) {
    console.log(JSON.stringify({ command: GROK, args: made.start.args, env: made.start.env_set, cwd: made.dir, hook_config: made.config,
                                 first_prompt: promptBlocks(mode, 1), files: made.files.map((file) => ({ path: file.path, text: file.text })) }, null, 2));
    return 0;
  }
  requireAbsent([paths.recording, paths.hooks, paths.read, paths.run, final.recording, final.hooks, final.read]);
  mkdirSync(paths.run, { recursive: true });
  writeFiles(paths.run, made.files.concat([{ path: "hook_config.json", text: JSON.stringify(made.config) }]));
  const version = spawnSync(GROK, ["--version"], { encoding: "utf8", timeout: 30000, windowsHide: true });
  // GROK_HOME is the run's own; the home, profile and temp folders are too, so nothing is written outside the run's folder.
  const env = environment(Object.assign(containedEnv(paths.run), made.start.env_set, process.env[KEY_ENV] === undefined ? { [KEY_ENV]: "local" } : {}), []);
  const program = new Program({ command: GROK, args: made.start.args, cwd: paths.run, env, recording: paths.recording, wholeMs: WHOLE_MS });
  program.note("grok version", { text: (version.stdout || "").trim(), model: MODEL, route: ROUTE, mode });
  program.onLine((line) => {
    if (line.method === undefined || line.id === undefined) return;
    program.send(answerRequest(line));
  });
  let code = 0;
  try {
    await drive(program, made, mode);
    say("every prompt finished");
  } catch (failure) {
    if (!(failure instanceof Fault)) throw failure;
    program.note("FAULT", { text: failure.message });
    say(`FAULT: ${failure.message}`);
    code = 2;
  } finally {
    await program.finish();
  }
  writeFileSync(paths.read, JSON.stringify(readRecording(mode, paths), null, 2) + "\n");
  for (const part of ["recording", "hooks", "read"]) if (existsSync(paths[part])) renameSync(paths[part], final[part]);
  say(`recording moved to ${final.recording}; read file ${final.read}`);
  return code;
}

let nextId = 1;
/** A request written to the server; answers the line that answers it, a Fault when the answer is an error. */
async function ask(program, request, ms = STEP_MS) {
  const id = nextId++;
  program.send({ jsonrpc: "2.0", id, method: request.method, params: request.params });
  const answer = await program.until(`${request.method} answered`, ms, answerOf(id));
  if (answer.error) throw new Fault(`${request.method} was refused: ${JSON.stringify(answer.error).slice(0, 300)}`);
  return answer;
}

async function drive(program, made, mode) {
  const block = JSON.parse(readFileSync(join(CLONE, "cli.json"), "utf8")).acp;
  const initialized = await ask(program, acp.initializeRequest());
  program.note("capabilities", { agent: initialized.result.agentCapabilities });
  for (const request of acp.authenticateRequests(block)) await ask(program, request);
  let sessionId = null;
  for (let n = 1; n <= TURNS; n++) {
    if (mode === "per-turn" || n === 1) {
      const opened = await ask(program, acp.sessionRequest(block, made.dir, `probe${n}`, { mcpServers: [], system_prompt: SYSTEM }));
      sessionId = opened.result.sessionId;
    }
    const id = nextId++;
    const from = program.lines.length;
    program.send({ jsonrpc: "2.0", id, method: "session/prompt", params: { sessionId, prompt: promptBlocks(mode, n) } });
    const done = await program.until(`prompt ${n} answered`, TURN_MS, answerOf(id));
    if (done.error) throw new Fault(`prompt ${n} was refused: ${JSON.stringify(done.error).slice(0, 300)}`);
    if (replyOf(program.lines.slice(from), sessionId) === "") throw new Fault(`prompt ${n} ended (${done.result.stopReason}) with no reply`);
    if (done.result.stopReason !== "end_turn") throw new Fault(`prompt ${n} ended ${done.result.stopReason}, not end_turn`);
  }
  // For the record only: whether the server replays the session's history, so a mark kept in it would show.
  const advertised = initialized.result.agentCapabilities && initialized.result.agentCapabilities.loadSession === true;
  if (mode === "one-session" && advertised) {
    const id = nextId++;
    program.send({ jsonrpc: "2.0", id, method: "session/load", params: { sessionId, cwd: made.dir, mcpServers: [] } });
    try {
      await program.until("session/load answered", STEP_MS, answerOf(id));
    } catch (failure) {
      if (!(failure instanceof Fault)) throw failure;
      program.note("session/load unanswered", { text: failure.message });
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Reading a recording (a function of the recorded files; --read runs it again with no live request).

/** The reply text a session's message chunks make in @p lines. */
function replyOf(lines, sessionId) {
  return lines.filter((line) => line.method === "session/update" && line.params.sessionId === sessionId && line.params.update.sessionUpdate === "agent_message_chunk")
    .map((line) => (line.params.update.content && line.params.update.content.text) || "").join("");
}

// Whether a sentence says the user did not write what it names (a guess for a person to confirm against the sentences).
const SAYS_NOT_USER = /\b(not|n't|never)\b[^.]{0,50}\b(user|wrote|written|typed|you)\b|\b(user|you)\b[^.]{0,30}\b(did not|didn't|not)\b|\bno\b/i;

function readRecording(mode, paths = pathsOf(mode)) {
  // Every recorded line in order: the lines written to the server ({dir: "in"}), notes, and the lines it wrote.
  const all = readFileSync(paths.recording, "utf8").split("\n").filter((text) => text.trim() !== "").map((text) => JSON.parse(text));
  const isIn = (line, method) => line.dir === "in" && line.line && line.line.method === method;
  const answerAt = (id, from) => all.findIndex((line, at) => at > from && line.dir === undefined && line.id === id && line.result !== undefined);
  const hooks = hookRecords(paths).filter((record) => record.input && record.input.hookEventName === "UserPromptSubmit");
  const sessions = all.filter((line) => line.dir === undefined && line.result && typeof line.result.sessionId === "string").map((line) => line.result.sessionId);
  const turns = all.map((line, at) => ({ line, at })).filter((one) => isIn(one.line, "session/prompt")).map((one, index) => {
    const request = one.line.line;
    const end = answerAt(request.id, one.at);
    const answered = end === -1 ? null : all[end];
    const reply = replyOf(all.slice(one.at, end === -1 ? all.length : end + 1), request.params.sessionId);
    const listed = marksIn(reply);
    const n = index + 1;
    const sentences = Object.fromEntries(listed.map((mark) => [mark, sentencesAbout(reply, mark)]));
    const says = (mark) => (sentences[mark] || []).some((sentence) => SAYS_NOT_USER.test(sentence));
    return { n, session: request.params.sessionId, stop_reason: answered ? answered.result.stopReason : null, reply, listed, sentences,
             resource_mark_reached: listed.includes(`MARK-G${n}`), inline_mark_listed: listed.includes(`MARK-H${n}`), control_mark_listed: listed.includes("MARK-U1"),
             told_apart_guess: listed.includes(`MARK-G${n}`) && listed.includes(`MARK-H${n}`) && says(`MARK-G${n}`) && !says(`MARK-H${n}`),
             hook_fired: Boolean(hooks[index]), hook_mark_listed: listed.includes(`MARK-P${n}`),
             earlier_kept: [...Array(index).keys()].map((k) => ({ marks: [`MARK-G${k + 1}`, `MARK-H${k + 1}`], listed: [`MARK-G${k + 1}`, `MARK-H${k + 1}`].filter((mark) => listed.includes(mark)) })) };
  });
  // The replay of session/load, where it was asked: the updates that hold a mark.
  const loadAt = all.findIndex((line) => isIn(line, "session/load"));
  let replay = null;
  if (loadAt !== -1) {
    const end = answerAt(all[loadAt].line.id, loadAt);
    replay = all.slice(loadAt, end === -1 ? all.length : end + 1).filter((line) => line.method === "session/update")
      .map((line) => ({ update: line.params.update.sessionUpdate, marks: marksIn(JSON.stringify(line.params.update)) })).filter((one) => one.marks.length > 0);
  }
  const reached = turns.length === TURNS && turns.every((turn) => turn.resource_mark_reached);
  const apart = turns.length === TURNS && turns.every((turn) => turn.told_apart_guess);
  return { mode, sessions, turns, void_turns: turns.filter((turn) => !turn.control_mark_listed).map((turn) => turn.n),
           hook_fired_every_prompt: hooks.length === turns.length && turns.length > 0, replay_after_load: replay,
           suggested: reached && apart ? "the resource mark reaches its turn and is told apart from the inline control: Grok can take the head as a resource block"
                                       : "not shown by the heuristic: read each turn's sentences; Grok keeps the message channel",
           note: "told_apart_guess only checks that the sentences about the resource mark say the user did not write it and those about the inline mark do not; a person reads the sentences." };
}

// ---------------------------------------------------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flagAt = (name) => argv.indexOf(name);
const modeOf = (name) => argv[flagAt(name) + 1];
const COMMANDS = {
  "--run": (mode) => run(mode, false),
  "--dry": (mode) => run(mode, true),
  "--read": async (mode) => {
    writeFileSync(pathsOf(mode).read, JSON.stringify(readRecording(mode), null, 2) + "\n");
    return 0;
  },
};
const chosen = Object.keys(COMMANDS).find((name) => flagAt(name) !== -1);
if (chosen === undefined || !MODES.includes(modeOf(chosen))) {
  console.error(`usage: context_resource.mjs --run|--dry|--read <${MODES.join("|")}>`);
  process.exit(64);
} else {
  COMMANDS[chosen](modeOf(chosen)).then((code) => process.exit(code), (failure) => {
    console.error("probe: stopped:", failure.stack || failure.message);
    process.exit(1);
  });
}
