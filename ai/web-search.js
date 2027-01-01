const TAVILY_ENDPOINT = "https://api.tavily.com/search";
const SERPER_ENDPOINT = "https://google.serper.dev/search";

function getWebSearchQuery(prompt) {
  let text = String(prompt || "").trim();
  if (!text) return null;

  // When a member replies to Wolfie, only their new reply should drive
  // search detection. The quoted bot message may contain words like
  // "current" or "latest" that would otherwise trigger an unrelated search.
  const replyMarker = /\n\nTheir reply:\s*/i;
  if (replyMarker.test(text)) {
    text = text.split(replyMarker).pop().trim();
  }
  if (!text) return null;

  const explicitSearch = /\b(search(?:\s+the)?\s+web|web\s+search|look\s+(?:it\s+)?up|look\s+online|find\s+online|search\s+online|google)\b/i.test(text);
  const freshInfo = /\b(latest|current|today|tonight|right\s+now|this\s+week|recent|newest|breaking|news|weather|forecast|release\s+date|latest\s+version|price\s+today|live\s+score|standings)\b/i.test(text);
  const releaseQuestion = /\b(when\s+(?:did|was|is|will)\b.{0,160}\b(?:come\s+out|release(?:d)?|launch(?:ed)?|available)|when\s+did\b.{0,160}\bcome\s+out|has\b.{0,120}\b(?:come\s+out|released|launched)|is\b.{0,120}\bout\s+yet|what\s+(?:date|day)\b.{0,120}\b(?:released|release|launch|come\s+out))\b/i.test(text);
  if (!explicitSearch && !freshInfo && !releaseQuestion) return null;

  return text
    .replace(/^\s*(?:please\s+)?(?:search(?:\s+the)?\s+web|web\s+search|look\s+(?:it\s+)?up|look\s+online|find\s+online|search\s+online|google)\s*(?:for|about)?\s*/i, "")
    .slice(0, 400) || text.slice(0, 400);
}

function normalizeResults(items, source) {
  return (Array.isArray(items) ? items : [])
    .filter(item => typeof item?.title === "string" &&
      typeof (item.url || item.link) === "string" &&
      /^https?:\/\//i.test(item.url || item.link) &&
      typeof (item.content || item.snippet) === "string")
    .slice(0, 5)
    .map(item => ({
      title: item.title.slice(0, 180),
      url: (item.url || item.link),
      content: (item.content || item.snippet).slice(0, 900),
      source
    }));
}

async function fetchJson(url, options, providerName) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      const error = new Error(providerName + " returned HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function searchTavily(query) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error("TAVILY_API_KEY is not configured");
  const data = await fetchJson(TAVILY_ENDPOINT, {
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
    })
  }, "Tavily");
  return normalizeResults(data.results, "Tavily");
}

async function searchSerper(query) {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) throw new Error("SERPER_API_KEY is not configured");
  const data = await fetchJson(SERPER_ENDPOINT, {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      q: String(query).slice(0, 400),
      num: 5,
      gl: "us",
      hl: "en"
    })
  }, "Serper");
  return normalizeResults(data.organic, "Serper");
}

async function searchWikipedia(query) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: String(query).slice(0, 300),
    gsrnamespace: "0",
    gsrlimit: "5",
    prop: "extracts|info",
    exintro: "1",
    explaintext: "1",
    exchars: "1000",
    inprop: "url",
    format: "json",
    formatversion: "2"
  });
  const data = await fetchJson("https://en.wikipedia.org/w/api.php?" + params.toString(), {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "User-Agent": "WolfieMaxDiscordBot/1.0 (Wikipedia search fallback)"
    }
  }, "Wikipedia");

  const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
  return normalizeResults(
    pages.sort((a, b) => (a.index ?? 999) - (b.index ?? 999)).map(page => ({
      title: page.title,
      url: page.fullurl,
      content: page.extract
    })),
    "Wikipedia"
  );
}

async function searchWeb(query) {
  const errors = [];
  if (process.env.TAVILY_API_KEY) {
    try {
      const results = await searchTavily(query);
      if (results.length) return { query: String(query), provider: "Tavily", results };
      errors.push("Tavily returned no usable results");
    } catch (error) {
      errors.push(error.message);
      console.warn("[Wolfie Max] Tavily search failed; trying Serper backup:", error.message);
    }
  } else {
    errors.push("TAVILY_API_KEY is not configured");
  }

  if (process.env.SERPER_API_KEY) {
    try {
      const results = await searchSerper(query);
      if (results.length) return { query: String(query), provider: "Serper", results };
      errors.push("Serper returned no usable results");
    } catch (error) {
      errors.push(error.message);
      console.warn("[Wolfie Max] Serper backup search failed:", error.message);
    }
  } else {
    errors.push("SERPER_API_KEY is not configured");
  }

  try {
    const results = await searchWikipedia(query);
    if (results.length) return { query: String(query), provider: "Wikipedia", results };
    errors.push("Wikipedia returned no usable results");
  } catch (error) {
    errors.push(error.message);
    console.warn("[Wolfie Max] Wikipedia fallback search failed:", error.message);
  }

  const error = new Error("All web search providers failed: " + errors.join("; "));
  error.providerErrors = errors;
  throw error;
}

module.exports = { getWebSearchQuery, searchWeb };
