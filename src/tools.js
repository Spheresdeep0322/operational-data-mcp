/**
 * Tool implementations for operational-data-mcp.
 *
 * Each tool takes a query against the in-memory dataset and returns
 * a structured text response so Claude can reason about it.
 */

function inRange(ts, start, end) {
  const t = new Date(ts).getTime();
  if (start && t < new Date(start).getTime()) return false;
  if (end && t > new Date(end).getTime()) return false;
  return true;
}

function asText(payload) {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function mean(xs) {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function stddev(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const sq = xs.map((x) => (x - m) ** 2);
  return Math.sqrt(mean(sq));
}

export function registerTools(server, dataset, z) {
  // --- list_assets ---------------------------------------------------------
  server.registerTool(
    "list_assets",
    {
      title: "List Assets",
      description:
        "List all machines / production lines in the operational dataset, with their metadata (type, line, target throughput).",
      inputSchema: {},
    },
    async () => asText(dataset.assets),
  );

  // --- query_production ---------------------------------------------------
  server.registerTool(
    "query_production",
    {
      title: "Query Production Counts",
      description:
        "Return hourly production counts, optionally filtered by asset id and/or time range. Time range is ISO 8601 timestamps.",
      inputSchema: {
        asset_id: z
          .string()
          .optional()
          .describe("Asset id to filter on, e.g. 'LINE-A-FILLER'"),
        start: z.string().optional().describe("ISO timestamp lower bound"),
        end: z.string().optional().describe("ISO timestamp upper bound"),
        limit: z
          .number()
          .int()
          .positive()
          .max(1000)
          .optional()
          .describe("Max number of rows to return"),
      },
    },
    async ({ asset_id, start, end, limit }) => {
      let rows = dataset.production.filter((r) => inRange(r.timestamp, start, end));
      if (asset_id) rows = rows.filter((r) => r.asset_id === asset_id);
      if (limit) rows = rows.slice(0, limit);
      return asText({
        count: rows.length,
        rows,
      });
    },
  );

  // --- query_downtime ----------------------------------------------------
  server.registerTool(
    "query_downtime",
    {
      title: "Query Downtime Events",
      description:
        "Return downtime events, optionally filtered by asset id, time range, or cause code.",
      inputSchema: {
        asset_id: z.string().optional(),
        cause_code: z
          .string()
          .optional()
          .describe("Filter by downtime cause code, e.g. 'JAM', 'CHANGEOVER'"),
        start: z.string().optional(),
        end: z.string().optional(),
        limit: z.number().int().positive().max(1000).optional(),
      },
    },
    async ({ asset_id, cause_code, start, end, limit }) => {
      let rows = dataset.downtime.filter((r) => inRange(r.start, start, end));
      if (asset_id) rows = rows.filter((r) => r.asset_id === asset_id);
      if (cause_code) rows = rows.filter((r) => r.cause_code === cause_code);
      if (limit) rows = rows.slice(0, limit);
      return asText({
        count: rows.length,
        rows,
      });
    },
  );

  // --- summarize_throughput ----------------------------------------------
  server.registerTool(
    "summarize_throughput",
    {
      title: "Summarize Throughput",
      description:
        "Roll up production counts vs. target throughput per asset. Returns total produced, target, attainment ratio, and downtime minutes per asset over the (optionally bounded) time window.",
      inputSchema: {
        start: z.string().optional(),
        end: z.string().optional(),
      },
    },
    async ({ start, end }) => {
      const prodRows = dataset.production.filter((r) => inRange(r.timestamp, start, end));
      const downRows = dataset.downtime.filter((r) => inRange(r.start, start, end));

      const summary = dataset.assets.map((a) => {
        const myProd = prodRows.filter((p) => p.asset_id === a.id);
        const totalProduced = myProd.reduce((s, r) => s + r.count, 0);
        const hours = myProd.length;
        const target = (a.target_per_hour || 0) * hours;
        const downtime = downRows
          .filter((d) => d.asset_id === a.id)
          .reduce((s, r) => s + r.minutes, 0);
        return {
          asset_id: a.id,
          asset_name: a.name,
          hours_in_window: hours,
          total_produced: totalProduced,
          target_produced: target,
          attainment_pct: target ? Math.round((totalProduced / target) * 1000) / 10 : null,
          downtime_minutes: downtime,
        };
      });

      return asText({
        window: { start: start || null, end: end || null },
        per_asset: summary,
      });
    },
  );

  // --- find_anomalies ----------------------------------------------------
  server.registerTool(
    "find_anomalies",
    {
      title: "Find Anomalies",
      description:
        "Run simple z-score anomaly detection on production counts. Returns timestamps where an asset's hourly count is more than `threshold` standard deviations away from its mean.",
      inputSchema: {
        asset_id: z
          .string()
          .optional()
          .describe("Limit to one asset; otherwise checks all assets"),
        threshold: z
          .number()
          .positive()
          .optional()
          .describe("Z-score threshold (default 2.0)"),
      },
    },
    async ({ asset_id, threshold }) => {
      const t = threshold ?? 2.0;
      const targets = asset_id
        ? dataset.assets.filter((a) => a.id === asset_id)
        : dataset.assets;

      const flagged = [];
      for (const a of targets) {
        const rows = dataset.production.filter((r) => r.asset_id === a.id);
        const counts = rows.map((r) => r.count);
        const m = mean(counts);
        const s = stddev(counts);
        if (s === 0) continue;
        for (const r of rows) {
          const z = (r.count - m) / s;
          if (Math.abs(z) >= t) {
            flagged.push({
              asset_id: a.id,
              asset_name: a.name,
              timestamp: r.timestamp,
              count: r.count,
              mean: Math.round(m * 10) / 10,
              stddev: Math.round(s * 10) / 10,
              z_score: Math.round(z * 100) / 100,
              direction: z > 0 ? "high" : "low",
            });
          }
        }
      }

      return asText({
        threshold: t,
        flagged_count: flagged.length,
        flagged,
      });
    },
  );
}
