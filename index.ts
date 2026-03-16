import { search, searchNews, SafeSearchType } from "duck-duck-scrape";

export default function register(api) {
  api.registerTool(createDuckDuckGoSearchTool(api));
}

function createDuckDuckGoSearchTool(api) {
  return {
    name: "duckduckgo_search",
    label: "DuckDuckGo Search",
    description:
      "Search DuckDuckGo using Instant Answer plus web/news result fallbacks. Best for quick answers, topic lookups, and current headlines.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: {
          type: "string",
          description: "Search query to send to DuckDuckGo."
        },
        maxRelated: {
          type: "number",
          description: "Maximum number of result links to return."
        },
        includeAbstract: {
          type: "boolean",
          description: "Whether to include abstract/definition/answer text in the summary."
        },
        mode: {
          type: "string",
          enum: ["auto", "instant", "web", "news"],
          description:
            "Search mode. auto uses news for time-sensitive queries, then instant answer, then web search."
        }
      },
      required: ["query"]
    },
    async execute(_id, params) {
      const rawQuery = typeof params.query === "string" ? params.query.trim() : "";
      if (!rawQuery) {
        throw new Error("query is required");
      }

      const pluginConfig = isRecord(api.pluginConfig) ? api.pluginConfig : {};
      const timeoutMs = normalizeTimeout(pluginConfig.timeoutMs);
      const maxRelated = clampNumber(params.maxRelated, 5, 1, 10);
      const includeAbstract = typeof params.includeAbstract === "boolean" ? params.includeAbstract : true;
      const mode = normalizeMode(params.mode);
      const userAgent =
        typeof pluginConfig.userAgent === "string" && pluginConfig.userAgent.trim()
          ? pluginConfig.userAgent.trim()
          : "OpenClaw-DuckDuckGo-Search/0.1";
      const locale =
        typeof pluginConfig.locale === "string" && pluginConfig.locale.trim()
          ? pluginConfig.locale.trim()
          : "en-us";
      const needleOptions = {
        headers: {
          "user-agent": userAgent
        },
        open_timeout: timeoutMs,
        response_timeout: timeoutMs,
        read_timeout: timeoutMs
      };

      try {
        const normalized = await runSearch({
          query: rawQuery,
          mode,
          locale,
          maxRelated,
          includeAbstract,
          timeoutMs,
          needleOptions
        });
        return {
          content: [{ type: "text", text: renderSummary(normalized) }],
          details: normalized
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`DuckDuckGo search failed: ${message}`);
      }
    }
  };
}

async function runSearch({ query, mode, locale, maxRelated, includeAbstract, needleOptions }) {
  if (mode === "news") {
    return await runNewsSearch(query, locale, maxRelated, needleOptions);
  }

  if (mode === "web") {
    return await runWebSearch(query, locale, maxRelated, needleOptions);
  }

  if (mode === "instant") {
    return await runInstantAnswer(query, maxRelated, includeAbstract, needleOptions);
  }

  if (looksLikeNewsQuery(query)) {
    const news = await runNewsSearch(query, locale, maxRelated, needleOptions);
    if (!news.empty) {
      return news;
    }
  }

  const instant = await runInstantAnswer(query, maxRelated, includeAbstract, needleOptions);
  if (!instant.empty) {
    return instant;
  }

  const webResults = await runWebSearch(query, locale, maxRelated, needleOptions);
  if (!webResults.empty) {
    return webResults;
  }

  if (!looksLikeNewsQuery(query)) {
    const news = await runNewsSearch(query, locale, maxRelated, needleOptions);
    if (!news.empty) {
      return news;
    }
  }

  return {
    source: "duckduckgo-web-search",
    mode: "web",
    query,
    empty: true,
    results: [],
    relatedTopics: []
  };
}

async function runInstantAnswer(query, maxRelated, includeAbstract, _needleOptions) {
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_redirect", "1");
  url.searchParams.set("no_html", "1");
  url.searchParams.set("skip_disambig", "0");

  const response = await fetch(url, {
    headers: {
      accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo Instant Answer returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (!isRecord(payload)) {
    throw new Error("DuckDuckGo Instant Answer returned a non-object payload");
  }

  const normalized = normalizeInstantPayload(payload, query, maxRelated, includeAbstract);
  return normalized;
}

async function runWebSearch(query, locale, maxResults, needleOptions) {
  const payload = await search(
    query,
    {
      locale,
      safeSearch: SafeSearchType.MODERATE
    },
    needleOptions
  );
  const results = Array.isArray(payload.results)
    ? payload.results.slice(0, maxResults).map((item) => ({
        title: cleanText(item.title),
        snippet: cleanText(item.description || item.rawDescription),
        url: item.url,
        hostname: item.hostname
      }))
    : [];
  const relatedTopics = Array.isArray(payload.related)
    ? payload.related.slice(0, maxResults).map((item) => ({
        text: cleanText(item.text),
        url: ""
      }))
    : [];

  return {
    source: "duckduckgo-web-search",
    mode: "web",
    query,
    empty: results.length === 0 && relatedTopics.length === 0,
    results,
    relatedTopics
  };
}

async function runNewsSearch(query, locale, maxResults, needleOptions) {
  const payload = await searchNews(
    query,
    {
      locale,
      safeSearch: SafeSearchType.MODERATE
    },
    needleOptions
  );
  const results = Array.isArray(payload.results)
    ? payload.results.slice(0, maxResults).map((item) => ({
        title: cleanText(item.title),
        snippet: cleanText(item.excerpt),
        url: item.url,
        source: cleanText(item.syndicate),
        relativeTime: cleanText(item.relativeTime),
        date: Number.isFinite(item.date) ? item.date : null
      }))
    : [];

  return {
    source: "duckduckgo-news-search",
    mode: "news",
    query,
    empty: results.length === 0,
    results,
    relatedTopics: []
  };
}

function normalizeMode(value) {
  return value === "instant" || value === "web" || value === "news" ? value : "auto";
}

function normalizeTimeout(value) {
  return clampNumber(value, 10000, 1000, 60000);
}

function looksLikeNewsQuery(query) {
  return /\b(latest|today|news|breaking|headline|headlines|live|update|updates|current)\b/i.test(query);
}

function cleanText(value) {
  return readString(value)
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, "\"")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function clampNumber(value, fallback, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizeInstantPayload(payload, query, maxRelated, includeAbstract) {
  const relatedTopics = flattenRelatedTopics(payload.RelatedTopics).slice(0, maxRelated);
  const results = normalizeList(payload.Results).slice(0, maxRelated);
  const abstract = readString(payload.Abstract);
  const answer = readString(payload.Answer);
  const definition = readString(payload.Definition);
  const heading = readString(payload.Heading);

  return {
    source: "duckduckgo-instant-answer",
    mode: "instant",
    query,
    empty:
      !heading &&
      !abstract &&
      !answer &&
      !definition &&
      results.length === 0 &&
      relatedTopics.length === 0,
    heading,
    abstract: includeAbstract ? abstract : "",
    abstractSource: readString(payload.AbstractSource),
    abstractUrl: readString(payload.AbstractURL),
    answer: includeAbstract ? answer : "",
    answerType: readString(payload.AnswerType),
    definition: includeAbstract ? definition : "",
    definitionSource: readString(payload.DefinitionSource),
    definitionUrl: readString(payload.DefinitionURL),
    results,
    relatedTopics,
    meta: {
      entity: readString(payload.Entity),
      type: readString(payload.Type)
    }
  };
}

function flattenRelatedTopics(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const items = [];
  for (const entry of value) {
    if (!isRecord(entry)) {
      continue;
    }
    if (Array.isArray(entry.Topics)) {
      items.push(...flattenRelatedTopics(entry.Topics));
      continue;
    }
    const normalized = normalizeEntry(entry);
    if (normalized) {
      items.push(normalized);
    }
  }
  return items;
}

function normalizeList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(normalizeEntry).filter(Boolean);
}

function normalizeEntry(entry) {
  if (!isRecord(entry)) {
    return null;
  }
  const text = cleanText(entry.Text);
  const url = readString(entry.FirstURL);
  if (!text && !url) {
    return null;
  }
  return {
    text,
    url
  };
}

function renderSummary(data) {
  const lines = [`DuckDuckGo ${data.mode || "search"} results for: ${data.query}`];
  if (data.empty) {
    lines.push("No search results were returned.");
    return lines.join("\n");
  }

  if (data.heading) {
    lines.push(`Heading: ${data.heading}`);
  }
  if (data.abstract) {
    lines.push(`Abstract: ${data.abstract}`);
    if (data.abstractUrl) {
      lines.push(`Abstract URL: ${data.abstractUrl}`);
    }
  }
  if (data.answer) {
    lines.push(`Answer: ${data.answer}`);
  }
  if (data.definition) {
    lines.push(`Definition: ${data.definition}`);
    if (data.definitionUrl) {
      lines.push(`Definition URL: ${data.definitionUrl}`);
    }
  }
  if (data.results.length > 0) {
    lines.push("Results:");
    for (const item of data.results) {
      const title = item.title || item.text || item.url;
      lines.push(`- ${title}`);
      if (item.relativeTime || item.source) {
        lines.push(`  ${[item.relativeTime, item.source].filter(Boolean).join(" | ")}`);
      }
      if (item.snippet) {
        lines.push(`  ${item.snippet}`);
      }
      if (item.url) {
        lines.push(`  ${item.url}`);
      }
    }
  }
  if (data.relatedTopics.length > 0) {
    lines.push("Related Topics:");
    for (const item of data.relatedTopics) {
      lines.push(`- ${item.text || item.url}`);
      if (item.url) {
        lines.push(`  ${item.url}`);
      }
    }
  }
  return lines.join("\n");
}

function readString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
