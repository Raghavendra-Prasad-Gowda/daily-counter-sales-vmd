#!/usr/bin/env node
/**
 * Frontend Engineer Agent — React components, pages, Tailwind styling, and API integration.
 *
 * Usage:
 *   node frontend.js "Add a date range filter to the Reports page"
 *   node frontend.js "Create a loading skeleton for the Inventory table"
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const agent = agentDefinitions.frontend;
const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node frontend.js <prompt>");
  process.exit(1);
}

console.log(`\n[Frontend Engineer] Task: ${prompt}\n${"─".repeat(60)}\n`);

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
    console.log("[Frontend Engineer] Done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
