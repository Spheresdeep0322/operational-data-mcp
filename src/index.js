#!/usr/bin/env node
/**
 * operational-data-mcp
 *
 * An MCP server that exposes operational/industrial telemetry to Claude
 * and other MCP clients. Demonstrates the pattern of unifying fragmented
 * plant-floor data behind a single queryable interface.
 *
 * Ships with a sample ice cream packaging plant dataset so the server is
 * useful immediately. Point it at your own JSON data via the
 * OPDATA_DATA_DIR environment variable.
 *
 *   Author: Lee Hunter Marcum <leehmarcum416@gmail.com>
 *   License: MIT
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadDataset } from "./store.js";
import { registerTools } from "./tools.js";

const SERVER_NAME = "operational-data-mcp";
const SERVER_VERSION = "1.1.0";

async function main() {
  const dataset = await loadDataset(process.env.OPDATA_DATA_DIR);

  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  registerTools(server, dataset, z);

  // Expose the raw datasets as resources so clients can read them directly.
  server.registerResource(
    "assets",
    "opdata://datasets/assets",
    {
      title: "Plant Assets",
      description: "List of machines / production lines in the dataset.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(dataset.assets, null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "production",
    "opdata://datasets/production",
    {
      title: "Production Counts",
      description: "Hourly production counts by asset.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(dataset.production, null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "downtime",
    "opdata://datasets/downtime",
    {
      title: "Downtime Events",
      description: "Downtime events by asset with cause codes.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(dataset.downtime, null, 2),
        },
      ],
    }),
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr because stdio transport owns stdout
  console.error(
    `${SERVER_NAME} v${SERVER_VERSION} running on stdio — ${dataset.assets.length} assets loaded`,
  );
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
