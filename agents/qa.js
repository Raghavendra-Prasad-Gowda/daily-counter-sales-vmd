#!/usr/bin/env node
/**
 * QA Engineer Agent — Playwright E2E tests, bug identification, and test coverage.
 *
 * Usage:
 *   node qa.js "Write tests for the inventory lock/unlock endpoints"
 *   node qa.js "Run the full test suite and analyse any failures"
 *   node qa.js "Identify untested edge cases in the rate sheet controller"
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const agent = agentDefinitions.qa;
const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node qa.js <prompt>");
  process.exit(1);
}

console.log(`\n[QA Engineer] Task: ${prompt}\n${"─".repeat(60)}\n`);

for await (const message of query({
  prompt,
  options: {
    cwd: PROJECT_ROOT,
    allowedTools: agent.tools,
    systemPrompt: agent.prompt,
    permissionMode: "acceptEdits",
  },
})) {
  if ("result" in message) {
    console.log("\n" + "─".repeat(60));
    console.log("[QA Engineer] Done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
