// The plugin on the library, its start, the config and the home (split from cli.test.mjs along its section comments; the suite notes follow).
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
import { NOTICE_KEY, packWords, backslashed } from "./cli_support.mjs";

/** A session's instructions for the system prompt "be brief": the caller's words, then the library's rule in one line. */
const TOLD = /^be brief\n\nBeethoven, the program that runs you, [^\n]*$/;

const NAME_KEY = `web_${ID}__display_name`;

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

// ---- the plugin on the library ----------------------------------------------------------------------------------------------------------

// The product plugin's folder loads on the library: it requires cli_host, its manifest grants what the library calls (the installer, since the
// CLI updates itself through it, and no loopback) and it starts and provides every slot a CLI on the library provides: the cli style, a route
// source and an account.
test("GrokCli.TheProductPluginStartsOnTheLibraryAndProvidesEverySlot", () =>
  withGrok({}, async ({ engine, vendor }) => {
    const info = manifest();
    assert.deepEqual(info.requires, ["cli_host"]);
    assert.equal(info.memory_mb, 64);
    for (const slot of ["llm_style", "route_source", "account"]) assert.ok(slot in info.provides, `grok_cli does not provide ${slot}`);
    assert.ok(!("outside_coordinator" in info.provides), "grok_cli still provides the retired slot");
    assert.deepEqual(info.provides.llm_style.styles, ["cli"]);
    for (const grant of ["process", "folder", "relay", "serve", "clock", "usage", "config", "prompts", "console", "locale"]) {
      assert.ok(grant in info.capabilities, `grok_cli is not granted ${grant}`);
    }
    assert.ok("installer" in info.capabilities, "grok_cli runs its update through the installer, so it is granted it");
    assert.ok(!("loopback" in info.capabilities), "grok_cli has no loopback mode, so it needs no loopback grant");
    const process = info.capabilities.process;
    assert.deepEqual(process.programs, ["grok"]);
    assert.equal(process.max_live, 1);
    assert.equal(process.per, "plugin");
    assert.ok("search_dirs" in process, "grok_cli names no search folder");
    // The one file of the user's home the plugin may link into a run's home is the login of the user's Grok home.
    assert.deepEqual(info.capabilities.folder.home_links, { login: ".grok/auth.json" }, "grok_cli's folder grant does not name the user's login");
    // GROK_HOME moves the CLI's home, and with it the login: the grant names the variable that moves .grok.
    assert.deepEqual(info.capabilities.folder.home_vars, { ".grok": "GROK_HOME" }, "grok_cli's folder grant does not follow GROK_HOME");
    assert.equal(info.capabilities.locale.prefix, "web_grok_cli__");
    assert.equal(vendor.started.id, ID, "the library or grok_cli did not load");
    assert.deepEqual(vendor.started.libraries, ["cli_host"]);
    assert.ok(Array.isArray((await engine.routes(5000)).body.routes), "grok_cli provides no route source");
    assert.equal((await engine.ask("account", "status", {})).body.display_name, NAME_KEY, "grok_cli provides no account");
    assert.ok((await engine.routes(5000)).body.routes.every((route) => route.api_style === "cli"), "grok_cli provides no llm_style cli");
  }));

// With every model turned off (an empty models_on), a route is an entry of the plugin's own route list, and only one: none comes from a login or
// from the facts. An entry keeps its model, and the address and key variable it names, each entry at its own address; a route served at an
// address its CLI can call natively offers the import.
test("GrokCli.ItsRoutesComeOnlyFromItsRouteListEachAtItsOwnAddress", () =>
  withGrok({
    settings: { models_on: [], routes: [
      { register: "grok-near", model: MODEL, base_url: "http://127.0.0.1:11434/v1", api_key_env: "BVN_GROK_NEAR_KEY" },
      { register: "grok-far", model: GLM, base_url: "http://127.0.0.1:9/v1" }] },
  }, async (rig) => {
    const routes = await rig.routes();
    assert.equal(routes.length, 2, "one route for each entry of the list, and none from the facts");
    const near = routes.find((one) => one.register === "grok-near");
    const far = routes.find((one) => one.register === "grok-far");
    assert.ok(near && far, JSON.stringify(routes));
    assert.equal(near.key, "plugin:grok_cli/grok-near");
    assert.equal(near.api_style, "cli");
    assert.equal(near.model, MODEL);
    assert.equal(near.base_url, "http://127.0.0.1:11434/v1");
    assert.equal(near.api_key_env, "BVN_GROK_NEAR_KEY");
    assert.equal(near.offers_import, true, "a route at an address the CLI can call natively offers the import");
    assert.ok(!("notice" in near), "a route carries no notice; the account holds it");
    assert.equal(far.key, "plugin:grok_cli/grok-far");
    assert.equal(far.model, GLM);
    assert.equal(far.base_url, "http://127.0.0.1:9/v1");
    assert.ok(!far.api_key_env, "an entry that names no key variable kept one");
    assert.equal(far.offers_import, true);
  }));

/** The committed recording @p file of the plugin, as text; empty when there is none. */
function updateRecording(file) {
  try { return readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8"); } catch (failure) {
    console.error(`no recording ${file}: ${failure.message}`);
    return "";
  }
}

/** A recording's lines before its output, as name to value. */
function recordedFields(text) {
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    if (line === "--- output") break;
    const colon = line.indexOf(": ");
    if (colon >= 0 && !(line.slice(0, colon) in fields)) fields[line.slice(0, colon)] = line.slice(colon + 2);
  }
  return fields;
}

// The account offers a login (the facts name its arguments) and neither an install (the plugin gives no install command) nor a refresh (the CLI
// has no model-list command); the panel shows the CLI's name and its notice. A CLI's own login is the user's paid subscription, so the plugin's
// own configuration names a number for it. The version line and the update command of this vendor, which its offers rest on: what its recording
// and its facts say.
test("GrokCli.ItsAccountOffersLoginAndNeitherInstallNorRefresh", () =>
  withGrok({}, async ({ engine }) => {
    const status = (await engine.ask("account", "status", {})).body;
    // The login and the update are the targets the manifest registers, and the section draws a button for each; Grok registers no install.
    assert.ok(manifest().targets.login, "the account offers no login");
    assert.ok(!manifest().targets.install, "the account offers an install, which Grok has no command for");
    assert.equal(status.refresh, false, "the account offers a refresh, which Grok has no model-list command for");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(await sectionNoticeKey(engine), NOTICE_KEY, "the section shows no notice of the plugin's");
    assert.equal(packWords(NAME_KEY).find(([lang]) => lang === "en")[1], "Grok");
    for (const [lang, text] of packWords(NAME_KEY)) assert.ok(typeof text === "string" && text.length > 0, `${lang} pack holds no display name`);

    const ini = pluginText("config/config.ini");
    assert.match(ini, /^\[provider_at_once\]/m);
    const number = /^plugin:grok_cli\s*=\s*(\d+)\s*$/m.exec(ini);
    assert.ok(number, "the plugin's config.ini leaves the login of grok_cli uncut");
    assert.ok(Number(number[1]) >= 1);

    const VERSION = "1.0.89";
    const facts = pluginFacts();
    const sentence = (name) => (typeof facts.sources?.[name] === "string" ? facts.sources[name] : "");
    const versionLine = updateRecording("version.txt");
    assert.ok(versionLine !== "", "grok_cli has no recorded version line");
    const readVersion = await runVendor(engine, `globalThis.bvnCase = JSON.stringify(v.cliVersion({ stdout: ${JSON.stringify(versionLine)} }));`);
    assert.equal(readVersion.version, VERSION);
    assert.deepEqual(facts.version_args, ["--version"]);
    assert.equal(facts.recorded_version, VERSION);
    assert.ok(sentence("version_args") !== "", "grok_cli gives no source for version_args");
    assert.ok(sentence("recorded_version") !== "", "grok_cli gives no source for recorded_version");

    // The update command is exactly the vendor's entry (the manifest's registered update target, which the facts no longer repeat), carries no
    // major-version switch, channel or version, and has its source sentence.
    const update = manifest().targets.update;
    assert.deepEqual(update.args, ["update"]);
    for (const argument of update.args) {
      assert.notEqual(argument, "--major");
      assert.notEqual(argument, "--version");
      assert.ok(!argument.includes("channel"), argument);
    }
    assert.ok(sentence("update_args") !== "", "grok_cli gives no source for update_args");

    // An automatic update is on exactly where a recording allows it; the recording of the update command on a current program shows what it
    // needs: it ended with code 0, asked nothing, asked for no raised rights, left the program as it was, and printed the recorded version.
    assert.equal(facts.update_auto === true, updateRecording("update_current.txt") !== "");
    const current = updateRecording("update_current.txt");
    assert.ok(current !== "", "grok_cli has no update_current.txt");
    const fields = recordedFields(current);
    assert.ok(fields.recorded);
    assert.ok(fields.how);
    assert.equal(fields.command, "grok update");
    assert.equal(fields.exit_code, "0");
    assert.equal(fields.asked_anything, "no");
    assert.equal(fields.raised_rights, "no");
    assert.equal(fields.program_time_changed, "False");
    assert.equal(fields.version, "grok 1.0.89 (28be5bb1bf65) [stable]");

    // The manifest grants the dialog capability, and the installer capability where the vendor needs it.
    const capabilities = manifest().capabilities;
    assert.ok("dialog" in capabilities, "grok_cli is not granted the dialog capability");
    assert.equal("installer" in capabilities, true);

    // The check names its arguments and its source, and reads a program that is behind, and one that is current, to what is latest.
    assert.deepEqual(facts.update_check_args, ["update", "--check", "--json"]);
    assert.ok(sentence("update_check_args") !== "");
    for (const [file, behind] of [["update_check_behind.json", true], ["update_check_current.json", false]]) {
      const stdout = updateRecording(file);
      assert.ok(stdout !== "", file);
      const read = await runVendor(engine, `globalThis.bvnCase = JSON.stringify(v.cliUpdateCheck({ stdout: ${JSON.stringify(stdout)}, exit_code: 0 }));`);
      assert.equal(read.behind, behind, file);
      assert.equal(read.latest, VERSION, file);
    }
  }));

// A login opens a console on the CLI's own program with the facts' login arguments, and ends when its window closes.
test("GrokCli.LoginOpensTheCliOwnConsoleWithItsArgs", () =>
  withGrok({}, async (rig) => {
    // The Login button is a press on the target the manifest registered; the section is pushed with the first status answer.
    await rig.engine.ask("account", "status", {});
    await rig.engine.press("login", "login");
    await rig.awaitOpened(1);
    assert.equal(rig.consoles.opened.length, 1);
    assert.equal(rig.consoles.opened[0].program, "/ram/bin/grok", "the login did not open the CLI's own program");
    assert.deepEqual(rig.consoles.opened[0].args, ["login"]);
    rig.closeWindow();
    await rig.engine.awaitRoutesChanged(1);
  }));

// The CLI runs on a home folder of the session's own, and that home carries the user's own login: its auth file is a link to the one in the
// user's Grok home, so the CLI reads the login the user made with it, and its own refresh of that login lands in the user's file. Nothing of the
// file is copied into the session.
test("GrokCli.TheRunsHomeLinksTheUsersOwnLogin", () =>
  withGrok({ home: "/ram/home" }, async (rig) => {
    const login = "/ram/home/.grok/auth.json";
    rig.engine.folderSeed(login, "the user's login");
    await rig.started();
    const dir = await rig.sessionDir();
    assert.deepEqual((await rig.engine.folderLinks()).links, { [`${dir}/grok_home/auth.json`]: login }, "the run's home does not link the user's login");
    assert.equal(await rig.written("/grok_home/auth.json"), undefined, "the user's login was copied into the run's home");
    assert.equal((await rig.engine.folderRead(login)).text, "the user's login");
  }));

// A user who moved Grok's home with GROK_HOME keeps the login there, and their own Grok reads it there: the run's home links the auth file under
// the variable's value, not the one a home folder may still hold from before.
test("GrokCli.TheRunsHomeLinksTheLoginWhereGrokHomeSays", () =>
  withGrok({ home: "/ram/home", variables: { GROK_HOME: "/ram/moved/grok" } }, async (rig) => {
    rig.engine.folderSeed("/ram/home/.grok/auth.json", "an old login left in the home");
    const login = "/ram/moved/grok/auth.json";
    rig.engine.folderSeed(login, "the user's login");
    await rig.started();
    const dir = await rig.sessionDir();
    assert.deepEqual((await rig.engine.folderLinks()).links, { [`${dir}/grok_home/auth.json`]: login }, "the run's home does not link the login where GROK_HOME says");
  }));

// A user who never logged in to Grok has no auth file: the run's home links nothing and holds no auth file, the run starts all the same, and the
// account offers the login, as Claude Code's does.
test("GrokCli.WithNoLoginOfTheUsersTheRunStartsAndLoginIsOffered", () =>
  withGrok({ home: "/ram/home" }, async (rig) => {
    await rig.started();
    assert.deepEqual((await rig.engine.folderLinks()).links, {});
    assert.equal(await rig.written("/grok_home/auth.json"), undefined, "an auth file was made up for the run's home");
    assert.ok(manifest().targets.login, "the account offers no login to a user who has none");
  }));

// A program installed off the PATH (the installer's folder under the user's profile) is found in the search folders the manifest's process grant
// names for this platform: the grant names the installer's .grok folder on both platforms, and the facts name the same folders.
test("GrokCli.TheProgramIsFoundInItsSearchFolders", () =>
  withGrok({ searchFolders: true }, async (rig) => {
    const { process } = await rig.started();
    const exe = process.child.program;
    assert.ok(exe.includes(".grok"), `the process did not start from a search folder: ${exe}`);
    const grant = manifest().capabilities.process.search_dirs;
    assert.ok(grant.windows.length > 0 && grant.posix.length > 0, "the grant named no search folder for a platform");
    for (const platform of ["windows", "posix"]) {
      assert.ok(grant[platform].some((folder) => folder.includes(".grok")), `no search folder of ${platform} names the installer's .grok folder`);
    }
    assert.deepEqual(pluginFacts().search_dirs, grant, "the facts and the grant name other search folders");
  }));

// ---- the start --------------------------------------------------------------------------------------------------------------------------

// A plain call's start holds no argument that drops the hook or turns the CLI's own approvals off: the server mode, started with the model before
// the mode's name and nothing else.
test("GrokCli.NoStartArgumentDropsTheHookOnAPlainCallsStart", () =>
  withGrok({}, async (rig) => {
    const forbidden = new Set(readFileSync(join(pluginDir, "tests", "fixtures", "forbidden_args.txt"), "utf8").split(/\r?\n/).filter((line) => line !== "" && !line.startsWith("#")));
    assert.ok(forbidden.size > 0, "no forbidden argument was read");
    const forbids = (argument) => {
      if (forbidden.has(argument)) return true;
      const equals = argument.indexOf("=");
      return equals >= 0 && (forbidden.has(argument.slice(0, equals)) || forbidden.has(argument.slice(equals + 1)));
    };
    const { process } = await rig.started();
    assert.deepEqual(process.child.argv, ["agent", "-m", MODEL, "--no-leader", "stdio"]);
    for (const argument of process.child.argv) assert.ok(!forbids(argument), `${argument} is an argument no CLI start may carry`);
  }));

// With no model and no effort asked for, neither flag is sent and no default model is written.
test("GrokCli.ServedStartArgsWithNoModelAndNoEffortSendNeitherFlag", () =>
  withGrok({ textMode: true }, async (rig) => {
    const { process } = await rig.started("reply with the word ready", { model: "" });
    assert.ok(!process.child.argv.includes("-m"));
    assert.ok(!process.child.argv.includes("--reasoning-effort"));
    const config = await rig.config();
    assert.equal(valueOf(sectionOf(config, "[models]"), "default"), "", config);
  }));

// A turn limit is the CLI's own flag, the last argument of the text mode's start, and the value is the library's setting.
test("GrokCli.ServedStartArgsATurnLimitIsTheCliOwnFlag", () =>
  withGrok({ textMode: true, librarySettings: { cli_host: { max_turns: 7 } } }, async (rig) => {
    const { process } = await rig.started();
    const args = process.child.argv;
    assert.ok(args.length >= 2);
    assert.equal(args[args.length - 2], "--max-turns");
    assert.equal(args[args.length - 1], "7");
  }));

// The server is started with the model before the mode's name, which takes no option of its own, and with the CLI's flag for no process shared
// with other clients; it carries the same home folder, config file and hook as the text mode, and no prompt: the prompt goes to a session once
// the CLI has made one. It names no effort: every session of the one process sets its own, so one session's effort never becomes another's.
test("GrokCli.ModelBeforeStdio", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("reply with the word ready", { effort: "high" });
    const dir = await rig.sessionDir();
    const args = process.child.argv;
    assert.deepEqual(args, ["agent", "-m", MODEL, "--no-leader", "stdio"]);
    for (const gone of ["--always-approve", "--trust", "--plugin-dir", "--tools", "--disallowed-tools", "--reasoning-effort"]) assert.ok(!args.includes(gone), gone);
    assert.ok((await rig.written("/grok_home/config.toml")) !== undefined);
    const hookFile = await rig.written("/bvn_hook.cmd");
    assert.match(hookFile, /^@\(call\)\r\n@.*bvn_relay.* hook --conf .*bvn_relay\.json.*\r\n@if %errorlevel% equ 0 exit \/b 0\r\n.*@exit \/b 2\r\n$/s, hookFile);
    assert.equal(await rig.written("/prompt.md"), undefined, "the server mode's start wrote a prompt file");
    assert.equal(process.child.env.GROK_HOME, `${dir}/grok_home`);
  }));

// Told a posix system, the hook is one that system runs: a script of sh words naming the relay, run by sh, and no command file of
// Windows.
test("GrokCli.OnAPosixSystemTheHookIsAShellScript", () =>
  withGrok({ host: "linux" }, async (rig) => {
    await rig.started();
    const script = await rig.written("/bvn_hook.sh");
    assert.ok(script !== undefined, "the start wrote no script");
    assert.match(script, /^'.*bvn_relay.*' 'hook' '--conf' '.*bvn_relay\.json'\ncode=\$\?\ncase \$code in 0\|2\) exit \$code ;; esac\n.*exit 2\n$/s, script);
    assert.equal(await rig.written("/bvn_hook.cmd"), undefined, "a command file of Windows was written");
    const config = await rig.config();
    assert.ok(config.includes(`sh '${await rig.sessionDir()}/bvn_hook.sh'`), config);
  }));

// With no model asked for, the server's start names none.
test("GrokCli.ModelBeforeStdioWithNoModelNamesNone", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("reply with the word ready", { model: "" });
    assert.deepEqual(process.child.argv, ["agent", "--no-leader", "stdio"]);
  }));

// The server mode is started declaring no file system and no terminal, so the CLI keeps its own tools and the hook catches them; the library
// writes the initialize and the authenticate (the key of the CLI's own method, headless) before anything else, and a session for each call, with
// the system prompt as the CLI takes it.
test("GrokCli.AcpNoFileSystemNoTerminal", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("count to ten", { system: "be brief" });
    await awaitWritten(rig, process, "session/new", 1);
    const lines = process.lines();
    assert.ok(lines.length >= 3);
    const [initialize, authenticate] = lines;
    assert.equal(initialize.method, "initialize");
    assert.equal(initialize.jsonrpc, "2.0");
    assert.ok(Number.isInteger(initialize.id), JSON.stringify(initialize));
    assert.ok(!("tag" in initialize), JSON.stringify(initialize));
    assert.equal(initialize.params.protocolVersion, 1);
    assert.deepEqual(initialize.params.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false });
    assert.equal(authenticate.method, "authenticate");
    assert.ok(!("tag" in authenticate), JSON.stringify(authenticate));
    assert.equal(authenticate.params.methodId, "xai.api_key");
    assert.equal(authenticate.params._meta.headless, true);
    // One session for the call, started in the stage root the host makes below its own folder (named as the process's key names it), with no MCP
    // server of the user's and the system prompt as the CLI's override; the prompt itself is not in it.
    const opens = withMethod(lines, "session/new");
    assert.equal(opens.length, 1);
    const dir = await rig.sessionDir();
    assert.equal(rig.state.opens.length, 1);
    assert.match(opens[0].params.cwd, /^mem:\/sessions\/grok_cli\/\d+\/project$/, `the session is not opened in a stage root of the call's folder (the process's is ${dir})`);
    // The folder exists before the CLI is told to work in it: the host stages a file there only when one is read, and a CLI that resolves its
    // working folder first fails on a folder nobody made.
    const made = (await rig.engine.folderLog()).made;
    assert.ok(made.includes(opens[0].params.cwd), "the working folder was not made before the CLI was told to work in it");
    assert.deepEqual(opens[0].params.mcpServers, []);
    assert.match(opens[0].params._meta.systemPromptOverride, TOLD);
    assert.ok(!JSON.stringify(opens[0]).includes("count to ten"));
    assert.ok(!("tag" in opens[0]), "the plugin's tag reached the wire");
  }));

// The CLI's request to approve a tool is not answered on the spot: it is put to the serve handler as a request naming its call, the tool, the
// server and the options the CLI offered, and the answer is the option the serve handler's verdict asks for; a request that offers neither
// option is cancelled.
test("GrokCli.AcpPermissionIsReadAsAnEventAndAnsweredFromTheDecision", () =>
  withGrok({}, async (rig) => {
    const { done } = await rig.call("reply with the word ready", { agent: "permit-agent", model: GLM });
    const process = await rig.server(0);
    const replay = recordedReplay("server_permission.ndjson");
    assert.ok(await replay.play(process), replay.why);
    await rig.engine.changed(() => rig.state.permits.length >= 1, "the permission request was never put to the serve handler");
    const asked = rig.state.permits[0];
    assert.equal(asked.agent_name, "permit-agent");
    assert.equal(asked.key, rig.state.opens[0].key);
    assert.ok(asked.call, "the request was put to the serve handler under no call");
    assert.equal(asked.request.call_id, "TOOL-USE-6");
    assert.equal(asked.request.tool, "use_tool");
    assert.equal(asked.request.mcp_server, "bvnmock");
    assert.equal(asked.request.served, "echo");
    assert.equal(asked.request.allow_option, "allow-once");
    assert.equal(asked.request.reject_option, "reject-once");
    assert.deepEqual((await answerTo(rig, process, 0)).result, { outcome: { outcome: "selected", optionId: "allow-once" } });

    // The same request refused, and a request that offers neither option.
    const request = captureLines("server_permission.ndjson").filter((line) => line.method === "session/request_permission").pop();
    assert.ok(request, "the recording holds no permission request");
    rig.state.permitVerdict = refusedWith("not this one");
    process.printRaw(`${JSON.stringify({ ...request, id: 41 })}\n`);
    await rig.engine.changed(() => rig.state.permits.length >= 2, "the second request");
    assert.deepEqual((await answerTo(rig, process, 41)).result, { outcome: { outcome: "selected", optionId: "reject-once" } });
    rig.state.permitVerdict = { allow: true };
    process.printRaw(`${JSON.stringify({ ...request, id: 42, params: { ...request.params, options: [] } })}\n`);
    await rig.engine.changed(() => rig.state.permits.length >= 3, "the third request");
    assert.deepEqual((await answerTo(rig, process, 42)).result, { outcome: { outcome: "cancelled" } });
    let ended = false;
    done.then(() => { ended = true; }, () => {});
    await rig.settle();
    assert.equal(ended, false, "no turn answer was printed, yet the call ended");
  }));

/** The keeping-out of the instruction files, on the start of the mode the case runs. */
async function expectInstructionFilesAreOff(textMode) {
  await withGrok({ textMode }, async (rig) => {
    const { process } = await rig.started();
    const dir = await rig.sessionDir();
    const env = process.child.env;
    assert.ok(env.GROK_HOME.startsWith(`${dir}/`), "the CLI's home is not below the session's folder");
    for (const vendor of ["CLAUDE", "CURSOR", "CODEX"]) {
      for (const part of ["RULES", "AGENTS", "SKILLS", "HOOKS", "MCPS"]) {
        const name = `GROK_${vendor}_${part}_ENABLED`;
        assert.equal(env[name], "0", name);
      }
    }
    assert.ok(!("GROK_FOLDER_TRUST" in env));
    assert.ok(!("XAI_API_KEY" in env));
    assert.ok(process.child.envUnset.includes("GROK_FOLDER_TRUST"));
    assert.ok(process.child.envUnset.includes("XAI_API_KEY"));
    assert.ok(!process.child.argv.includes("--trust"));
    // The config file written into the home grants no folder and no plugin.
    assert.ok(!(await rig.config()).includes("trust"));
  });
}

// The manifest: the variables that grant trust or carry a key are unset, and none is settable. The start of the server mode keeps the instruction
// files out. The recorded probes show what the trust gate does: untrusted, a project's instruction file is not loaded; with the gate removed it is.
test("GrokCli.InstructionFilesFromOutsideAreOff", async () => {
  const facts = pluginFacts();
  assert.ok(facts.env.unset.includes("GROK_FOLDER_TRUST"));
  assert.ok(facts.env.unset.includes("XAI_API_KEY"));
  assert.ok(!facts.env.set_names.includes("GROK_FOLDER_TRUST"));
  assert.ok(!(facts.literals ?? []).includes("--trust"));
  await expectInstructionFilesAreOff(false);
  const untrusted = captureJson("inspect_untrusted.json");
  assert.equal(untrusted.projectTrusted, false);
  assert.deepEqual(untrusted.projectInstructions, []);
  const trusted = captureJson("inspect_trust_off.json");
  assert.equal(trusted.projectTrusted, true);
  assert.equal(trusted.projectInstructions.length, 1);
});

// The same keeping-out holds on the text mode's start.
test("GrokCli.InstructionFilesFromOutsideAreOffOnTheTextMode", () => expectInstructionFilesAreOff(true));

// The words the model reads reach the CLI as they always did: the text mode's two headings around the system prompt and the task, in the prompt
// file.
test("GrokCli.TheTextModesHeadingsReachTheCliUnchanged", () =>
  withGrok({ textMode: true }, async (rig) => {
    await rig.started("reply with the word ready", { system: "be brief" });
    // The mode is proven here (re-edited), and a proven mode starts in the stage root and tells the model so, between the instructions and the task,
    // as the old engine told every served mode; the two headings and the words are the vendor's.
    assert.match(await rig.written("/prompt.md"), /^# Instructions\n\nbe brief\n\nBeethoven, the program that runs you, [^\n]*\n\nYour project is your working directory\.\n\n# Task\n\nreply with the word ready$/);
  }));

// ---- the CLI that leads -------------------------------------------------------------------------------------------------------------------

// A plain call whose caller serves tools (a reviewer: reads, the outline, the history and done; a writer: its claim, its red and done) is opened
// with Beethoven's server under the relay's MCP command, as a coordinator's session is: the tools the CLI has no tool of its own for are
// reachable as the server's tools.
test("GrokCli.APlainCallThatServesToolsIsOpenedWithBeethovensServer", () =>
  withGrok({}, async (rig) => {
    const servedTools = ["read_file", "outline", "symbol_span", "search", "list_files", "history", "done"];
    const { process } = await rig.started("reply with the word ready", { agent: "reviewer-agent", system: "be brief", served_tools: servedTools });
    await awaitWritten(rig, process, "session/new", 1);
    const session = withMethod(process.lines(), "session/new")[0];
    const servers = session.params.mcpServers;
    assert.equal(servers.length, 1, "a call that serves tools was given no server of Beethoven's, so its tools without a tool of the CLI's are out of reach");
    assert.equal(servers[0].name, "bvn");
    assert.ok(servers[0].command.endsWith("bvn_relay"), servers[0].command);
    assert.deepEqual(servers[0].args.slice(0, 1), ["mcp"]);
    assert.deepEqual(servers[0].env, []);
    for (const tool of servedTools) assert.ok(JSON.stringify(servers[0].args).includes(tool), `the server's arguments name no ${tool}`);
    // The session has one set of tools: the server's, through the CLI's search_tool and use_tool, as a coordinator's has. With the CLI's own tools
    // beside them the model mixed the two (the CLI's read_file called with the server's `path`, refused "missing field target_file"); called by
    // name, a server's tool came back "Tool not found". The profile's body says how to reach them, and the session's own system prompt is left as it came.
    const meta = session.params._meta;
    const profile = meta.agentProfile;
    assert.ok(profile && typeof profile === "object", `a session that serves tools was given no profile: ${JSON.stringify(meta)}`);
    assert.deepEqual(profile.tools, ["search_tool", "use_tool"]);
    assert.ok(profile.promptBody.includes("search_tool"), profile.promptBody);
    assert.ok(profile.promptBody.includes("use_tool"), profile.promptBody);
    // The caller's words, then the library's rule about who wrote each message.
    assert.match(meta.systemPromptOverride, TOLD);
  }));

// A plain call whose caller serves no tools keeps the CLI's own tools: it is given no profile and no server.
test("GrokCli.APlainCallThatServesNoToolsKeepsTheClisOwnTools", () =>
  withGrok({}, async (rig) => {
    const { process } = await rig.started("count to ten", { agent: "plain-agent" });
    await awaitWritten(rig, process, "session/new", 1);
    const { params } = withMethod(process.lines(), "session/new")[0];
    assert.ok(!("agentProfile" in (params._meta ?? {})), JSON.stringify(params));
    assert.deepEqual(params.mcpServers, []);
  }));

// ---- the config, the route and the environment of the start -------------------------------------------------------------------------------------

/** A route with an endpoint of its own gets a model section in the home's config: the address, and the name of the variable that holds the key.
 *  The key itself is in no file; the host sets the variable. */
async function expectTheRoutesEndpointAndKeyNameInTheHome(textMode) {
  await withGrok({ textMode }, async (rig) => {
    const { process } = await rig.started("reply with the word ready", { base_url: "http://127.0.0.1:11434/v1", api_key_env: "BVN_GROK_KEY", has_key: true, key: "route-key-0001" });
    const config = await rig.config();
    const section = sectionOf(config, `[model."${MODEL}"]`);
    assert.equal(valueOf(section, "base_url"), '"http://127.0.0.1:11434/v1"', config);
    assert.equal(valueOf(section, "env_key"), '"BVN_ROUTE_KEY"', config);
    assert.equal(valueOf(section, "api_backend"), '"chat_completions"', config);
    assert.equal(valueOf(section, "api_key"), "", config);
    const quoted = `"${MODEL}"`;
    assert.equal(valueOf(sectionOf(config, "[models]"), "default"), quoted, config);
    // The side calls the CLI makes with a model name (a search, a title) go to the same model, or they would ask for a login.
    assert.equal(valueOf(sectionOf(config, "[models]"), "web_search"), quoted, config);
    assert.equal(valueOf(sectionOf(config, "[models]"), "session_summary"), quoted, config);
    // The key is in no file; the host puts it in the variable the config names.
    for (const path of (await rig.engine.folderLog()).writes) {
      const text = (await rig.engine.folderRead(path)).text;
      if (typeof text === "string") assert.ok(!text.includes("route-key-0001"), `the key is written in ${path}`);
    }
    assert.equal(process.child.env.BVN_ROUTE_KEY, "route-key-0001");
  });
}

// The server mode's home config names the route's address and the variable of its key.
test("GrokCli.TheRoutesEndpointAndKeyNameAreInTheHomeConfig", () => expectTheRoutesEndpointAndKeyNameInTheHome(false));

// The text mode's home config names the route's address and the variable of its key.
test("GrokCli.TheRoutesEndpointAndKeyNameAreInTheHomeConfigOnTheTextMode", () => expectTheRoutesEndpointAndKeyNameInTheHome(true));

// A route with no endpoint writes no model section, whatever the model.
test("GrokCli.ARouteWithNoEndpointWritesNoModelSection", () =>
  withGrok({}, async (rig) => {
    await rig.started();
    const config = await rig.config();
    assert.ok(!config.includes("base_url"), config);
    assert.equal(headerCount(config, `[model."${MODEL}"]`), 0, config);
  }));

// ---- what the home switches off: the CLI's own parts a Beethoven run never uses -----------------------------------------------------------------

/** What the start of one plain call wrote with the user's settings @p settings: the home's config file, the process's environment and its home. */
async function plainStart(settings, extra = {}) {
  let seen;
  await withGrok({ settings }, async (rig) => {
    const { process } = await rig.started("reply with the word ready", extra);
    seen = { config: await rig.config(), env: process.child.env, home: `${await rig.sessionDir()}/grok_home` };
  });
  return seen;
}

/** The value the environment gives @p name, or "<unset>" when the start set no such variable. */
const envValue = (env, name) => (name in env ? env[name] : "<unset>");

// The CLI tells the model of every skill it bundles, with the path of each, on every call: about 2.7K tokens a call that no Beethoven session can
// use, since a session's only tools reach Beethoven's server. The home hides the bundled skills folder itself, which the CLI keeps under its home,
// so no list of skill names has to follow the CLI's releases. The user's setting bundled_skills brings them back.
test("GrokCli.TheHomeHidesTheClisBundledSkills", async () => {
  const seen = await plainStart({});
  assert.equal(envValue(seen.env, "GROK_HOME"), seen.home);
  assert.equal(headerCount(seen.config, "[skills]"), 1, seen.config);
  const skills = sectionOf(seen.config, "[skills]");
  assert.equal(valueOf(skills, "ignore"), `["${seen.home}/bundled/skills"]`, seen.config);
  assert.equal(valueOf(skills, "disabled"), "", `the home names skills one by one: ${seen.config}`);
  const kept = await plainStart({ bundled_skills: true });
  assert.equal(headerCount(kept.config, "[skills]"), 0, `the user kept the bundled skills: ${kept.config}`);
});

// The CLI's background workflows (deep research, learning from traces) are listed to the model on every call and run on their own; a Beethoven run
// starts none. The home turns them off by its config key and by the variable that would otherwise win over it from the user's environment. A user
// who wants them back turns the switch on.
test("GrokCli.TheHomeTurnsTheClisWorkflowsOff", async () => {
  const seen = await plainStart({});
  assert.equal(valueOf(sectionOf(seen.config, "[workflows]"), "enabled"), "false", seen.config);
  assert.equal(envValue(seen.env, "GROK_WORKFLOWS"), "0");
  const kept = await plainStart({ home_switches: [{ name: "workflows.enabled", on: true }] });
  assert.equal(valueOf(sectionOf(kept.config, "[workflows]"), "enabled"), "true", kept.config);
  assert.equal(envValue(kept.env, "GROK_WORKFLOWS"), "1");
});

// The account's own MCP connector (tasks: Grok's automations) joins every session beside Beethoven's server, and each of its ten tool definitions
// comes back in the model's tool lookups. The home skips it by name and turns off both switches that bring the account's connectors in (the
// managed configs and their gateway tools), in the config and in the environment. A user who removes it from the list gets it back.
test("GrokCli.TheHomeDropsTheAccountsTasksServer", async () => {
  const seen = await plainStart({});
  assert.equal(valueOf(topLevelOf(seen.config), "disabled_mcp_servers"), '["tasks"]', seen.config);
  const managed = sectionOf(seen.config, "[managed_mcps]");
  assert.equal(valueOf(managed, "enabled"), "false", seen.config);
  assert.equal(valueOf(managed, "gateway_tools_enabled"), "false", seen.config);
  assert.equal(envValue(seen.env, "GROK_MANAGED_MCPS_ENABLED"), "0");
  assert.equal(envValue(seen.env, "GROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED"), "0");
  const kept = await plainStart({ disabled_mcp_servers: [{ name: "tasks", remove: true }] });
  assert.equal(valueOf(topLevelOf(kept.config), "disabled_mcp_servers"), "", kept.config);
});

// Besides the model's own turn the CLI makes calls of its own on the routed model, which the run pays for and Beethoven never reads: a summary of
// each turn, a refresh of the session's title, a recap, next-prompt suggestions and the goal feature; it also indexes the code and puts the
// repository's status in the prompt. The home turns each off by its config key, and by its variable where the CLI has one. A user who wants one
// back turns its switch on.
test("GrokCli.TheHomeTurnsTheClisSideCallsOff", async () => {
  const seen = await plainStart({});
  const features = sectionOf(seen.config, "[features]");
  for (const feature of ["turn_summary", "title_refresh", "session_recap", "codebase_indexing", "repo_status_in_system_prompt"]) {
    assert.equal(valueOf(features, feature), "false", `${feature}: ${seen.config}`);
  }
  assert.equal(valueOf(sectionOf(seen.config, "[ui]"), "prompt_suggestions"), "false", seen.config);
  assert.equal(valueOf(sectionOf(seen.config, "[goal]"), "enabled"), "false", seen.config);
  for (const name of ["GROK_TURN_SUMMARY", "GROK_TITLE_REFRESH", "GROK_SESSION_RECAP", "GROK_REPO_STATUS_IN_SYSTEM_PROMPT", "GROK_PROMPT_SUGGESTIONS"]) {
    assert.equal(envValue(seen.env, name), "0", name);
  }
  const kept = await plainStart({ home_switches: [{ name: "features.turn_summary", on: true }] });
  assert.equal(valueOf(sectionOf(kept.config, "[features]"), "turn_summary"), "true", kept.config);
  assert.equal(valueOf(sectionOf(kept.config, "[features]"), "title_refresh"), "false", kept.config);
  assert.equal(envValue(kept.env, "GROK_TURN_SUMMARY"), "1");
});

// Every model the home defines for a route takes the CLI's concise pack of tool descriptions, so the descriptions of the tools a session keeps cost
// less on every call. The user's setting concise_tool_descriptions turns it off.
test("GrokCli.EveryRouteModelTakesTheConciseToolDescriptions", async () => {
  const address = "http://127.0.0.1:11434/v1";
  const routes = [{ register: "grok-near", model: MODEL, base_url: address, api_key_env: "BVN_GROK_KEY" },
    { register: "grok-far", model: GLM, base_url: address, api_key_env: "BVN_GROK_KEY" }];
  const turn = { route: "grok-near", base_url: address, api_key_env: "BVN_GROK_KEY", has_key: true, key: "route-key-0001" };
  const seen = await plainStart({ routes }, turn);
  for (const model of [MODEL, GLM]) {
    const header = `[model."${model}"]`;
    assert.equal(headerCount(seen.config, header), 1, seen.config);
    assert.equal(valueOf(sectionOf(seen.config, header), "use_concise"), "true", seen.config);
  }
  const kept = await plainStart({ routes, concise_tool_descriptions: false }, turn);
  for (const model of [MODEL, GLM]) assert.notEqual(valueOf(sectionOf(kept.config, `[model."${model}"]`), "use_concise"), "true", kept.config);
});

// Grok refuses a session whose profile names a subagent type with "Internal error" whenever the home's config holds a [subagents.toggle] table,
// whatever its values. So no start writes that table: not a coordinator's, not a plain call's, and not when the user's own settings switch a
// subagent type, which the home skips.
test("GrokCli.NoStartWritesASubagentToggleTable", async () => {
  const plain = await plainStart({});
  assert.ok(!plain.config.includes("subagents"), plain.config);
  const own = { home_switches: [{ name: "subagents.toggle.explore", on: false }, { name: "subagents.toggle.writer", on: true }] };
  const switched = await plainStart(own);
  assert.ok(!switched.config.includes("subagents"), `a user's subagent toggle was written: ${switched.config}`);
  // The user's other switches still apply.
  assert.equal(valueOf(sectionOf(switched.config, "[workflows]"), "enabled"), "false", switched.config);
});

/** The module the start of the server mode builds for a session folder @p dir, run in the plugin's own world: the home's config text. */
async function configFor(engine, dir) {
  const said = await runVendor(engine,
    `const started = v.cliStart({ mode: "server", request: { dir: ${JSON.stringify(dir)}, model: "m", relay: { hook_timeout_s: 35 } } });\n` +
    `globalThis.bvnCase = JSON.stringify(started.files.find((one) => one.path === "grok_home/config.toml").text);\n`);
  return said;
}

/** The hook entry of the config the start of a plain call wrote for a session folder @p dir. */
async function hookEntryUnder(dir) {
  let hook;
  await withGrok({}, async ({ engine }) => { hook = valueOf(sectionOf(await configFor(engine, dir), "[[hooks.PreToolUse]]"), "hooks"); });
  return hook;
}

// A hook command with a space in its path runs through PowerShell, which splits it at the space, and a hook that cannot start lets the call run.
// The path is called with the call operator, in a TOML string that can hold the quotes, and the command file's own exit code is the hook's:
// PowerShell's -Command alone ends with 0 or 1, and the CLI blocks a call only on 2, so the relay's fail answer would otherwise let the call run.
test("GrokCli.AHookPathWithASpaceIsCalledThroughPowerShell", async () => {
  const dir = "/ram/bvn cli/s1";
  const hook = await hookEntryUnder(dir);
  assert.ok(hook.includes(`command = '''& '${backslashed(dir)}\\bvn_hook.cmd'; exit $LASTEXITCODE'''`), hook);
});

// A path with a quote has it doubled for PowerShell.
test("GrokCli.AHookPathWithAQuoteHasItDoubledForPowerShell", async () => {
  const dir = "/ram/bvn's cli/s1";
  const hook = await hookEntryUnder(dir);
  assert.ok(hook.includes(`& '${backslashed(dir).replaceAll("'", "''")}\\bvn_hook.cmd'; exit $LASTEXITCODE`), hook);
});

// A path with no space is called as it is: the bare path of the command file in a literal string.
test("GrokCli.AHookPathWithNoSpaceIsCalledAsItIs", async () => {
  const dir = "/ram/bvn_plugin/s1";
  const hook = await hookEntryUnder(dir);
  assert.ok(hook.includes(`command = '${backslashed(dir)}\\bvn_hook.cmd'`), hook);
  assert.ok(!hook.includes("exit $LASTEXITCODE"), hook);
});

