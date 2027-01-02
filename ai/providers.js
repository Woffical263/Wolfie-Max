function getProviderConfig() {
  return [
    {
      name: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL || "openai/gpt-oss-120b"
    },
    {
      name: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_API_KEY,
      model: "openrouter/free"
    },
    {
      name: "cloudflare",
      url: process.env.CLOUDFLARE_ACCOUNT_ID
        ? `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`
        : null,
      apiKey: process.env.CLOUDFLARE_API_TOKEN,
      model: process.env.CLOUDFLARE_MODEL || "@cf/openai/gpt-oss-120b"
    },
    {
      name: "zai",
      url: "https://api.z.ai/api/paas/v4/chat/completions",
      apiKey: process.env.ZAI_API_KEY,
      model: "glm-4.7-flash"
    },
    {
      name: "dlnew",
      url: "https://api.dl.new/v1/chat/completions",
      apiKey: process.env.DLNEW_API_KEY,
      model: process.env.DLNEW_MODEL || "deepseek/deepseek-v4.1-flash-1214"
    }
  ];
}

module.exports = { getProviderConfig };
