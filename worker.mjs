const modes = new Set(["elements", "ions", "mixed"]);

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/rank") {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== "POST") {
      return json({ error: "POST required" }, 405, { allow: "POST" });
    }
    const contentType = request.headers.get("content-type")?.split(";")[0].trim();
    if (contentType !== "application/json") {
      return json({ error: "JSON required" }, 415);
    }
    const result = await request.json().catch(() => null);
    if (!modes.has(result?.mode) ||
        !Number.isInteger(result.score) || result.score < 0 || result.score > 10) {
      return json({ error: "Invalid quiz result" }, 400);
    }

    const { mode, score } = result;
    try {
      const [, , ranking] = await env.DB.batch([
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS quiz_score_counts (
            mode TEXT NOT NULL,
            score INTEGER NOT NULL,
            attempts INTEGER NOT NULL,
            PRIMARY KEY (mode, score)
          )
        `),
        env.DB.prepare(`
          INSERT INTO quiz_score_counts (mode, score, attempts) VALUES (?, ?, 1)
          ON CONFLICT (mode, score) DO UPDATE SET attempts = attempts + 1
        `).bind(mode, score),
        env.DB.prepare(`
          SELECT 1 + SUM(CASE WHEN score > ? THEN attempts ELSE 0 END) AS rank,
                 SUM(attempts) AS total
          FROM quiz_score_counts WHERE mode = ?
        `).bind(score, mode),
      ]);
      return json(ranking.results[0]);
    } catch (error) {
      console.error("D1 ranking failed", error);
      return json({ error: "Ranking unavailable" }, 503);
    }
  },
};
