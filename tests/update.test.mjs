// The version line and the update command of this vendor: what its recording and its facts say.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { pluginDir, pluginFacts, manifest, withGrok } from "./rig.mjs";
import { runVendor } from "./harness.mjs";

const VERSION = "1.0.89";
const VERSION_LINE = "grok 1.0.89 (28be5bb1bf65) [stable]";
const COMMAND = "grok update";

/** The committed recording @p file of the plugin, as text; empty when there is none. */
function recording(file) {
  try { return readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8"); } catch (failure) {
    console.error(`no recording ${file}: ${failure.message}`);
    return "";
  }
}

/** The source sentence of the facts named @p name, empty when there is none. */
const sentence = (name) => (typeof pluginFacts().sources?.[name] === "string" ? pluginFacts().sources[name] : "");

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

/** What the plugin's module gives for @p expression, run in the plugin's own world. */
const vendorSays = (expression) => withGrok({}, ({ engine }) => runVendor(engine, `globalThis.bvnCase = JSON.stringify(${expression});`));
async function said(expression) {
  let value;
  await withGrok({}, async ({ engine }) => { value = await runVendor(engine, `globalThis.bvnCase = JSON.stringify(${expression});`); });
  return value;
}
void vendorSays;

test("GrokUpdate.TheRecordedVersionLineReadsToItsVersion", async () => {
  const line = recording("version.txt");
  assert.ok(line !== "", "grok_cli has no recorded version line");
  assert.equal((await said(`v.cliVersion({ stdout: ${JSON.stringify(line)} })`)).version, VERSION);
});

test("GrokUpdate.TheFactsNameTheVersionCommandAndTheRecordedVersion", () => {
  const facts = pluginFacts();
  assert.deepEqual(facts.version_args, ["--version"]);
  assert.equal(facts.recorded_version, VERSION);
  assert.ok(sentence("version_args") !== "", "grok_cli gives no source for version_args");
  assert.ok(sentence("recorded_version") !== "", "grok_cli gives no source for recorded_version");
  return Promise.resolve();
});

// The update command is exactly the vendor's entry, carries no major-version switch, channel or version, and has its source sentence.
test("GrokUpdate.TheUpdateCommandIsExactlyTheVendorsEntry", () => {
  const named = pluginFacts().update_args;
  assert.deepEqual(named, ["update"]);
  for (const argument of named) {
    assert.notEqual(argument, "--major");
    assert.notEqual(argument, "--version");
    assert.ok(!argument.includes("channel"), argument);
  }
  assert.ok(sentence("update_args") !== "", "grok_cli gives no source for update_args");
  return Promise.resolve();
});

// An automatic update is on exactly where a recording allows it.
test("GrokUpdate.AnAutomaticUpdateIsOnExactlyWhereARecordingAllowsIt", () => {
  assert.equal(pluginFacts().update_auto === true, recording("update_current.txt") !== "");
  return Promise.resolve();
});

// The manifest grants the dialog capability, and the installer capability where the vendor needs it.
test("GrokUpdate.TheManifestGrantsTheDialogAndWhereNeededTheInstaller", () => {
  const capabilities = manifest().capabilities;
  assert.ok("dialog" in capabilities, "grok_cli is not granted the dialog capability");
  assert.equal("installer" in capabilities, true);
  return Promise.resolve();
});

// The recording of the update command on a current program shows what an automatic update needs: it ended with code 0, asked nothing, asked for no
// raised rights, left the program as it was, and printed the recorded version.
test("GrokUpdate.TheRecordedUpdateOnACurrentProgramAsksNothingAndChangesNothing", () => {
  const text = recording("update_current.txt");
  assert.ok(text !== "", "grok_cli has no update_current.txt");
  const fields = recordedFields(text);
  assert.ok(fields.recorded);
  assert.ok(fields.how);
  assert.equal(fields.command, COMMAND);
  assert.equal(fields.exit_code, "0");
  assert.equal(fields.asked_anything, "no");
  assert.equal(fields.raised_rights, "no");
  assert.equal(fields.program_time_changed, "False");
  assert.equal(fields.version, VERSION_LINE);
  return Promise.resolve();
});

test("GrokUpdate.TheFactsNameTheCheckAndItsSource", () => {
  assert.deepEqual(pluginFacts().update_check_args, ["update", "--check", "--json"]);
  assert.ok(sentence("update_check_args") !== "");
  return Promise.resolve();
});

test("GrokUpdate.TheCheckOfABehindProgramReadsBehindAndTheLatestVersion", async () => {
  const stdout = recording("update_check_behind.json");
  assert.ok(stdout !== "");
  const read = await said(`v.cliUpdateCheck({ stdout: ${JSON.stringify(stdout)}, exit_code: 0 })`);
  assert.equal(read.behind, true);
  assert.equal(read.latest, VERSION);
});

test("GrokUpdate.TheCheckOfACurrentProgramReadsNotBehindAndTheLatestVersion", async () => {
  const stdout = recording("update_check_current.json");
  assert.ok(stdout !== "");
  const read = await said(`v.cliUpdateCheck({ stdout: ${JSON.stringify(stdout)}, exit_code: 0 })`);
  assert.equal(read.behind, false);
  assert.equal(read.latest, VERSION);
});
