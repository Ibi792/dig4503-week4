// ===========================================
// Dev Notes MCP Server
// ===========================================
// A simple MCP (Model Context Protocol) server that lets Claude Code
// save, list, and read markdown notes in ~/dev-notes/.
//
// MCP servers communicate over stdin/stdout using JSON-RPC.
// Claude Code launches this process and sends tool-call requests to it.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "fs/promises";
import path from "path";
import os from "os";

// ------------------------------------
// Configuration
// ------------------------------------

// All notes are stored as .md files in this directory
const NOTES_DIR = path.join(os.homedir(), "dev-notes");

// ------------------------------------
// Helper functions
// ------------------------------------

// Turn a title like "Project Ideas" into a safe filename: "project-ideas"
function slugify(title) {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-") // replace non-alphanumeric chars with hyphens
    .replace(/^-+|-+$/g, "");    // trim leading/trailing hyphens
}

// Make sure ~/dev-notes/ exists before we try to read/write
async function ensureNotesDir() {
  await fs.mkdir(NOTES_DIR, { recursive: true });
}

// ------------------------------------
// Create the MCP server
// ------------------------------------

const server = new McpServer({
  name: "dev-notes",       // shown in Claude Code's server list
  version: "1.0.0",
});

// ------------------------------------
// Tool 1: save_note
// ------------------------------------
// Saves a markdown file to ~/dev-notes/ using the slugified title.
// Example: save_note("Project Ideas", "# Project Ideas\n- Build a CLI")
//   -> creates ~/dev-notes/project-ideas.md

server.tool(
  "save_note",
  "Save a markdown note to ~/dev-notes/",
  {
    // These define the parameters Claude must provide when calling the tool.
    // The SDK uses Zod for validation (similar to TypeScript types at runtime).
    title: z.string().describe("The title of the note"),
    content: z.string().describe("The markdown content to save"),
  },
  async ({ title, content }) => {
    await ensureNotesDir();

    const slug = slugify(title);
    const filePath = path.join(NOTES_DIR, `${slug}.md`);

    await fs.writeFile(filePath, content, "utf-8");

    return {
      content: [
        {
          type: "text",
          text: `Saved note "${title}" to ${filePath}`,
        },
      ],
    };
  }
);

// ------------------------------------
// Tool 2: list_notes
// ------------------------------------
// Returns all .md files in ~/dev-notes/ with their last-modified dates.
// Takes no parameters.

server.tool(
  "list_notes",
  "List all saved notes in ~/dev-notes/",
  // Empty object = no parameters
  {},
  async () => {
    await ensureNotesDir();

    const files = await fs.readdir(NOTES_DIR);
    const mdFiles = files.filter((f) => f.endsWith(".md"));

    if (mdFiles.length === 0) {
      return {
        content: [{ type: "text", text: "No notes found in ~/dev-notes/" }],
      };
    }

    // Get file stats (last modified date) for each note
    const notes = await Promise.all(
      mdFiles.map(async (file) => {
        const filePath = path.join(NOTES_DIR, file);
        const stats = await fs.stat(filePath);
        // Turn "project-ideas.md" back into a readable title
        const title = file.replace(/\.md$/, "").replace(/-/g, " ");
        return `- ${title} (modified: ${stats.mtime.toLocaleDateString()})`;
      })
    );

    return {
      content: [{ type: "text", text: notes.join("\n") }],
    };
  }
);

// ------------------------------------
// Tool 3: read_note
// ------------------------------------
// Reads and returns the contents of a note by title.
// Example: read_note("Project Ideas") -> reads ~/dev-notes/project-ideas.md

server.tool(
  "read_note",
  "Read a note from ~/dev-notes/ by title",
  {
    title: z.string().describe("The title of the note to read"),
  },
  async ({ title }) => {
    await ensureNotesDir();

    const slug = slugify(title);
    const filePath = path.join(NOTES_DIR, `${slug}.md`);

    try {
      const content = await fs.readFile(filePath, "utf-8");
      return {
        content: [{ type: "text", text: content }],
      };
    } catch (err) {
      // File not found — return a helpful error message
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Note "${title}" not found (looked for ${filePath})`,
          },
        ],
      };
    }
  }
);

// ------------------------------------
// Start the server
// ------------------------------------
// StdioServerTransport connects the server to stdin/stdout,
// which is how Claude Code communicates with MCP servers.

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Server is now running and waiting for requests from Claude Code.
  // It will keep running until the parent process (Claude Code) closes stdin.
}

main().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
