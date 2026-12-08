const fs = require("node:fs");
const path = require("node:path");

// 离线包在 browsers/darwin-<架构> 内置 Chromium；launchd 启动时没有 shell 环境变量，所以在这里指定。
const bundledBrowsers = path.join(__dirname, "browsers", `darwin-${process.arch}`);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(bundledBrowsers)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers;
}

const { chromium } = require("playwright");

const SUPPORTED_ENGINES = new Set(["bing", "baidu", "duckduckgo"]);
// 空闲超过此时长后关闭共享的 Chromium，避免常驻占用内存。
const BROWSER_IDLE_MS = 5 * 60_000;
let searchQueue = Promise.resolve();
let sharedBrowser = null;
let browserIdleTimer = null;

async function getBrowser() {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
  if (sharedBrowser?.isConnected()) return sharedBrowser;

  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-background-networking"]
  });
  browser.on("disconnected", () => {
    if (sharedBrowser === browser) sharedBrowser = null;
  });
  sharedBrowser = browser;
  return browser;
}

function scheduleBrowserIdleClose() {
  if (browserIdleTimer) clearTimeout(browserIdleTimer);
  browserIdleTimer = setTimeout(() => {
    browserIdleTimer = null;
    closeBrowser().catch(() => {});
  }, BROWSER_IDLE_MS);
  browserIdleTimer.unref?.();
}

async function closeBrowser() {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
  const browser = sharedBrowser;
  sharedBrowser = null;
  await browser?.close().catch(() => {});
}

function clampInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  const normalized = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(maximum, Math.max(minimum, normalized));
}

function normalizeText(value, maximumLength = 1200) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximumLength);
}

function normalizeResultUrl(value, engine) {
  const rawUrl = normalizeText(value, 2000);

  if (engine !== "bing") {
    return rawUrl;
  }

  try {
    const redirectUrl = new URL(rawUrl);
    const encodedTarget = redirectUrl.searchParams.get("u");

    if (encodedTarget?.startsWith("a1")) {
      const decoded = Buffer.from(encodedTarget.slice(2), "base64url").toString(
        "utf8"
      );
      if (/^https?:\/\//i.test(decoded)) {
        return decoded;
      }
    }
  } catch {
    // 无法解码时保留搜索引擎提供的原始链接。
  }

  return rawUrl;
}

function getSearchConfig(overrides = {}) {
  const requestedEngine = String(
    overrides.engine || "bing"
  )
    .trim()
    .toLowerCase();

  return {
    engine: SUPPORTED_ENGINES.has(requestedEngine)
      ? requestedEngine
      : "bing",
    timeoutMs: clampInteger(
      overrides.timeoutMs,
      30_000,
      5_000,
      120_000
    ),
    defaultTopN: clampInteger(
      overrides.defaultTopN,
      5,
      1,
      10
    ),
    fetchPages: clampInteger(
      overrides.fetchPages,
      1,
      0,
      3
    )
  };
}

function prepareBingQuery(query) {
  const terms = String(query)
    .split(/\s+/)
    .filter(Boolean);

  if (terms.some((term) => term.includes('"'))) {
    return terms.join(" ");
  }

  let bestIndex = -1;
  let bestLength = 1;

  for (const [index, term] of terms.entries()) {
    const hanLength = term.replace(/[^\p{Script=Han}]/gu, "").length;
    if (hanLength > bestLength) {
      bestIndex = index;
      bestLength = hanLength;
    }
  }

  if (bestIndex >= 0) {
    terms[bestIndex] = `"${terms[bestIndex]}"`;
  }

  return terms.join(" ");
}

function getChineseAnchor(query) {
  for (const term of String(query).split(/\s+/)) {
    const normalized = term
      .replace(/["“”]/g, "")
      .replace(/[^\p{Script=Han}a-zA-Z0-9_-]/gu, "");
    if (normalized.replace(/[^\p{Script=Han}]/gu, "").length >= 2) {
      return normalized;
    }
  }
  return "";
}

function simplifyBingQuery(query) {
  const freshnessTerms = new Set([
    "最新",
    "新闻",
    "资讯",
    "现在",
    "当前",
    "今日",
    "今天",
    "近期",
    "实时"
  ]);
  const terms = String(query)
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(
      (term) =>
        term &&
        !freshnessTerms.has(term.replace(/["“”]/g, "")) &&
        !/^\d{4}(?:[-/.]\d{1,2}){0,2}$/.test(term)
    );

  return terms.slice(0, 2).join(" ");
}

function resultsContainAnchor(results, anchor) {
  if (!anchor) return true;

  return results.some((result) =>
    `${result.title}\n${result.snippet}`
      .toLowerCase()
      .includes(anchor.toLowerCase())
  );
}

function buildSearchTarget(engine, query, source) {
  let effectiveQuery = query;

  if (engine === "bing") {
    effectiveQuery = prepareBingQuery(effectiveQuery);
  }

  const encodedQuery = encodeURIComponent(effectiveQuery);

  if (engine === "baidu") {
    return {
      url: `https://www.baidu.com/s?wd=${encodedQuery}`,
      resultSelector: ".result, .c-container",
      titleSelector: "h3 a",
      snippetSelector:
        ".c-abstract, .content-right_8Zs40, .c-span-last, [class*='content-right']"
    };
  }

  if (engine === "duckduckgo") {
    return {
      url: `https://html.duckduckgo.com/html/?q=${encodedQuery}`,
      resultSelector: ".result",
      titleSelector: ".result__a",
      snippetSelector: ".result__snippet"
    };
  }

  return {
    url: `https://www.bing.com/search?q=${encodedQuery}`,
    resultSelector: "li.b_algo",
    titleSelector: "h2 a",
    snippetSelector: ".b_caption p, .b_snippet, p"
  };
}

async function collectResults(page, target, topN, engine) {
  const items = page.locator(target.resultSelector);
  const count = Math.min(await items.count(), topN * 3);
  const results = [];

  for (let index = 0; index < count && results.length < topN; index += 1) {
    const item = items.nth(index);
    const link = item.locator(target.titleSelector).first();
    const title = normalizeText(await link.textContent().catch(() => ""), 300);
    const url = normalizeResultUrl(
      await link.getAttribute("href").catch(() => ""),
      engine
    );
    const snippet = normalizeText(
      await item
        .locator(target.snippetSelector)
        .first()
        .textContent()
        .catch(() => "")
    );

    if (!title || !/^https?:\/\//i.test(url)) {
      continue;
    }

    results.push({ title, url, snippet });
  }

  return results;
}

async function enrichResultPages(context, results, config) {
  const targets = results.slice(0, config.fetchPages);

  await Promise.all(
    targets.map(async (result) => {
      const page = await context.newPage();
      page.setDefaultNavigationTimeout(config.timeoutMs);
      await page.route("**/*", async (route) => {
        const resourceType = route.request().resourceType();
        if (["image", "media", "font"].includes(resourceType)) {
          await route.abort();
        } else {
          await route.continue();
        }
      });

      try {
        await page.goto(result.url, {
          waitUntil: "domcontentloaded",
          timeout: config.timeoutMs
        });
        await page.waitForTimeout(2500);
        const content = normalizeText(
          await page.locator("body").innerText().catch(() => ""),
          6000
        );
        if (content) {
          result.page_title = normalizeText(await page.title().catch(() => ""), 300);
          result.content = content;
        }
      } catch (error) {
        result.fetch_error = normalizeText(error.message, 500);
      } finally {
        await page.close().catch(() => {});
      }
    })
  );
}

async function runSearch({ query, topn, max_results, source } = {}, overrides = {}) {
  const normalizedQuery = normalizeText(query, 500);

  if (!normalizedQuery) {
    throw new Error("浏览器搜索缺少 query 参数");
  }

  const config = getSearchConfig(overrides);
  const topN = clampInteger(
    topn ?? max_results,
    config.defaultTopN,
    1,
    10
  );
  let target = buildSearchTarget(
    config.engine,
    normalizedQuery,
    normalizeText(source, 30)
  );
  let context;

  try {
    const browser = await getBrowser();
    context = await browser.newContext({ locale: "zh-CN" });
    const page = await context.newPage();
    page.setDefaultTimeout(config.timeoutMs);
    page.setDefaultNavigationTimeout(config.timeoutMs);

    await page.goto(target.url, {
      waitUntil: "domcontentloaded",
      timeout: config.timeoutMs
    });
    await page
      .locator(target.resultSelector)
      .first()
      .waitFor({ state: "attached", timeout: config.timeoutMs });

    let results = await collectResults(page, target, topN, config.engine);
    let effectiveQuery = normalizedQuery;

    if (config.engine === "bing") {
      const anchor = getChineseAnchor(normalizedQuery);
      const simplifiedQuery = simplifyBingQuery(normalizedQuery);

      if (
        !resultsContainAnchor(results, anchor) &&
        simplifiedQuery &&
        simplifiedQuery !== normalizedQuery
      ) {
        effectiveQuery = simplifiedQuery;
        target = buildSearchTarget(config.engine, simplifiedQuery, source);
        await page.goto(target.url, {
          waitUntil: "domcontentloaded",
          timeout: config.timeoutMs
        });
        await page
          .locator(target.resultSelector)
          .first()
          .waitFor({ state: "attached", timeout: config.timeoutMs });
        results = await collectResults(page, target, topN, config.engine);
      }
    }

    if (!results.length) {
      throw new Error(
        `搜索页面未解析到结果（engine=${config.engine}，title=${normalizeText(
          await page.title().catch(() => ""),
          200
        )}）`
      );
    }

    if (config.fetchPages > 0) {
      await enrichResultPages(context, results, config);
    }

    return {
      query: normalizedQuery,
      source: normalizeText(source, 30) || "web",
      engine: config.engine,
      effective_query: effectiveQuery,
      searched_at: new Date().toISOString(),
      results
    };
  } finally {
    await context?.close().catch(() => {});
    scheduleBrowserIdleClose();
  }
}

function searchWeb(args, overrides) {
  const task = searchQueue
    .catch(() => {})
    .then(() => runSearch(args, overrides));

  searchQueue = task.catch(() => {});
  return task;
}

module.exports = {
  buildSearchTarget,
  closeBrowser,
  getSearchConfig,
  searchWeb
};
