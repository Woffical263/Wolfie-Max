const { getProviderConfig } = require("./providers");

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

function isRetryable(error) {
  return error.retryable === true ||
    (Number.isInteger(error.status) && RETRYABLE_STATUS.has(error.status));
}

async function requestProvider(provider, messages) {
  if (!provider.apiKey || !provider.url) {
    throw new Error("Provider is not configured");
  }

  const headers = {
    "Authorization": `Bearer ${provider.apiKey}`,
    "Content-Type": "application/json"
  };

  if (provider.name === "openrouter") {
    if (process.env.OPENROUTER_SITE_URL) {
      headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL;
    }
    headers["X-Title"] = process.env.OPENROUTER_APP_NAME || "Wolfie Max";
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(provider.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: 0.7,
        max_tokens: 700
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 400);
      } catch {}
      const error = new Error(`${provider.name} returned HTTP ${response.status}${detail ? ": " + detail : ""}`);
      error.status = response.status;
      error.retryable = RETRYABLE_STATUS.has(response.status);
      throw error;
    }

    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      throw new Error(`${provider.name} returned an empty response`);
    }

    return { text: answer.trim(), provider: provider.name };
  } finally {
    clearTimeout(timeout);
  }
}

async function askAI(messages) {
  const errors = [];

  for (const provider of getProviderConfig()) {
    if (!provider.apiKey || !provider.url) continue;

    try {
      return await requestProvider(provider, messages);
    } catch (error) {
      errors.push(`${provider.name}: ${error.message}`);
      if (!isRetryable(error)) {
        // Authentication, invalid model, and other permanent errors should
        // not be retried against the same provider.
        continue;
      }
    }
  }

  const error = new Error("All configured AI providers are currently unavailable.");
  error.providerErrors = errors;
  throw error;
}

module.exports = { askAI };
