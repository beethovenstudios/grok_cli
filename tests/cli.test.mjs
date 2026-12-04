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

const NOTICE_KEY = `web_${ID}__notice`;
const NAME_KEY = `web_${ID}__display_name`;
/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);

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
    assert.equal(typeof (await engine.ask("account", "status", {})).body.login, "boolean", "grok_cli provides no account");
    assert.ok((await engine.routes(5000)).body.routes.every((route) => route.api_style === "cli"), "grok_cli provides no llm_style cli");
  }));

// The folder is the library's alone: it loads as a product plugin and holds the vendor's files.
test("GrokCli.ItRunsOnThePluginEngineAlone", () =>
  withGrok({}, async () => {
    for (const file of ["cli.json", "config.json", "lib/vendor.js", "lib/hook_values.js", "prompts/system/grok_cli.en.xml"]) {
      assert.ok(pluginText(file) !== "", `grok_cli has no ${file}`);
    }
    const config = pluginJson("config.json");
    assert.ok("program" in config);
    assert.ok("routes" in config);
    assert.deepEqual(config.routes.value, [], "the default routes list is not empty");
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
    assert.equal(status.login, true, "the account offers no login");
    assert.equal(status.install, false, "the account offers an install, which Grok has no command for");
    assert.equal(status.refresh, false, "the account offers a refresh, which Grok has no model-list command for");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(status.notice[0].key, NOTICE_KEY);
    assert.equal(packWords(NAME_KEY).find(([lang]) => lang === "en")[1], "Grok");
    for (const [lang, text] of packWords(NAME_KEY)) assert.ok(typeof text === "string" && text.length > 0, `${lang} pack holds no display name`);
    const question = (await engine.ask("account", "install_argv", {})).body;
    assert.ok(!(question.argv?.length > 0), "the plugin gave an install command");
    assert.ok(!question.install_id, "the plugin gave an install id");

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

    // The update command is exactly the vendor's entry, carries no major-version switch, channel or version, and has its source sentence.
    assert.deepEqual(facts.update_args, ["update"]);
    for (const argument of facts.update_args) {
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
    const login = rig.engine.ask("account", "login", { login_id: await rig.engine.mintLogin(), program: "" });
    await rig.awaitOpened(1);
    assert.equal(rig.consoles.opened.length, 1);
    assert.equal(rig.consoles.opened[0].program, "/ram/bin/grok", "the login did not open the CLI's own program");
    assert.deepEqual(rig.consoles.opened[0].args, ["login"]);
    rig.closeWindow();
    const outcome = (await login).body;
    assert.equal(outcome.code, "login_opened", outcome.detail);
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
    const status = (await rig.engine.ask("account", "status", {})).body;
    assert.equal(status.login, true, "the account offers no login to a user who has none");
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
    assert.match(hookFile, /^@.*bvn_relay.* hook --conf .*bvn_relay\.json.*\r\n$/s, hookFile);
    assert.equal(await rig.written("/prompt.md"), undefined, "the server mode's start wrote a prompt file");
    assert.equal(process.child.env.GROK_HOME, `${dir}/grok_home`);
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
    assert.equal(opens[0].params._meta.systemPromptOverride, "be brief");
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
    assert.equal(await rig.written("/prompt.md"), "# Instructions\n\nbe brief\n\nYour project is your working directory.\n\n# Task\n\nuser:\nreply with the word ready");
  }));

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

// ---- reading the recorded turns -----------------------------------------------------------------------------------------------------------

/** Whether a body is a failure: it ended with an error, an empty or a filtered end. */
const failed = (body) => ["error", "empty", "content_filter"].includes(body.finish_reason);

/** The usage of a turn, from the body of its answer: the usage records of a call are the host client's, so the body carries the tokens and the cost. */
function onlyUsage(_rig, body) {
  return { tokens_in: body.prompt_tokens, tokens_cached: body.cached_tokens, tokens_out: body.completion_tokens, cost_usd: body.cost_usd };
}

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
    assert.equal(meta.systemPromptOverride, "be brief");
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

// The facts name the leading recordings and say they were edited by hand, in plain words; neither holds the account's home, a machine path or an
// id of the CLI's.
test("GrokCli.McpRecordingsAreNamedAndScrubbed", () => {
  const { sources } = pluginFacts();
  assert.ok("mcp.served" in sources, "sources has no 'mcp.served'");
  assert.ok("fixtures.hand_edited" in sources);
  for (const file of ["mcp.ndjson", "mcp_hooks.ndjson"]) {
    assert.ok(sources["mcp.served"].includes(file), `mcp.served does not name ${file}`);
    assert.ok(sources["fixtures.hand_edited"].includes(file), `fixtures.hand_edited does not name ${file}`);
    const text = captureText(file);
    assert.ok(text.length > 0);
    assert.ok(!/Users[\\/]|[A-Za-z]:[\\/]projects/.test(text), file);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(text), file);
  }
  return Promise.resolve();
});

// The facts name the recordings that carry each mode's served mark, and every file a person edited; and no recording holds the machine's home, a
// user name, a machine name or a session's real id.
test("GrokCli.TheManifestSourcesNameTheirRecordings", () => {
  const { sources } = pluginFacts();
  assert.ok("fixtures.hand_edited" in sources);
  for (const key of ["modes.text.served", "modes.server.served"]) {
    assert.ok(key in sources, key);
    assert.ok(sources[key] !== "", key);
  }
  for (const file of ["text.ndjson", "text_files.ndjson", "text_error.ndjson", "text_hooks_partial.ndjson", "server.ndjson", "server_tools.ndjson",
    "server_permission.ndjson", "inspect_untrusted.json", "inspect_trust_off.json"]) {
    assert.ok(sources["fixtures.hand_edited"].includes(file), `fixtures.hand_edited does not name ${file}`);
    const text = captureText(file);
    assert.ok(text.length > 0);
    for (const word of ["Users", "DESKTOP", ".grok"]) assert.ok(!text.includes(word), `${file}: ${word}`);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(text), file);
  }
  return Promise.resolve();
});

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

const backslashed = (path) => path.replaceAll("/", "\\");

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

// A turn that carries a context segment leads its message with it, in the prompt sent to the session, and the message follows whole.
test("GrokCli.TheTurnsContextLeadsTheMessageInThePromptOfItsSession", () =>
  withGrok({}, async (rig) => {
    const note = "Context note from Beethoven: the courier's name is Marisol Quent.";
    const text = "and now the question";
    const segment = { id: "memory:note:courier:1", type: "Memory", text: note };
    const { process } = await openCall(rig, { text, extra: { segments: [segment] } });
    const prompts = withMethod(process.lines(), "session/prompt");
    assert.equal(prompts.length, 1);
    assert.equal(paramOf(prompts[0], "sessionId"), "SESSION-1");
    const sent = promptTextOf(prompts[0]);
    const noteAt = sent.indexOf(note);
    const messageAt = sent.indexOf(text);
    assert.notEqual(noteAt, -1, sent);
    assert.notEqual(messageAt, -1, sent);
    assert.ok(noteAt < messageAt, "the context does not lead the message");
    assert.ok(sent.endsWith(text));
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
    assert.equal((await rig.engine.ask("account", "status", {})).body.notice[0].key, NOTICE_KEY, "the panel is not given the plugin's notice key");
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
