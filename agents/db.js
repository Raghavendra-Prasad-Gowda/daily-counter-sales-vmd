#!/usr/bin/env node
/**
 * DB Engineer Agent — Prisma schema design, migrations, and query optimization.
 *
 * Usage:
 *   node db.js "Add a product_notes field to the daily_inventory table"
 *   node db.js "Review the inventory queries for N+1 problems"
 *   node db.js "Add an index to improve the date-range query on daily_inventory"
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const agent = agentDefinitions.db;
const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node db.js <prompt>");
  process.exit(1);
}

console.log(`\n[DB Engineer] Task: ${prompt}\n${"─".repeat(60)}\n`);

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
    console.log("[DB Engineer] Done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
