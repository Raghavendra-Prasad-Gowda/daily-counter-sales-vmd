#!/usr/bin/env node
/**
 * Backend Engineer Agent — Node.js/Express API, controllers, middleware, and business logic.
 *
 * Usage:
 *   node backend.js "Add a GET /api/inventory/summary endpoint that returns daily totals"
 *   node backend.js "Fix the bug where inventory lock status returns 500 for missing dates"
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const agent = agentDefinitions.backend;
const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node backend.js <prompt>");
  process.exit(1);
}

console.log(`\n[Backend Engineer] Task: ${prompt}\n${"─".repeat(60)}\n`);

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
    console.log("[Backend Engineer] Done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
