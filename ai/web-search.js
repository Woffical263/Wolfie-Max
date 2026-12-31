const TAVILY_ENDPOINT = "https://api.tavily.com/search";

function getWebSearchQuery(prompt) {
  const text = String(prompt || "").trim();
  if (!text) return null;

  const explicitSearch = /\b(search(?:\s+the)?\s+web|web\s+search|look\s+(?:it\s+)?up|look\s+online|find\s+online|search\s+online|google)\b/i.test(text);
  const freshInfo = /\b(latest|current|today|tonight|right\s+now|this\s+week|recent|newest|breaking|news|weather|forecast|release\s+date|latest\s+version|price\s+today|live\s+score|standings)\b/i.test(text);
  if (!explicitSearch && !freshInfo) return null;

  return text
    .replace(/^\s*(?:please\s+)?(?:search(?:\s+the)?\s+web|web\s+search|look\s+(?:it\s+)?up|look\s+online|find\s+online|search\s+online|google)\s*(?:for|about)?\s*/i, "")
    .slice(0, 400) || text.slice(0, 400);
}

async function searchWeb(query) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error("TAVILY_API_KEY is not configured");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(TAVILY_ENDPOINT, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: String(query).slice(0, 400),
        search_depth: "basic",
        topic: /\b(news|breaking|today|latest)\b/i.test(query) ? "news" : "general",
        max_results: 5,
        include_answer: false,
        include_raw_content: false,
        safe_search: true
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("Tavily returned HTTP " + response.status);
    }
    const data = await response.json();
    const results = Array.isArray(data.results) ? data.results
      .filter(item => typeof item.title === "string" && typeof item.url === "string" &&
        /^https?:\/\//i.test(item.url) && typeof item.content === "string")
      .slice(0, 5)
      .map(item => ({
        title: item.title.slice(0, 180),
        url: item.url,
        content: item.content.slice(0, 900)
      })) : [];
    return { query: String(query), results };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { getWebSearchQuery, searchWeb };
