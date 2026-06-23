#!/usr/bin/env node
import Anthropic from "@anthropic-ai/sdk";
import { generateSampleData } from "./sample-data.js";

const client = new Anthropic();

// Sample data representing an ice cream plant with multiple production lines
let plantData = generateSampleData();

/**
 * Tool: summarize_throughput
 * Returns production throughput and efficiency metrics for a given line
 */
function summarizeThroughput(lineId) {
  const line = plantData.lines.find((l) => l.id === lineId);
  if (!line) return { error: `Line ${lineId} not found` };

  let totalHours = 0;
  let downtimeHours = 0;
  let totalOutput = 0;

  line.hourlyData.forEach((hour) => {
    totalHours++;
    if (hour.status === "down") {
      downtimeHours += 1;
    } else {
      totalOutput += hour.output;
    }
  });

  const uptime = totalHours > 0 ? ((totalHours - downtimeHours) / totalHours) * 100 : 0;
  const avgOutput = totalHours > downtimeHours ? totalOutput / (totalHours - downtimeHours) : 0;

  return {
    lineId,
    totalHours,
    downtimeHours,
    uptime: uptime.toFixed(1) + "%",
    totalOutput,
    averageOutputPerHour: avgOutput.toFixed(2),
  };
}

/**
 * Tool: find_anomalies
 * Detects anomalies in production data (unusual output spikes or drops)
 */
function findAnomalies(lineId) {
  const line = plantData.lines.find((l) => l.id === lineId);
  if (!line) return { error: `Line ${lineId} not found` };

  const anomalies = [];
  const hourlyOutputs = line.hourlyData
    .filter((h) => h.status === "running")
    .map((h) => h.output);

  if (hourlyOutputs.length < 2) return { anomalies: [] };

  const mean = hourlyOutputs.reduce((a, b) => a + b, 0) / hourlyOutputs.length;
  const variance = hourlyOutputs.reduce((a, val) => a + Math.pow(val - mean, 2), 0) / hourlyOutputs.length;
  const stdDev = Math.sqrt(variance);

  line.hourlyData.forEach((hour, idx) => {
    if (hour.status === "running") {
      const zScore = Math.abs((hour.output - mean) / stdDev);
      if (zScore > 2) {
        anomalies.push({
          hour: idx,
          output: hour.output,
          deviation: "high",
          zScore: zScore.toFixed(2),
        });
      }
    }
  });

  return {
    lineId,
    totalAnomalies: anomalies.length,
    anomalies,
    normalRange: `${(mean - 2 * stdDev).toFixed(0)} - ${(mean + 2 * stdDev).toFixed(0)} units/hour`,
  };
}

/**
 * Tool: get_line_status
 * Returns current status of a production line
 */
function getLineStatus(lineId) {
  const line = plantData.lines.find((l) => l.id === lineId);
  if (!line) return { error: `Line ${lineId} not found` };

  const lastHour = line.hourlyData[line.hourlyData.length - 1];
  return {
    lineId,
    name: line.name,
    currentStatus: lastHour.status,
    lastOutput: lastHour.output,
    recentDowntime: line.hourlyData.slice(-8).filter((h) => h.status === "down").length,
  };
}

/**
 * Tool: list_lines
 * Lists all production lines in the plant
 */
function listLines() {
  return {
    plant: plantData.plant,
    lines: plantData.lines.map((l) => ({
      id: l.id,
      name: l.name,
      dataPoints: l.hourlyData.length,
    })),
  };
}

/**
 * Tool: get_plant_summary
 * Returns plant-wide operational summary
 */
function getPlantSummary() {
  let plantUptime = 0;
  let totalOutput = 0;
  let lineCount = plantData.lines.length;

  plantData.lines.forEach((line) => {
    const lineUptime =
      line.hourlyData.filter((h) => h.status === "running").length / line.hourlyData.length;
    plantUptime += lineUptime;
    totalOutput += line.hourlyData
      .filter((h) => h.status === "running")
      .reduce((sum, h) => sum + h.output, 0);
  });

  plantUptime = ((plantUptime / lineCount) * 100).toFixed(1);

  return {
    plant: plantData.plant,
    averagePlantUptime: plantUptime + "%",
    totalProduction: totalOutput + " units",
    lineCount,
    dataCollectionPeriod: "72 hours",
    lastUpdate: new Date().toISOString(),
  };
}

// Tool definitions for the MCP protocol
const tools = [
  {
    name: "summarize_throughput",
    description: "Get production throughput and efficiency metrics for a specific production line",
    inputSchema: {
      type: "object",
      properties: {
        lineId: {
          type: "string",
          description: "The ID of the production line (e.g., 'line_1', 'line_2')",
        },
      },
      required: ["lineId"],
    },
  },
  {
    name: "find_anomalies",
    description: "Detect production anomalies (unusual output spikes or drops) on a line",
    inputSchema: {
      type: "object",
      properties: {
        lineId: {
          type: "string",
          description: "The ID of the production line",
        },
      },
      required: ["lineId"],
    },
  },
  {
    name: "get_line_status",
    description: "Get the current operational status of a production line",
    inputSchema: {
      type: "object",
      properties: {
        lineId: {
          type: "string",
          description: "The ID of the production line",
        },
      },
      required: ["lineId"],
    },
  },
  {
    name: "list_lines",
    description: "List all production lines in the plant",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_plant_summary",
    description: "Get a plant-wide operational summary including average uptime and total production",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

// Process tool calls
function processToolCall(toolName, toolInput) {
  switch (toolName) {
    case "summarize_throughput":
      return summarizeThroughput(toolInput.lineId);
    case "find_anomalies":
      return findAnomalies(toolInput.lineId);
    case "get_line_status":
      return getLineStatus(toolInput.lineId);
    case "list_lines":
      return listLines();
    case "get_plant_summary":
      return getPlantSummary();
    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

// Main MCP server loop
async function runServer() {
  console.error("[operational-data-mcp] Server starting...");

  try {
    // Send initialization message
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          serverInfo: {
            name: "operational-data-mcp",
            version: "1.0.0",
          },
        },
      })
    );
    process.stdout.write("\n");

    // Read and respond to requests from stdin
    let buffer = "";
    process.stdin.setEncoding("utf8");

    process.stdin.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      lines.forEach((line) => {
        if (!line.trim()) return;

        try {
          const request = JSON.parse(line);
          let response;

          if (request.method === "tools/list") {
            response = {
              jsonrpc: "2.0",
              id: request.id,
              result: { tools },
            };
          } else if (request.method === "tools/call") {
            const result = processToolCall(request.params.name, request.params.arguments);
            response = {
              jsonrpc: "2.0",
              id: request.id,
              result: {
                content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
              },
            };
          } else {
            response = {
              jsonrpc: "2.0",
              id: request.id,
              error: { code: -32601, message: "Method not found" },
            };
          }

          process.stdout.write(JSON.stringify(response) + "\n");
        } catch (err) {
          console.error("[operational-data-mcp] Error:", err.message);
        }
      });
    });

    process.stdin.on("end", () => {
      console.error("[operational-data-mcp] Server shutting down");
      process.exit(0);
    });
  } catch (err) {
    console.error("[operational-data-mcp] Fatal error:", err);
    process.exit(1);
  }
}

runServer();
