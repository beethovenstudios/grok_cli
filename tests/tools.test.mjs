// How Grok names a tool of Beethoven's: the tools its own tools serve and the wrapper the rest are reached through.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { pluginFacts, withGrok } from "./rig.mjs";

// A refusal of a tool the agent does not offer lists the agent's own tools as Grok's session writes a tool of Beethoven's server: through its
// use_tool, the tool named server__tool in tool_name, so the refusal's example is that whole call.
test("VendorTool.ARefusedOpenWaveNamesTheVendorsToolOnGrok", () =>
  withGrok({}, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the vendor brought no route");
    const facts = pluginFacts();
    const wrapper = facts.served_tool.wrapper;
    assert.equal(wrapper.tool, "use_tool");
    assert.equal(wrapper.name, "{server}__{tool}");
    assert.equal(wrapper.name_arg, "tool_name");
    assert.equal(wrapper.input_arg, "tool_input");
    assert.equal(facts.mcp_server, "bvn");
    for (const route of routes) {
      assert.equal(route.served_tool?.wrapper?.tool, "use_tool", `${route.model}: the route does not reach a served tool through use_tool`);
      assert.equal(route.served_tool.server, "bvn");
    }
  }));

// A tool of Beethoven's that one of Grok's own tools serves is named by that tool, whether or not the agent is offered the tool, and never through
// the wrapper; a tool no tool of its own serves is named through use_tool when the agent is offered it.
test("VendorTool.ANativeToolIsNamedByItsToolOnGrok", () =>
  withGrok({}, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the vendor brought no route");
    const natives = { create_file: "write", replace_text: "search_replace", run: "run_terminal_command", search: "grep", list_files: "list_dir" };
    for (const route of routes) {
      for (const [tool, vendorName] of Object.entries(natives)) assert.equal(route.tool_names[tool], vendorName, `${route.model}: ${tool}`);
      assert.ok(!("open_wave" in route.tool_names), "a tool no native tool serves is named by a native tool");
    }
  }));
