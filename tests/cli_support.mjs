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
// The helpers more than one file of the plugin's cli cases use.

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

export const NOTICE_KEY = `web_${ID}__notice`;
/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
export const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);

/** Whether a body is a failure: it ended with an error, an empty or a filtered end. */
export const failed = (body) => ["error", "empty", "content_filter"].includes(body.finish_reason);

/** The usage of a turn, from the body of its answer: the usage records of a call are the host client's, so the body carries the tokens and the cost. */
export function onlyUsage(_rig, body) {
  return { tokens_in: body.prompt_tokens, tokens_cached: body.cached_tokens, tokens_out: body.completion_tokens, cost_usd: body.cost_usd };
}

export const backslashed = (path) => path.replaceAll("/", "\\");

