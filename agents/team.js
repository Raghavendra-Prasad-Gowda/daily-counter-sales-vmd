#!/usr/bin/env node
/**
 * Team Orchestrator — Routes tasks to the right specialist agent automatically.
 *
 * The orchestrator is a senior tech lead that analyses your request and delegates
 * to the appropriate specialist(s): architect, backend, frontend, qa, or db.
 *
 * Usage:
 *   node team.js "Add a product export feature to the reports page"
 *   node team.js "The inventory lock endpoint returns 500 — find and fix the bug"
 *   node team.js "Design and implement a notification system for low stock"
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { agentDefinitions, PROJECT_ROOT } from "./definitions.js";

const prompt = process.argv.slice(2).join(" ") || (await readStdin());

if (!prompt) {
  console.error("Usage: node team.js <prompt>");
  process.exit(1);
}

const TEAM_LEAD_PROMPT = `You are the tech lead for the daily-counter-sales-vmd project — a Node.js/Express + React dairy/retail sales management system.

You coordinate a team of specialist agents. For any task you receive:
1. Analyse the task and identify which specialist(s) should handle it
2. Break the task into clear sub-tasks if it spans multiple domains
3. Delegate each sub-task to the correct specialist using the Agent tool
4. Synthesise their outputs into a coherent result

Your specialists:
- architect   — System design, trade-off analysis, technical documentation, ADRs
- backend     — Node.js/Express endpoints, controllers, middleware, Zod validation
- frontend    — React pages/components, Tailwind styling, Axios API integration
- qa          — Playwright E2E tests, bug identification, test coverage analysis
- db          — Prisma schema, migrations, query optimization, indexes

Guidelines:
- Always read the relevant code yourself before delegating, so you can give specialists precise context
- When a task spans multiple specialists (e.g., add a full feature), coordinate sequentially:
    1. architect designs → 2. db changes schema → 3. backend implements API → 4. frontend builds UI → 5. qa writes tests
- Provide each specialist with a precise, self-contained task description including relevant file paths
- After all specialists finish, write a summary of what was done`;

console.log(`\n[Team Lead] Task: ${prompt}\n${"─".repeat(60)}\n`);

for await (const message of query({
  prompt,
  options: {
    cwd: PROJECT_ROOT,
    allowedTools: ["Read", "Glob", "Grep", "Agent"],
    systemPrompt: TEAM_LEAD_PROMPT,
    permissionMode: "default",
    agents: Object.fromEntries(
      Object.entries(agentDefinitions).map(([name, def]) => [
        name,
        {
          description: def.description,
          prompt: def.prompt,
          tools: def.tools,
        },
      ])
    ),
  },
})) {
  if ("result" in message) {
    console.log("\n" + "─".repeat(60));
    console.log("[Team Lead] All done.");
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString().trim();
}
