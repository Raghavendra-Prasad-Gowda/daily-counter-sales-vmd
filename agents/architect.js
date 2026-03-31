#!/usr/bin/env node
/**
 * Architect Agent — System design, architecture review, and technical documentation.
 *
 * Usage:
 *   node architect.js "Review the current API structure and suggest improvements"
 *   echo "Design a caching strategy for the inventory endpoint" | node architect.js
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const agent = agentDefinitions.architect;
const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node architect.js <prompt>");
  process.exit(1);
}

console.log(`\n[Architect Agent] Task: ${prompt}\n${"─".repeat(60)}\n`);

for await (const message of query({
  prompt,
  options: {
    cwd: PROJECT_ROOT,
    allowedTools: agent.tools,
    systemPrompt: agent.prompt,
    permissionMode: "default",
  },
})) {
  if ("result" in message) {
    console.log("\n" + "─".repeat(60));
    console.log("[Architect Agent] Done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
