import fs from "node:fs";
import path from "node:path";
import type { Browser } from "puppeteer-core";
import type {
	FriendAuditCheckStatus,
	FriendAuditDecision,
	FriendAuditRecord,
	FriendLink,
	FriendsAuditData,
} from "../src/types/friendsConfig";

// ---------- 配置常量 ----------
const AUDIT_FILE = path.resolve("src/constants/friends-audit.json");
const TIMEOUT_MS = 10_000; // 提升至 10 秒，包容国内慢速个人小主机、DDNS 与冷启动 API
const BROWSER_RENDER_TIMEOUT_MS = 15_000; // 无头浏览器动态渲染兜底超时
const MAX_CONCURRENCY = 6; // 并发探测数
const MAX_SCRIPT_PROBES = 8; // 最多探测前 8 个同源前端脚本 Bundle
const MAX_SCRIPT_BYTES = 1.5 * 1024 * 1024; // 跳过超过 1.5MB 的超大 vendor 包

// 匹配本站的核心关键词（包含站名、网址及各种常用称谓）
export const DEFAULT_KEYWORDS: string[] = [
	"lengxiqwq.com",
	"冷汐的杂货铺",
	"冷曦的小窝",
	"lengxiqwq",
	"lengxi",
	"冷汐",
	"冷曦",
];

// 检查是否为私有、环回或云元数据地址（防 SSRF）
export function isPrivateOrLocalHost(hostname: string): boolean {
	const lower = hostname.toLowerCase().trim();
	if (
		lower === "localhost" ||
		lower.endsWith(".local") ||
		lower.endsWith(".internal") ||
		lower.endsWith(".localdomain")
	) {
		return true;
	}
	// 匹配私有 IPv4 段与环回地址 (127.*, 10.*, 192.168.*, 169.254.*, 0.*)
	if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(lower)) return true;
	// 172.16.0.0/12 (172.16.0.0 - 172.31.255.255)
	if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(lower)) return true;
	// 匹配 IPv6 环回与链路本地 (::1, fe80::, fc00::, fd00::)
	if (
		lower === "::1" ||
		lower === "[::1]" ||
		lower.startsWith("fe80:") ||
		lower.startsWith("[fe80:") ||
		lower.startsWith("fc00:") ||
		lower.startsWith("[fc00:") ||
		lower.startsWith("fd00:") ||
		lower.startsWith("[fd00:")
	) {
		return true;
	}
	return false;
}

// 深度模拟桌面现代 Chrome 133 浏览器完整请求头（包含 Client Hints 与 Fetch Metadata），最大程度避免被 WAF 误杀拦截
const BROWSER_HEADERS = {
	"User-Agent":
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
	"Accept-Language": "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7",
	Accept:
		"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
	"sec-ch-ua":
		'"Not(A:Brand";v="99", "Google Chrome";v="133", "Chromium";v="133"',
	"sec-ch-ua-mobile": "?0",
	"sec-ch-ua-platform": '"Windows"',
	"Sec-Fetch-Dest": "document",
	"Sec-Fetch-Mode": "navigate",
	"Sec-Fetch-Site": "none",
	"Sec-Fetch-User": "?1",
	"Upgrade-Insecure-Requests": "1",
	Priority: "u=0, i",
	"Cache-Control": "max-age=0",
};

// 精准识别 Cloudflare 5 秒盾与人机验证挑战页面（排查误报，绝不误杀正常长网页）
function checkIsWafChallenge(html: string): boolean {
	// 真正的反爬验证页面体积极小（通常 < 35KB），数百 KB 的正常博客正文绝不属于拦截页
	if (html.length > 35000) return false;
	const lower = html.toLowerCase();
	return (
		lower.includes("<title>just a moment...</title>") ||
		lower.includes("<title>attention required! | cloudflare</title>") ||
		lower.includes("<title>security check</title>") ||
		lower.includes("cf-browser-verification") ||
		lower.includes('id="challenge-running"') ||
		lower.includes('id="challenge-form"') ||
		lower.includes('class="cf-error-overview"') ||
		(html.length < 500 &&
			(lower.includes("cloudflare") || lower.includes("captcha")))
	);
}

// 剥离 HTML 中常见干扰区域（如评论区、留言板、申请表单），防止评论留言或表单草稿误判为正向友链
function pruneHtmlNoise(html: string): string {
	return html
		.replace(
			/<(?:div|section|aside)[^>]+(?:id|class)=["'][^"']*(?:waline|twikoo|vcomments?|comments?|comment-list|artalk|disqus_thread|giscus|gitalk|liuyan)[^"']*["'][^>]*>[\s\S]*?<\/(?:div|section|aside)>/gi,
			"",
		)
		.replace(/<form[^>]*>[\s\S]*?<\/form>/gi, "")
		.replace(/<textarea[^>]*>[\s\S]*?<\/textarea>/gi, "");
}

// 通用友链实体审核与生命周期校验器（通用型判定：过滤待审核申请、被拒绝、已封禁、草稿或隐藏的数据）
function isApprovedFriendItem(
	item: Record<string, unknown> | null | undefined,
): boolean {
	if (!item || typeof item !== "object") return true;

	// 1. 显式隐藏与可见性布尔标记（涵盖主流 CMS 命名习惯）
	if (
		item.hide === true ||
		item.hidden === true ||
		item.visible === false ||
		item.is_visible === false ||
		item.enabled === false ||
		item.is_enabled === false ||
		item.active === false ||
		item.is_active === false ||
		item.published === false ||
		item.is_published === false ||
		item.approved === false ||
		item.is_approved === false ||
		item.deleted === true ||
		item.is_deleted === true ||
		item.trash === true
	) {
		return false;
	}

	// 2. 状态枚举（包含 Mix Space、Halo、WordPress、Typecho、Ghost 等系统的 state / status）
	const stateVal =
		item.state ??
		item.status ??
		item.audit ??
		item.audit_status ??
		item.auditStatus;

	if (typeof stateVal === "number") {
		// Mix Space 规范: 0 = Pass(通过), 1 = Audit(待审核申请), 2 = Outdate, 3 = Banned, 4 = Reject
		// 当对象包含 Mix Space 特征 (如包含 type 属性且为数字)
		if ("type" in item && typeof item.type === "number") {
			if (stateVal !== 0) return false;
		}
		// 通用负数状态码通常表示禁用或草稿
		if (stateVal < 0) return false;
	}

	if (typeof stateVal === "string") {
		const lower = stateVal.toLowerCase().trim();
		// 通用未生效/待审核/已拒绝/封禁/草稿关键字正则（任何博客系统通用适用）
		if (
			/^(pending|audit|review|unapproved|wait|waiting|applied|applying|rejected?|refused|banned|draft|trash|inactive|deleted|disabled|hidden|hide)$/i.test(
				lower,
			)
		) {
			return false;
		}
	}

	return true;
}

// 排除明显不是正式友链列表的接口路径（防止误扫评论区、申请表、鉴权或写接口）
export function isNonFriendListEndpoint(urlOrPath: string): boolean {
	return /(?:^|\/)(?:comments?|replies|apply|submit|audit|pending|review|auth|login|logout|register|captcha|upload|rss|atom|feed|sitemap|search|stats|views|likes?|reactions?|messages?|guestbook)(?:[/?#]|$)/i.test(
		urlOrPath,
	);
}

// 从 HTML 或前端 JS Bundle 源码中自动嗅探 API 基址与动态友链端点
export function extractDynamicApiCandidatesFromCode(
	code: string,
	pageUrl: string,
): string[] {
	let parsedPage: URL;
	try {
		parsedPage = new URL(pageUrl);
	} catch {
		return [];
	}

	const apiBases = new Set<string>();
	const directEndpoints = new Set<string>();
	const relativeFriendPaths = new Set<string>();

	const tryResolveSafeUrl = (raw: string): string | null => {
		const cleaned = raw.replace(/\\+$/, "").trim();
		if (!cleaned || cleaned.includes("${") || /\s/.test(cleaned)) return null;
		try {
			const resolved = new URL(cleaned, parsedPage).href;
			const u = new URL(resolved);
			if (u.protocol !== "http:" && u.protocol !== "https:") return null;
			if (isPrivateOrLocalHost(u.hostname)) return null;
			if (isNonFriendListEndpoint(u.pathname + u.search)) return null;
			return resolved;
		} catch {
			return null;
		}
	};

	// 1. 提取 API 基址（例如 "/api/v1"、"/api/v2"、"/api"、"https://api.xxx.com/api/v1"）
	const apiBaseRegex =
		/["'`]((?:https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?)?\/api(?:\/v\d+)?)(?:\/[^"'`\s\\<>]*)?["'`]/gi;
	for (const match of code.matchAll(apiBaseRegex)) {
		const base = match[1]?.replace(/\/+$/, "");
		if (!base) continue;
		const resolvedBase = tryResolveSafeUrl(base);
		if (resolvedBase) {
			apiBases.add(resolvedBase.replace(/\/+$/, ""));
		}
	}

	// 2. 提取显式的友链 API 完整/相对路径（包含 /api/... 或 *.json）
	const directApiRegex =
		/["'`]((?:https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?)?(?:\/api(?:\/v\d+)?\/[^"'`\s\\<>$]*(?:friend|link|youlian|blogroll)[^"'`\s\\<>$]*|(?:\/[^"'`\s\\<>$]*)?(?:friends?|links?|friend[-_]?links?|youlian)[^"'`\s\\<>$]*\.json))["'`]/gi;
	for (const match of code.matchAll(directApiRegex)) {
		const candidate = match[1];
		if (!candidate) continue;
		const resolved = tryResolveSafeUrl(candidate);
		if (resolved) {
			directEndpoints.add(resolved);
		}
	}

	// 3. 提取客户端请求封装里的相对友链路由（例如 api.get("/friends")、fetch("/friend-links")）
	const relFriendCallRegex =
		/(?:\.(?:get|request)|fetch|axios|url\s*:)\s*\(?\s*["'`](\/(?:friends?|links?|friend[-_]?links?|youlian)(?:\/(?:all|list|public))?(?:\?[^"'`\s\\<>$]*)?)["'`]/gi;
	for (const match of code.matchAll(relFriendCallRegex)) {
		const relPath = match[1]?.trim();
		if (relPath && !isNonFriendListEndpoint(relPath)) {
			relativeFriendPaths.add(relPath);
		}
	}

	const ordered = new Set<string>();
	for (const ep of directEndpoints) {
		ordered.add(ep);
	}

	// 将提取到的 API 基址与相对友链路由组合（例如 "/api/v1" + "/friends" -> "/api/v1/friends"）
	for (const base of apiBases) {
		for (const relPath of relativeFriendPaths) {
			const combined = tryResolveSafeUrl(`${base}${relPath}`);
			if (combined) ordered.add(combined);
		}
		for (const suffix of [
			"/friends",
			"/links",
			"/friend-links",
			"/friend-link",
			"/links/all",
			"/friends/all",
			"/links?state=0",
		]) {
			const combined = tryResolveSafeUrl(`${base}${suffix}`);
			if (combined) ordered.add(combined);
		}
	}

	return Array.from(ordered);
}

const NON_FRIEND_CONTAINER_KEYS = new Set([
	"comments",
	"comment",
	"pending",
	"audit",
	"audits",
	"rejected",
	"banned",
	"trash",
	"drafts",
	"my_info",
	"myinfo",
	"self",
	"site_info",
	"siteinfo",
	"meta",
	"pagination",
]);

const FRIEND_LIST_CONTAINER_KEYS = [
	"items",
	"data",
	"links",
	"friends",
	"list",
	"records",
	"rows",
	"results",
	"result",
	"groups",
	"categories",
	"collections",
	"children",
];

// 智能递归解包常见后端/CMS 的友链 JSON 列表结构（支持 items/list/records/data.items/分类分组嵌套数组）
export function extractFriendItemsFromJson(
	json: unknown,
	depth = 0,
): Record<string, unknown>[] | null {
	if (depth > 3 || json === null || json === undefined) return null;

	if (Array.isArray(json)) {
		const flattened: Record<string, unknown>[] = [];
		for (const entry of json) {
			if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
			const record = entry as Record<string, unknown>;
			// 识别分组型友链列表（如 [{ group: "大佬", links: [...] }] 或 [{ name: "技术", items: [...] }]）
			let extractedGroup = false;
			for (const nestedKey of [
				"items",
				"links",
				"friends",
				"list",
				"children",
			]) {
				if (Array.isArray(record[nestedKey])) {
					const nestedItems = extractFriendItemsFromJson(
						record[nestedKey],
						depth + 1,
					);
					if (nestedItems) {
						flattened.push(...nestedItems);
						extractedGroup = true;
					}
				}
			}
			if (!extractedGroup) {
				flattened.push(record);
			}
		}
		return flattened;
	}

	if (typeof json === "object") {
		const obj = json as Record<string, unknown>;
		for (const key of FRIEND_LIST_CONTAINER_KEYS) {
			if (!(key in obj)) continue;
			const val = obj[key];
			if (val === null || val === undefined) continue;
			const extracted = extractFriendItemsFromJson(val, depth + 1);
			if (extracted !== null) {
				return extracted;
			}
		}
	}

	return null;
}

// 针对 JSON 载荷执行审核状态过滤与关键词匹配（列表型 JSON 严格过滤待审核/隐藏/自身卡片）
export function matchKeywordsInJsonPayload(
	payloadText: string,
	keywords: string[],
): string | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(payloadText);
	} catch {
		return matchKeywordsInContent(payloadText, keywords);
	}

	const items = extractFriendItemsFromJson(parsed);
	if (items !== null) {
		for (const item of items) {
			if (!isApprovedFriendItem(item)) continue;
			if (item.is_me === true || item.isSelf === true) continue;
			const matched = matchKeywordsInContent(JSON.stringify(item), keywords);
			if (matched) return matched;
		}
		return undefined;
	}

	// 非标准列表型 JSON：过滤掉明显的评论/待审核容器键后再匹配
	if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
		const safeEntries: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
			if (NON_FRIEND_CONTAINER_KEYS.has(k.toLowerCase())) continue;
			safeEntries[k] = v;
		}
		return matchKeywordsInContent(JSON.stringify(safeEntries), keywords);
	}

	return matchKeywordsInContent(payloadText, keywords);
}

// ---------- 无头浏览器动态渲染兜底（懒加载、支持批量复用与严格防 SSRF） ----------
let sharedBrowser: Browser | null = null;
let sharedBrowserPromise: Promise<Browser | null> | null = null;
let sharedBrowserSessionDepth = 0;

export function findBrowserExecutable(): string | null {
	const candidates = [
		process.env.CHROME_PATH,
		process.env.PUPPETEER_EXECUTABLE_PATH,
		"/usr/bin/google-chrome",
		"/usr/bin/google-chrome-stable",
		"/usr/bin/chromium",
		"/usr/bin/chromium-browser",
		"/snap/bin/chromium",
		"C:/Program Files/Google/Chrome/Application/chrome.exe",
		"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
		"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
		"C:/Program Files/Microsoft/Edge/Application/msedge.exe",
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
	].filter((p): p is string => Boolean(p?.trim()));

	for (const candidate of candidates) {
		try {
			if (fs.existsSync(candidate)) return candidate;
		} catch {}
	}
	return null;
}

async function launchHeadlessBrowser(): Promise<Browser | null> {
	if (process.env.FRIENDS_DISABLE_BROWSER === "1") return null;
	const executablePath = findBrowserExecutable();
	if (!executablePath) return null;

	try {
		const puppeteerModule = await import("puppeteer-core");
		const puppeteer = puppeteerModule.default ?? puppeteerModule;
		return await puppeteer.launch({
			executablePath,
			headless: true,
			args: [
				"--no-sandbox",
				"--disable-setuid-sandbox",
				"--disable-dev-shm-usage",
				"--disable-gpu",
				"--disable-extensions",
				"--no-first-run",
				"--disable-background-networking",
			],
		});
	} catch {
		return null;
	}
}

export async function closeSharedBrowser(): Promise<void> {
	const browser = sharedBrowser;
	sharedBrowser = null;
	sharedBrowserPromise = null;
	if (browser) {
		try {
			await browser.close();
		} catch {}
	}
}

async function acquireBrowser(): Promise<{
	browser: Browser;
	owned: boolean;
} | null> {
	if (sharedBrowserSessionDepth > 0) {
		if (sharedBrowser?.connected) {
			return { browser: sharedBrowser, owned: false };
		}
		if (!sharedBrowserPromise) {
			sharedBrowserPromise = launchHeadlessBrowser().then((b) => {
				sharedBrowser = b;
				if (!b) sharedBrowserPromise = null;
				return b;
			});
		}
		const browser = await sharedBrowserPromise;
		if (!browser) return null;
		return { browser, owned: false };
	}

	const browser = await launchHeadlessBrowser();
	if (!browser) return null;
	return { browser, owned: true };
}

async function withSharedBrowserSession<T>(fn: () => Promise<T>): Promise<T> {
	sharedBrowserSessionDepth += 1;
	try {
		return await fn();
	} finally {
		sharedBrowserSessionDepth -= 1;
		if (sharedBrowserSessionDepth <= 0) {
			sharedBrowserSessionDepth = 0;
			await closeSharedBrowser();
		}
	}
}

// 通过真实无头 Chromium 渲染动态 SPA / CSR 页面并同步拦截运行期 JSON 接口
async function probeWithHeadlessBrowser(
	url: string,
	keywords: string[],
): Promise<{ result: FetchResult | null; rendered: boolean }> {
	const handle = await acquireBrowser();
	if (!handle) return { result: null, rendered: false };

	const { browser, owned } = handle;
	const capturedJsonResponses: Array<{ url: string; body: string }> = [];
	const pendingResponseReads: Promise<void>[] = [];

	let page: Awaited<ReturnType<Browser["newPage"]>> | null = null;
	try {
		page = await browser.newPage();
		await page.setUserAgent(BROWSER_HEADERS["User-Agent"]);
		await page.setExtraHTTPHeaders({
			"Accept-Language": BROWSER_HEADERS["Accept-Language"],
		});
		await page.setViewport({ width: 1280, height: 900 });

		await page.setRequestInterception(true);
		page.on("request", (req) => {
			const reqUrl = req.url();
			const resourceType = req.resourceType();

			// 严防 SSRF：拦截所有内网/本地回环/云元数据地址请求
			if (reqUrl.startsWith("http://") || reqUrl.startsWith("https://")) {
				try {
					const u = new URL(reqUrl);
					if (isPrivateOrLocalHost(u.hostname)) {
						req.abort("blockedbyclient").catch(() => {});
						return;
					}
				} catch {
					req.abort("blockedbyclient").catch(() => {});
					return;
				}
			} else if (!reqUrl.startsWith("data:") && !reqUrl.startsWith("blob:")) {
				req.abort("blockedbyclient").catch(() => {});
				return;
			}

			// 跳过图片、音视频、字体等重资源以极大加速动态渲染
			if (
				resourceType === "image" ||
				resourceType === "media" ||
				resourceType === "font"
			) {
				req.abort().catch(() => {});
				return;
			}

			req.continue().catch(() => {});
		});

		page.on("response", (res) => {
			if (capturedJsonResponses.length >= 25) return;
			try {
				const status = res.status();
				if (status < 200 || status >= 300) return;
				const contentType = (res.headers()["content-type"] || "").toLowerCase();
				if (!contentType.includes("json")) return;
				const respUrl = res.url();
				const parsedResp = new URL(respUrl);
				if (isPrivateOrLocalHost(parsedResp.hostname)) return;
				if (isNonFriendListEndpoint(parsedResp.pathname + parsedResp.search)) {
					return;
				}

				const readTask = res
					.text()
					.then((body) => {
						if (body && body.length <= 1024 * 1024) {
							capturedJsonResponses.push({ url: respUrl, body });
						}
					})
					.catch(() => {});
				pendingResponseReads.push(readTask);
			} catch {}
		});

		await page
			.goto(url, {
				waitUntil: "networkidle2",
				timeout: BROWSER_RENDER_TIMEOUT_MS,
			})
			.catch(() => {
				// 即使长轮询/心跳导致 networkidle2 超时，仍继续检查已渲染 DOM 与已返回接口
			});

		// 等待客户端框架完成异步渲染与挂载，并尝试触发懒加载
		await new Promise((r) => setTimeout(r, 1000));
		await page
			.evaluate(() => {
				window.scrollTo(0, document.body?.scrollHeight || 0);
			})
			.catch(() => {});
		await new Promise((r) => setTimeout(r, 600));
		await Promise.allSettled(pendingResponseReads);

		// 1. 检查真实渲染后的 DOM（先移除评论区、留言板与表单，避免评论误判）
		const domSnapshot = await page
			.evaluate(() => {
				const title = document.title || "";
				if (!document.body) {
					return { title, text: "", links: "", rawHtmlLen: 0 };
				}
				const clone = document.body.cloneNode(true) as HTMLElement;
				const noiseSelectors = [
					'[id*="waline" i]',
					'[class*="waline" i]',
					'[id*="twikoo" i]',
					'[class*="twikoo" i]',
					'[id*="vcomment" i]',
					'[class*="vcomment" i]',
					'[id*="comment" i]',
					'[class*="comment" i]',
					'[id*="artalk" i]',
					'[class*="artalk" i]',
					'[id*="disqus" i]',
					'[class*="disqus" i]',
					'[id*="giscus" i]',
					'[class*="giscus" i]',
					'[id*="gitalk" i]',
					'[class*="gitalk" i]',
					'[id*="liuyan" i]',
					'[class*="liuyan" i]',
					"form",
					"textarea",
					"script",
					"style",
					"noscript",
				];
				for (const node of clone.querySelectorAll(noiseSelectors.join(","))) {
					node.remove();
				}
				const links = Array.from(clone.querySelectorAll("a[href]"))
					.map(
						(a) =>
							`${a.getAttribute("href") || ""} ${a.getAttribute("title") || ""} ${a.textContent || ""}`,
					)
					.join("\n");
				return {
					title,
					text: clone.textContent || "",
					links,
					rawHtmlLen: document.documentElement?.outerHTML.length || 0,
				};
			})
			.catch(() => null);

		if (domSnapshot) {
			const renderedPayload = `${domSnapshot.links}\n${domSnapshot.text}`;
			const domMatched = matchKeywordsInContent(renderedPayload, keywords);
			if (domMatched) {
				return {
					rendered: true,
					result: {
						status: "found",
						statusCode: 200,
						html: renderedPayload.slice(0, 50_000),
						message: `通过无头浏览器动态渲染 DOM 成功匹配关键词: "${domMatched}" (${url})`,
					},
				};
			}
		}

		// 2. 检查运行期捕获到的真实 JSON API 响应（兼容虚拟滚动或折叠分组列表）
		for (const captured of capturedJsonResponses) {
			const jsonMatched = matchKeywordsInJsonPayload(captured.body, keywords);
			if (jsonMatched) {
				return {
					rendered: true,
					result: {
						status: "found",
						statusCode: 200,
						html: captured.body,
						message: `通过无头浏览器捕获动态接口 (${captured.url}) 成功匹配关键词: "${jsonMatched}"`,
					},
				};
			}
		}

		const renderedValidPage = Boolean(
			domSnapshot &&
				domSnapshot.rawHtmlLen > 100 &&
				!checkIsWafChallenge(
					`<title>${domSnapshot.title}</title>${domSnapshot.text}`,
				),
		);
		return { result: null, rendered: renderedValidPage };
	} catch {
		return { result: null, rendered: false };
	} finally {
		if (page) {
			try {
				await page.close();
			} catch {}
		}
		if (owned) {
			try {
				await browser.close();
			} catch {}
		}
	}
}

// 当无本地浏览器可用时，通过 Jina Reader 只读渲染代理尝试抓取动态渲染正文
async function probeWithJinaRenderFallback(
	url: string,
	keywords: string[],
): Promise<FetchResult | null> {
	try {
		const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: {
				"User-Agent": BROWSER_HEADERS["User-Agent"],
				Accept: "text/plain",
			},
		});
		if (!jinaRes.ok) return null;
		const jinaText = await jinaRes.text();
		// 简单截断 Markdown 正文末尾常见评论区标题，降低留言误判风险
		const prunedText = jinaText.replace(
			/\n#{1,3}\s*(?:评论|留言|Comments?|Guestbook)\b[\s\S]*$/i,
			"",
		);
		const matched = matchKeywordsInContent(prunedText, keywords);
		if (matched) {
			return {
				status: "found",
				statusCode: 200,
				html: prunedText,
				message: `通过只读渲染代理 (Jina) 动态渲染成功匹配关键词: "${matched}" (${url})`,
			};
		}
	} catch {}
	return null;
}

// ---------- 站点存活与头像检测函数（供全站爬虫与 Issue 申请共享） ----------
export async function verifySiteReachable(
	siteUrl: string,
): Promise<{ success: boolean; reason?: string }> {
	try {
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), 12000);

		const response = await fetch(siteUrl, {
			signal: controller.signal,
			headers: {
				...BROWSER_HEADERS,
				Accept:
					"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
			},
			redirect: "follow",
		});

		clearTimeout(timeoutId);

		if (!response.ok) {
			// 若遭遇 403 / 429 / 503 等机房/WAF 拦截，尝试通过只读代理验证站点是否真实可访问
			if ([403, 429, 503].includes(response.status)) {
				try {
					const jinaRes = await fetch(`https://r.jina.ai/${siteUrl}`, {
						signal: AbortSignal.timeout(8000),
						headers: {
							"User-Agent": BROWSER_HEADERS["User-Agent"],
							Accept: "text/plain",
						},
					});
					if (jinaRes.ok) {
						return { success: true };
					}
				} catch {}
			}

			return {
				success: false,
				reason: `站点返回 HTTP 状态码: ${response.status} ${response.statusText}`,
			};
		}

		return { success: true };
	} catch (err: unknown) {
		const error = err as Error;
		if (error.name === "AbortError") {
			return { success: false, reason: "访问站点超时（超过 12 秒）" };
		}
		return {
			success: false,
			reason: `站点连接失败: ${error.message || String(error)}`,
		};
	}
}

export async function verifyAvatarReachable(
	imgUrl: string,
	siteUrl?: string,
): Promise<{ success: boolean; reason?: string }> {
	try {
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), 10000);

		const response = await fetch(imgUrl, {
			method: "GET",
			signal: controller.signal,
			headers: {
				...BROWSER_HEADERS,
				"Sec-Fetch-Dest": "image",
				"Sec-Fetch-Mode": "no-cors",
				Accept:
					"image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
			},
			redirect: "follow",
		});

		clearTimeout(timeoutId);

		if (!response.ok) {
			// 1. 防盗链重试：附带站点主页作为 Referer
			if (siteUrl && response.status === 403) {
				try {
					const retryRes = await fetch(imgUrl, {
						method: "GET",
						signal: AbortSignal.timeout(6000),
						headers: {
							...BROWSER_HEADERS,
							Referer: siteUrl,
							"Sec-Fetch-Dest": "image",
							"Sec-Fetch-Mode": "no-cors",
							Accept:
								"image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
						},
						redirect: "follow",
					});
					if (retryRes.ok) {
						return { success: true };
					}
				} catch {}
			}

			// 2. 若头像同域且主站受 Cloudflare/WAF 403 保护，避免因 CI 机房 IP 误杀阻断
			try {
				const imgHost = new URL(imgUrl).hostname;
				const siteHost = siteUrl ? new URL(siteUrl).hostname : "";
				if (
					siteHost &&
					(imgHost === siteHost || imgHost.endsWith(`.${siteHost}`))
				) {
					if ([403, 429, 503].includes(response.status)) {
						return { success: true };
					}
				}
			} catch {}

			return {
				success: false,
				reason: `头像链接返回 HTTP 状态码: ${response.status} ${response.statusText}`,
			};
		}

		return { success: true };
	} catch (err: unknown) {
		const error = err as Error;
		if (error.name === "AbortError") {
			return { success: false, reason: "加载头像图片超时（超过 10 秒）" };
		}
		return {
			success: false,
			reason: `头像图片加载失败: ${error.message || String(error)}`,
		};
	}
}

// ---------- 单 URL 探测结果接口 ----------
export interface FetchResult {
	status: FriendAuditCheckStatus;
	message: string;
	statusCode?: number;
	htmlSnippet?: string;
	html?: string;
}

// 通用文本反混淆与解码器：涵盖 Unicode 字符转义 (\uXXXX)、URL 百分号编码 (%XX)、HTML 字符实体 (&#x...; / &#...;)
export function decodeTextPayload(text: string): string {
	let res = text;
	try {
		// 1. Unicode 转义反解码 (\uXXXX) - 兼容 Terser/Babel/Webpack 的 ascii_only 编译混淆
		if (res.includes("\\u") || res.includes("\\U")) {
			res = res.replace(/\\u([0-9a-fA-F]{4})/gi, (_, hex) =>
				String.fromCharCode(Number.parseInt(hex, 16)),
			);
		}
	} catch {}
	try {
		// 2. URL 百分号编码解码 (%XX)
		if (res.includes("%")) {
			res = decodeURIComponent(res);
		}
	} catch {}
	try {
		// 3. HTML 实体解码 (&#x...; 或 &#...;)
		if (res.includes("&#")) {
			res = res
				.replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) =>
					String.fromCharCode(Number.parseInt(hex, 16)),
				)
				.replace(/&#([0-9]+);/gi, (_, dec) =>
					String.fromCharCode(Number.parseInt(dec, 10)),
				);
		}
	} catch {}
	return res;
}

// 关键词匹配辅助函数（同时检测原始文本与多重反混淆解码后的文本）
export function matchKeywordsInContent(
	text: string,
	keywords: string[],
): string | undefined {
	const lower = text.toLowerCase();
	const decoded = decodeTextPayload(lower);
	return keywords.find((kw) => {
		const lowerKw = kw.toLowerCase();
		return lower.includes(lowerKw) || decoded.includes(lowerKw);
	});
}

export interface ProbeUrlOptions {
	disableBrowser?: boolean;
	skipFastDynamicProbes?: boolean;
}

export async function probeUrl(
	url: string,
	keywords: string[],
	options?: ProbeUrlOptions,
): Promise<FetchResult> {
	try {
		const parsedUrl = new URL(url);
		if (isPrivateOrLocalHost(parsedUrl.hostname)) {
			return {
				status: "error",
				statusCode: 400,
				message: `已安全拦截非公网或内网私有地址 (${parsedUrl.hostname})`,
			};
		}

		const res = await fetch(url, {
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: BROWSER_HEADERS,
			redirect: "follow",
		});

		const statusCode = res.status;

		// 2. 处理常见防御拦截状态码（403, 429, 503 等）：优先使用只读渲染代理（r.jina.ai）穿透 WAF / 数据中心 IP 阻断
		if ([403, 429, 503].includes(statusCode)) {
			try {
				const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
					signal: AbortSignal.timeout(TIMEOUT_MS),
					headers: {
						"User-Agent": BROWSER_HEADERS["User-Agent"],
						Accept: "text/plain",
					},
				});
				if (jinaRes.ok) {
					const jinaText = await jinaRes.text();
					const jinaMatched = matchKeywordsInContent(jinaText, keywords);
					if (jinaMatched) {
						return {
							status: "found",
							statusCode: 200,
							html: jinaText,
							message: `成功通过只读代理穿透 WAF 匹配关键词: "${jinaMatched}" (${url})`,
						};
					}
				}
			} catch {}

			return {
				status: "protected",
				statusCode,
				message: `HTTP ${statusCode} 防御性拦截/限流 (反爬阻断)`,
			};
		}

		// 读取页面 HTML 正文（严格限制最大 2MB，防止恶意慢速流/超大文件导致内存 OOM）
		let html = "";
		if (res.body) {
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let bytesRead = 0;
			const MAX_BYTES = 2 * 1024 * 1024; // 2MB
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				bytesRead += value.length;
				html += decoder.decode(value, { stream: true });
				if (bytesRead >= MAX_BYTES) {
					reader.cancel();
					break;
				}
			}
			html += decoder.decode();
		} else {
			html = await res.text();
		}
		const lowerHtml = html.toLowerCase();

		// 1. 处理 404 Not Found（排除 Nginx 将 SPA 单页应用误配置为 error_page 404 /index.html 的特殊场景）
		if (statusCode === 404) {
			const isSpaFallback =
				lowerHtml.includes('<div id="app">') ||
				lowerHtml.includes('<div id="root">') ||
				lowerHtml.includes('id="__next"') ||
				lowerHtml.includes('<div id="__nuxt">') ||
				lowerHtml.includes('type="module"');

			if (!isSpaFallback) {
				return {
					status: "404",
					statusCode: 404,
					message: `HTTP 404 Not Found (${url})`,
				};
			}
			// 若为 SPA 单页应用且返回了前端外壳 HTML，继续往下执行动态数据接口与关键词深度检索！
		}

		// 3. 处理其他非 200 HTTP 错误（非 404）
		if (!res.ok && statusCode !== 404) {
			return {
				status: "error",
				statusCode,
				message: `HTTP ${statusCode} ${res.statusText}`,
			};
		}

		// 4. 识别软拦截（HTTP 200 但实际为 Cloudflare 盾或人机验证 HTML）
		const isWafPage = checkIsWafChallenge(html);

		if (isWafPage) {
			try {
				const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
					signal: AbortSignal.timeout(TIMEOUT_MS),
					headers: {
						"User-Agent": BROWSER_HEADERS["User-Agent"],
						Accept: "text/plain",
					},
				});
				if (jinaRes.ok) {
					const jinaText = await jinaRes.text();
					const jinaMatched = matchKeywordsInContent(jinaText, keywords);
					if (jinaMatched) {
						return {
							status: "found",
							statusCode: 200,
							html: jinaText,
							message: `成功通过只读代理穿透 WAF 匹配关键词: "${jinaMatched}" (${url})`,
						};
					}
				}
			} catch {}

			return {
				status: "protected",
				statusCode,
				message: "命中防爬/WAF验证页面特征 (反爬阻断)",
			};
		}

		// 5. 第一轮直接匹配：当前页面 HTML（剥离评论留言区与申请表单，确保只检测正文正式友链）
		const cleanHtml = pruneHtmlNoise(html);
		const directMatch = matchKeywordsInContent(cleanHtml, keywords);
		if (directMatch) {
			return {
				status: "found",
				statusCode,
				html,
				message: `成功匹配关键词: "${directMatch}" (${url})`,
			};
		}

		// 6. 第二轮智能深度探测：处理现代 SPA / SSR 渲染、内联 Hydration 状态、静态 Bundle、动态 API、分页与无头浏览器兜底
		if (!options?.skipFastDynamicProbes) {
			try {
				const parsed = new URL(url);
				const origin = parsed.origin;

				// A. 探测内联 JSON 数据脚本与 SSR Hydration 状态（如 Next.js __NEXT_DATA__, Nuxt __NUXT_DATA__, VitePress, SvelteKit 等，0 额外网络开销）
				const inlineDataRegex =
					/<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
				for (const jsonMatch of html.matchAll(inlineDataRegex)) {
					const jsonContent = jsonMatch[1].trim();
					if (jsonContent.length > 5) {
						const matched = matchKeywordsInContent(jsonContent, keywords);
						if (matched) {
							return {
								status: "found",
								statusCode: 200,
								html: jsonContent,
								message: `在内联应用数据脚本 (<script type="application/json">) 成功匹配关键词: "${matched}"`,
							};
						}
					}
				}

				// 探测页面内联 JS 全局状态挂载（如 window.__INITIAL_STATE__ 或 window.__DATA__）
				const inlineGlobalDataRegex =
					/window\.(?:__[a-zA-Z0-9_]+__|INITIAL_STATE|PAGE_DATA)\s*=\s*(\{[\s\S]*?\}|\[[\s\S]*?\]);/gi;
				for (const globalMatch of html.matchAll(inlineGlobalDataRegex)) {
					const globalContent = globalMatch[1].trim();
					const matched = matchKeywordsInContent(globalContent, keywords);
					if (matched) {
						return {
							status: "found",
							statusCode: 200,
							html: globalContent,
							message: `在全局内联状态挂载 (window.__...__) 成功匹配关键词: "${matched}"`,
						};
					}
				}

				// 高置信度动态 API 集合（从页面 HTML 和前端 JS Bundle 真实代码嗅探得到，优先探测）
				const discoveredDynamicApis = new Set<string>(
					extractDynamicApiCandidatesFromCode(html, url),
				);

				// B. 探测 SPA 前端脚本 Bundle（检测静态写死的友链数据，同时从业务 chunk 中嗅探动态 API 基址与接口）
				const scriptUrls = new Set<string>();
				// 支持常见 .js, .mjs, .cjs 扩展名，或带有 type="module" / rel="modulepreload" 的脚本
				const scriptRegex =
					/<(?:script|link)[^>]+(?:src|href)=["']([^"']+(?:\.(?:m?js|cjs)|_nuxt\/|_next\/|assets\/)[^"']*)["'][^>]*>/gi;
				for (const scriptMatch of html.matchAll(scriptRegex)) {
					try {
						const fullUrl = new URL(scriptMatch[1], url).href;
						if (fullUrl.startsWith(origin)) {
							const pathname = new URL(fullUrl).pathname.toLowerCase();
							// 仅保留 JS 脚本资源，排除 CSS/字体/图片及底层基础库以节约耗时
							if (
								/\.(?:css|woff2?|ttf|otf|svg|png|jpe?g|webp|avif|gif|ico)(?:$|\?)/i.test(
									pathname,
								)
							) {
								continue;
							}
							if (
								!pathname.includes("katex") &&
								!pathname.includes("mathjax") &&
								!pathname.includes("mermaid") &&
								!pathname.includes("prism") &&
								!pathname.includes("highlight") &&
								!pathname.includes("analytics") &&
								!pathname.includes("runtime-core") &&
								!pathname.includes("rolldown-runtime") &&
								!pathname.includes("vue.runtime") &&
								!pathname.includes("react.production") &&
								!pathname.includes("react-dom") &&
								!pathname.includes("polyfills") &&
								!pathname.includes("webpack-") &&
								!pathname.includes("framework-") &&
								!pathname.includes("not-found")
							) {
								scriptUrls.add(fullUrl);
							}
						}
					} catch {}
				}

				// 按业务相关度分层排序：友链专属路由 chunk 最优先，其次应用入口/布局/API 模块
				const getScriptPriority = (scriptUrl: string): number => {
					if (
						/friend|link|youlian|blogroll|neighbor|partner/i.test(scriptUrl)
					) {
						return 0;
					}
					if (
						/index|app|main|entry|layout|config|api|request|http|client/i.test(
							scriptUrl,
						)
					) {
						return 1;
					}
					return 2;
				};
				const sortedScripts = Array.from(scriptUrls).sort(
					(a, b) => getScriptPriority(a) - getScriptPriority(b),
				);

				let checkedScripts = 0;
				for (const scriptUrl of sortedScripts) {
					if (checkedScripts >= MAX_SCRIPT_PROBES) break;
					checkedScripts++;
					try {
						const scriptRes = await fetch(scriptUrl, {
							signal: AbortSignal.timeout(4500),
							headers: BROWSER_HEADERS,
						});
						if (scriptRes.ok) {
							const contentLen = Number(
								scriptRes.headers.get("content-length") || "0",
							);
							if (contentLen > MAX_SCRIPT_BYTES) continue;

							const scriptText = await scriptRes.text();
							if (scriptText.length > MAX_SCRIPT_BYTES) continue;

							const scriptMatched = matchKeywordsInContent(
								scriptText,
								keywords,
							);
							if (scriptMatched) {
								return {
									status: "found",
									statusCode: 200,
									html: scriptText,
									message: `在前端脚本 Bundle (${scriptUrl}) 成功匹配关键词: "${scriptMatched}"`,
								};
							}

							// 从前端业务脚本中提取动态 API 基址与友链接口（如 Next.js/Vite/Nuxt 的 "/api/v1" + "/friends"）
							for (const candidateApi of extractDynamicApiCandidatesFromCode(
								scriptText,
								url,
							)) {
								discoveredDynamicApis.add(candidateApi);
							}

							// 若首层脚本（如入口 index.js）中没有直接包含关键词，但动态代码分割引用了包含 friend 或 link 的子 chunk
							const subChunkMatches = scriptText.match(
								/(?:assets|\/_nuxt|\/_next\/static\/chunks|\/static\/js)\/[a-zA-Z0-9_/-]*(?:friend|link)[a-zA-Z0-9_/-]*\.(?:m?js|cjs)/gi,
							);
							if (subChunkMatches) {
								for (const subChunk of subChunkMatches.slice(0, 2)) {
									try {
										const subUrl = new URL(subChunk, origin).href;
										if (!scriptUrls.has(subUrl)) {
											const subRes = await fetch(subUrl, {
												signal: AbortSignal.timeout(3500),
												headers: BROWSER_HEADERS,
											});
											if (subRes.ok) {
												const subText = await subRes.text();
												const subMatched = matchKeywordsInContent(
													subText,
													keywords,
												);
												if (subMatched) {
													return {
														status: "found",
														statusCode: 200,
														html: subText,
														message: `在前端子脚本 Bundle (${subUrl}) 成功匹配关键词: "${subMatched}"`,
													};
												}
												for (const candidateApi of extractDynamicApiCandidatesFromCode(
													subText,
													url,
												)) {
													discoveredDynamicApis.add(candidateApi);
												}
											}
										}
									} catch {}
								}
							}
						}
					} catch {}
				}

				// C. 探测动态友链 API 数据接口（优先探测从 HTML/JS 真实嗅探到的端点，其次探测主流博客 API 矩阵）
				const dynamicApis = new Set<string>(discoveredDynamicApis);

				// 从 HTML 中抓取潜在的链接/友链 JSON、跨域 API 地址（如 benlao.top 的 data-blog-api）
				const dataApiMatch = html.match(/data-[a-z-]*api=["']([^"']+)["']/i);
				if (dataApiMatch) {
					const apiBase = dataApiMatch[1].trim().replace(/\/+$/, "");
					dynamicApis.add(`${apiBase}/api/friends`);
					dynamicApis.add(`${apiBase}/api/links`);
					dynamicApis.add(`${apiBase}/api/v1/friends`);
					dynamicApis.add(`${apiBase}/api/v1/links`);
					dynamicApis.add(`${apiBase}/friends`);
					dynamicApis.add(`${apiBase}/links`);
				}

				// 从页面 script 脚本中提取 fetch(...) 请求的动态数据源（如 cuizi.top 的 youlian.json）
				const scriptFetchMatches = html.match(
					/fetch\(\s*['"`]([^'"`]+)['"`]/gi,
				);
				if (scriptFetchMatches) {
					for (const m of scriptFetchMatches) {
						const urlPart = m
							.replace(/^fetch\(\s*['"`]/, "")
							.replace(/['"`]$/, "");
						if (
							urlPart.endsWith(".json") ||
							urlPart.includes("api") ||
							urlPart.includes("youlian") ||
							urlPart.includes("friend") ||
							urlPart.includes("link")
						) {
							try {
								dynamicApis.add(new URL(urlPart, url).href);
							} catch {}
						}
					}
				}

				const apiMatches = html.match(
					/(?:\/api\/[^"'`\s>]+|(?:\/[^"'`\s>]+)?(?:links?|friends?|youlian|yl)[^"'`\s>]*\.json)/gi,
				);
				if (apiMatches) {
					for (const m of apiMatches) {
						try {
							dynamicApis.add(new URL(m, url).href);
						} catch {}
					}
				}

				// 从 HTML 中抓取绝对 API 域名路径 (如 Mix Space 的 https://mix-space.hoshiroko.com/api/v2)
				const fullApiMatches = html.match(
					/https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?(?:\/api(?:(?:\/v\d+)?|\/[^"'`\s\\>]+)?)/gi,
				);
				if (fullApiMatches) {
					for (const m of fullApiMatches) {
						try {
							const clean = m.replace(/\\+$/, "").replace(/\/+$/, "").trim();
							// 只请求正式已发布的友链列表，严禁探测内部未经审核的申请数据表
							dynamicApis.add(`${clean}/links`);
							dynamicApis.add(`${clean}/links/all`);
							dynamicApis.add(`${clean}/links?state=0`);
							dynamicApis.add(`${clean}/friends`);
							dynamicApis.add(`${clean}/friends/all`);
						} catch {}
					}
				}

				// Mix Space / 常见第三方独立博客公开前端数据接口 (只探测 /links、/links/all 等已过审正式接口)
				const domainParts = parsed.hostname.split(".");
				if (domainParts.length >= 2) {
					const rootDomain = domainParts.slice(-2).join(".");
					dynamicApis.add(`https://mix-space.${rootDomain}/api/v2/links`);
					dynamicApis.add(`https://mix-space.${rootDomain}/api/v2/links/all`);
					dynamicApis.add(
						`https://mix-space.${rootDomain}/api/v2/links?state=0`,
					);
					dynamicApis.add(`https://api.${rootDomain}/api/v2/links`);
					dynamicApis.add(`https://api.${rootDomain}/api/v2/links/all`);
					dynamicApis.add(`https://api.${rootDomain}/api/v2/links?state=0`);
				}

				// 补充常见的博客系统动态友链接口（含 /api/v1、/api/v2 现代 RESTful 路径）
				dynamicApis.add(`${origin}/api/v1/friends`);
				dynamicApis.add(`${origin}/api/v1/links`);
				dynamicApis.add(`${origin}/api/v1/friend-links`);
				dynamicApis.add(`${origin}/api/v1/friend-link`);
				dynamicApis.add(`${origin}/api/v2/friends`);
				dynamicApis.add(`${origin}/api/v2/links`);
				dynamicApis.add(`${origin}/api/v2/friend-links`);
				dynamicApis.add(`${origin}/api/x/get_friends/?cat=0`);
				dynamicApis.add(`${origin}/api/x/get_friends/?cat=1`);
				dynamicApis.add(`${origin}/api/x/get_friends/?cat=2`);
				dynamicApis.add(`${origin}/api/x/get_friends/`);
				dynamicApis.add(`${origin}/api-common/friend-link`);
				dynamicApis.add(`${origin}/api/friend-link`);
				dynamicApis.add(`${origin}/api/friend-links`);
				dynamicApis.add(`${origin}/api/friends`);
				dynamicApis.add(`${origin}/api/links`);
				dynamicApis.add(`${origin}/api/youlian`);
				dynamicApis.add(`${origin}/friends.json`);
				dynamicApis.add(`${origin}/links.json`);
				dynamicApis.add(`${origin}/youlian.json`);

				const safeDynamicApiList = Array.from(dynamicApis).filter((apiUrl) => {
					if (apiUrl === url) return false;
					try {
						const u = new URL(apiUrl);
						if (u.protocol !== "http:" && u.protocol !== "https:") return false;
						if (isPrivateOrLocalHost(u.hostname)) return false;
						if (isNonFriendListEndpoint(u.pathname + u.search)) return false;
						return true;
					} catch {
						return false;
					}
				});

				// 分批小并发探测动态 API，任意批次命中即立即返回
				const API_BATCH_SIZE = 4;
				for (let i = 0; i < safeDynamicApiList.length; i += API_BATCH_SIZE) {
					const batch = safeDynamicApiList.slice(i, i + API_BATCH_SIZE);
					const batchResults = await Promise.all(
						batch.map(async (apiUrl): Promise<FetchResult | null> => {
							try {
								const apiRes = await fetch(apiUrl, {
									signal: AbortSignal.timeout(3500),
									headers: {
										...BROWSER_HEADERS,
										Accept: "application/json, text/plain, */*",
									},
								});
								if (!apiRes.ok) return null;
								const apiText = await apiRes.text();
								const apiMatched = matchKeywordsInJsonPayload(
									apiText,
									keywords,
								);
								if (apiMatched) {
									return {
										status: "found",
										statusCode: 200,
										html: apiText,
										message: `在动态数据接口 (${apiUrl}) 成功匹配关键词: "${apiMatched}"`,
									};
								}
							} catch {}
							return null;
						}),
					);
					const hit = batchResults.find((r) => r !== null);
					if (hit) return hit;
				}

				// D. 探测分页友链（针对一页只放几个、需要翻到第 2、3 页的友链）
				const paginationUrls = new Set<string>();
				const linkMatches = html.matchAll(
					/<a[^>]+href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi,
				);
				for (const match of linkMatches) {
					const href = match[1];
					const linkText = match[2].trim();
					if (
						/(?:page|p)[=/]\d+|\/page\/\d+/i.test(href) ||
						/^[2-4]$|下一页|Next/i.test(linkText)
					) {
						try {
							const resolved = new URL(href, url).href;
							if (resolved.startsWith(origin) && resolved !== url) {
								paginationUrls.add(resolved);
							}
						} catch {}
					}
				}

				let checkedPages = 0;
				for (const pageUrl of paginationUrls) {
					if (checkedPages >= 2) break;
					checkedPages++;
					try {
						const pageRes = await fetch(pageUrl, {
							signal: AbortSignal.timeout(4000),
							headers: BROWSER_HEADERS,
						});
						if (pageRes.ok) {
							const pageHtml = await pageRes.text();
							const pageMatched = matchKeywordsInContent(
								pruneHtmlNoise(pageHtml),
								keywords,
							);
							if (pageMatched) {
								return {
									status: "found",
									statusCode: 200,
									html: pageHtml,
									message: `在分页友链 (${pageUrl}) 成功匹配关键词: "${pageMatched}"`,
								};
							}
						}
					} catch {}
				}
			} catch {}
		}

		// E. 终极动态页面渲染兜底：面对任意纯 CSR / SPA / GraphQL / 自定义客户端渲染页面，拉起无头浏览器真实渲染并拦截 JSON 接口
		if (!options?.disableBrowser) {
			const browserProbe = await probeWithHeadlessBrowser(url, keywords);
			if (browserProbe.result) {
				return browserProbe.result;
			}
			// 若当前环境无可用浏览器或启动失败，降级尝试 Jina Reader 动态渲染代理
			if (!browserProbe.rendered) {
				const jinaFallback = await probeWithJinaRenderFallback(url, keywords);
				if (jinaFallback) {
					return jinaFallback;
				}
			}
		}

		// 页面响应正常、深度动态/分页/动态渲染探测后均无关键词
		if (statusCode === 404) {
			return {
				status: "missing",
				statusCode: 404,
				html,
				message: `SPA单页应用(Nginx返回404但带有前端外壳)，已穿透后端API与动态渲染探测，未检索到本站链接 (${url})`,
			};
		}

		return {
			status: "missing",
			statusCode,
			html,
			message: `页面响应正常，经静态正文、动态接口、分页及动态渲染检索均未找到本站关键词 (${url})`,
		};
	} catch (err: unknown) {
		const e = err as Error;
		if (e.name === "AbortError" || e.name === "TimeoutError") {
			return {
				status: "error",
				message: `请求超时 (>${TIMEOUT_MS / 1000}s, 服务器未响应或网络延迟高)`,
			};
		}
		return {
			status: "error",
			message: e.message || String(e),
		};
	}
}

// 探测带 1 次自动重试（针对偶发网络超时或错误）
export async function probeWithRetry(
	url: string,
	keywords: string[],
): Promise<FetchResult> {
	const first = await probeUrl(url, keywords);
	if (
		first.status === "found" ||
		first.status === "missing" ||
		first.status === "404" ||
		first.status === "protected"
	) {
		return first;
	}
	// 若因网络抖动、偶发超时或冷启动错误，退避 1.5 秒后进行第 2 次重试
	await new Promise((r) => setTimeout(r, 1500));
	return await probeUrl(url, keywords);
}

// ---------- 固定目标友链页面探测调度器 ----------
export interface SmartProbeResult {
	status: FriendAuditCheckStatus;
	message: string;
	targetUrl: string;
}

export async function smartProbeFriend(
	friend: FriendLink,
	_prevRecord?: FriendAuditRecord,
): Promise<SmartProbeResult> {
	// 严格按固定友链地址探测：优先 friendPageUrl，否则使用 siteurl，不执行任何猜测与爬行
	const targetUrl = friend.friendPageUrl?.trim() || friend.siteurl;

	const res = await probeWithRetry(targetUrl, DEFAULT_KEYWORDS);

	return {
		status: res.status,
		message: res.message,
		targetUrl,
	};
}

// ---------- 并发控制器 ----------
async function mapConcurrent<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let currentIndex = 0;

	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (true) {
				const index = currentIndex++;
				if (index >= items.length) break;
				results[index] = await fn(items[index], index);
			}
		},
	);

	await Promise.all(workers);
	return results;
}

// ---------- 单站点现场探测函数 ----------
export async function probeSingleSite(
	siteUrl: string,
	customTargetUrl?: string,
): Promise<FriendAuditRecord> {
	let auditData: FriendsAuditData = {};
	if (fs.existsSync(AUDIT_FILE)) {
		try {
			auditData = JSON.parse(fs.readFileSync(AUDIT_FILE, "utf-8"));
		} catch {
			auditData = {};
		}
	}

	let friend: FriendLink | undefined;
	try {
		const friendsConfigModule = await import("../src/config/friendsConfig.ts");
		const allFriends = friendsConfigModule.friendsConfig || [];
		friend = allFriends.find(
			(f: FriendLink) =>
				f.siteurl === siteUrl ||
				f.siteurl.replace(/\/+$/, "").toLowerCase() ===
					siteUrl.replace(/\/+$/, "").toLowerCase(),
		);
	} catch {}

	if (!friend) {
		const existingRecord = auditData[siteUrl];
		friend = {
			title: siteUrl,
			siteurl: siteUrl,
			friendPageUrl: customTargetUrl || existingRecord?.targetUrl,
			enabled: true,
		} as FriendLink;
	}

	const prevRecord: FriendAuditRecord = auditData[siteUrl] || {
		missingCount: 0,
		failCount: 0,
		lastChecked: "",
		lastStatus: "found",
		decision: "normal",
	};

	let missingCount = prevRecord.missingCount || 0;
	let failCount = prevRecord.failCount || 0;
	let protectedCount = prevRecord.protectedCount || 0;
	let decision: FriendAuditDecision = prevRecord.decision || "normal";

	let probeRes: SmartProbeResult;
	if (customTargetUrl?.trim()) {
		const target = customTargetUrl.trim();
		const r = await probeWithRetry(target, DEFAULT_KEYWORDS);
		probeRes = {
			status: r.status,
			message: r.message,
			targetUrl: target,
		};
	} else {
		probeRes = await smartProbeFriend(friend, prevRecord);
	}

	const now = new Date().toISOString();

	if (probeRes.status === "found") {
		missingCount = 0;
		failCount = 0;
		protectedCount = 0;
		// 自动自愈：一旦重新检测到友链，自动解除单向/失联隔离，恢复正常
		if (
			decision === "pending" ||
			decision === "single" ||
			decision === "quarantined"
		) {
			decision = "normal";
		}
	} else if (probeRes.status === "protected") {
		protectedCount += 1;
		if (protectedCount >= 3 && decision === "normal") decision = "pending";
	} else if (probeRes.status === "404") {
		failCount += 1;
		if (failCount >= 3 && decision === "normal") decision = "pending";
	} else if (probeRes.status === "missing") {
		failCount = 0; // 成功探测到正文或 SPA 接口，清除 404 故障计数
		missingCount += 1;
		if (missingCount >= 3 && decision === "normal") decision = "pending";
	}

	const updatedRecord: FriendAuditRecord = {
		missingCount,
		failCount,
		protectedCount,
		lastChecked: now,
		lastStatus: probeRes.status,
		lastMessage: probeRes.message,
		targetUrl: probeRes.targetUrl,
		decision,
		decisionTime: prevRecord.decisionTime,
	};

	auditData[siteUrl] = updatedRecord;
	fs.writeFileSync(AUDIT_FILE, JSON.stringify(auditData, null, "\t"), "utf-8");

	// 同步更新 friends-health.json 保持向后兼容
	const healthFilePath = path.resolve("src/constants/friends-health.json");
	try {
		let healthData: Record<
			string,
			{ failCount: number; lastChecked: string; lastError?: string }
		> = {};
		if (fs.existsSync(healthFilePath)) {
			healthData = JSON.parse(fs.readFileSync(healthFilePath, "utf-8"));
		}
		for (const [url, rec] of Object.entries(auditData)) {
			healthData[url] = {
				failCount: rec.failCount || 0,
				lastChecked: rec.lastChecked,
				lastError: rec.failCount > 0 ? rec.lastMessage : undefined,
			};
		}
		fs.writeFileSync(
			healthFilePath,
			JSON.stringify(healthData, null, "\t"),
			"utf-8",
		);
	} catch (e) {
		console.warn("[friends-audit] 同步写入 friends-health.json 失败:", e);
	}
	return updatedRecord;
}

export interface FullAuditSummary {
	total: number;
	normal: number;
	pending: number;
	single: number;
	quarantined: number;
	whitelisted: number;
	pendingList: Array<{ url: string; targetUrl: string; reason: string }>;
}

// ---------- 全站巡检综合主函数 ----------
export async function runFullAudit(
	options: { silent?: boolean } = {},
): Promise<FullAuditSummary> {
	if (!options.silent) {
		console.log("[friends-audit] 正在启动友链双向性与健康度智能综合巡检...");
	}

	// 1. 动态加载当前启用的友链配置
	let friendsConfigModule: { friendsConfig: Array<FriendLink> };
	try {
		friendsConfigModule = await import("../src/config/friendsConfig.ts");
	} catch (e) {
		console.error("[friends-audit] 无法加载 friendsConfig.ts:", e);
		throw e;
	}

	const allFriends = friendsConfigModule.friendsConfig || [];
	// 只对启用的博客类友链进行检测，排除站长本人的卡片与导航工具类站点
	const testableFriends = allFriends.filter(
		(f) =>
			f.enabled &&
			!f.siteurl.includes("lengxiqwq.com") &&
			!f.tags?.includes("导航") &&
			!f.whitelist,
	);

	if (!options.silent) {
		console.log(
			`[friends-audit] 配置中共有 ${allFriends.length} 个友链，其中 ${testableFriends.length} 个博客类需参与巡检`,
		);
	}

	// 2. 读取现有审计记录
	let auditData: FriendsAuditData = {};
	if (fs.existsSync(AUDIT_FILE)) {
		try {
			auditData = JSON.parse(fs.readFileSync(AUDIT_FILE, "utf-8"));
		} catch {
			auditData = {};
		}
	}

	// 3. 逐个并发执行智能多路径探测（全量巡检期间复用同一个无头浏览器实例并在结束时自动释放）
	await withSharedBrowserSession(async () => {
		await mapConcurrent(testableFriends, MAX_CONCURRENCY, async (friend) => {
			const siteUrl = friend.siteurl;

			const prevRecord: FriendAuditRecord = auditData[siteUrl] || {
				missingCount: 0,
				failCount: 0,
				lastChecked: "",
				lastStatus: "found",
				decision: "normal",
			};

			// 若站长已手工加入白名单，直接跳过检测并保持 whitelisted
			if (friend.whitelist || prevRecord.decision === "whitelisted") {
				auditData[siteUrl] = {
					...prevRecord,
					decision: "whitelisted",
					lastChecked: new Date().toISOString(),
					lastStatus: "found",
					lastMessage: "站长白名单免检",
				};
				return;
			}

			const probeRes = await smartProbeFriend(friend, prevRecord);
			if (!options.silent) {
				const tag =
					probeRes.status === "found"
						? "✅"
						: probeRes.status === "protected"
							? "🛡️"
							: probeRes.status === "404"
								? "❌"
								: "⚠️";
				console.log(
					`[friends-audit] ${tag} [${probeRes.status.toUpperCase()}] ${friend.title} -> ${probeRes.targetUrl}`,
				);
			}
			const now = new Date().toISOString();

			let missingCount = prevRecord.missingCount || 0;
			let failCount = prevRecord.failCount || 0;
			let protectedCount = prevRecord.protectedCount || 0;
			let decision: FriendAuditDecision = prevRecord.decision || "normal";

			if (probeRes.status === "found") {
				missingCount = 0;
				failCount = 0;
				protectedCount = 0;
				// 自动自愈：一旦重新检测到友链，自动解除单向/失联隔离，恢复正常
				if (
					decision === "pending" ||
					decision === "single" ||
					decision === "quarantined"
				) {
					decision = "normal";
				}
			} else if (probeRes.status === "protected") {
				protectedCount += 1;
				if (protectedCount >= 3 && decision === "normal") decision = "pending";
			} else if (probeRes.status === "404") {
				failCount += 1;
				if (failCount >= 3 && decision === "normal") decision = "pending";
			} else if (probeRes.status === "missing") {
				failCount = 0; // 成功探测到正文或 SPA 接口，清除 404 故障计数
				missingCount += 1;
				if (missingCount >= 3 && decision === "normal") decision = "pending";
			}

			auditData[siteUrl] = {
				missingCount,
				failCount,
				protectedCount,
				lastChecked: now,
				lastStatus: probeRes.status,
				lastMessage: probeRes.message,
				targetUrl: probeRes.targetUrl,
				decision,
				decisionTime: prevRecord.decisionTime,
			};
		});
	});

	// 4. 清理已在配置文件中被移除或属于导航类的无效记录（仅当友链总数正常时执行，防止未同步内容仓误清空历史数据）
	if (testableFriends.length >= 5) {
		const validUrls = new Set(testableFriends.map((f) => f.siteurl));
		for (const url of Object.keys(auditData)) {
			if (!validUrls.has(url)) {
				delete auditData[url];
			}
		}
	} else {
		console.warn(
			`[friends-audit] ⚠️ 检测到的友链数量偏少 (${testableFriends.length} 个)，已自动跳过历史审计清理以保护数据完整性。`,
		);
	}

	// 5. 写入状态文件
	const dir = path.dirname(AUDIT_FILE);
	if (!fs.existsSync(dir)) {
		fs.mkdirSync(dir, { recursive: true });
	}
	fs.writeFileSync(AUDIT_FILE, JSON.stringify(auditData, null, "\t"), "utf-8");

	// 同步更新 friends-health.json 保持向后兼容
	const healthFilePath = path.resolve("src/constants/friends-health.json");
	try {
		let healthData: Record<
			string,
			{ failCount: number; lastChecked: string; lastError?: string }
		> = {};
		if (fs.existsSync(healthFilePath)) {
			healthData = JSON.parse(fs.readFileSync(healthFilePath, "utf-8"));
		}
		for (const [url, rec] of Object.entries(auditData)) {
			healthData[url] = {
				failCount: rec.failCount || 0,
				lastChecked: rec.lastChecked,
				lastError: rec.failCount > 0 ? rec.lastMessage : undefined,
			};
		}
		fs.writeFileSync(
			healthFilePath,
			JSON.stringify(healthData, null, "\t"),
			"utf-8",
		);
	} catch (e) {
		console.warn("[friends-audit] 同步写入 friends-health.json 失败:", e);
	}

	// 6. 生成汇总统计
	const pendingList = Object.entries(auditData).filter(
		([, r]) => r.decision === "pending",
	);
	const singleList = Object.entries(auditData).filter(
		([, r]) => r.decision === "single",
	);
	const quarantinedList = Object.entries(auditData).filter(
		([, r]) => r.decision === "quarantined",
	);
	const whitelistedList = Object.entries(auditData).filter(
		([, r]) => r.decision === "whitelisted",
	);
	const normalCount =
		testableFriends.length -
		pendingList.length -
		singleList.length -
		quarantinedList.length;

	const summary = {
		total: testableFriends.length,
		normal: normalCount,
		pending: pendingList.length,
		single: singleList.length,
		quarantined: quarantinedList.length,
		whitelisted: whitelistedList.length,
		pendingList: pendingList.map(([url, rec]) => ({
			url,
			targetUrl: rec.targetUrl || url,
			reason:
				rec.failCount >= 3
					? `连续 ${rec.failCount} 次 404 失效`
					: `连续 ${rec.missingCount} 次未检测到关键词`,
		})),
	};

	if (!options.silent) {
		console.log("\n================ [巡检汇总报告] ================");
		console.log(`📊 总检测博客: ${summary.total}`);
		console.log(`✅ 正常双向友链: ${summary.normal}`);
		console.log(`⚠️ 待站长审查 (连续 ≥3 次异常): ${summary.pending}`);
		console.log(`🏷️ 已确认为单向: ${summary.single}`);
		console.log(`🚫 已确认为失联: ${summary.quarantined}`);
		console.log(`🛡️ 免检白名单: ${summary.whitelisted}`);
		console.log("================================================\n");
	}

	return summary;
}

// CLI 直接执行入口（支持全站巡检或单站现场重测）
const isDirectRun =
	process.argv[1] &&
	(process.argv[1].endsWith("check-friends-reciprocal.ts") ||
		process.argv[1].endsWith("check-friends-reciprocal.js"));

if (isDirectRun) {
	const siteIdx = process.argv.indexOf("--site");
	if (siteIdx !== -1 && process.argv[siteIdx + 1]) {
		const siteUrl = process.argv[siteIdx + 1];
		const targetIdx = process.argv.indexOf("--target");
		const targetUrl =
			targetIdx !== -1 ? process.argv[targetIdx + 1] : undefined;
		probeSingleSite(siteUrl, targetUrl)
			.then((rec) => {
				console.log(JSON.stringify(rec));
				process.exit(0);
			})
			.catch((err) => {
				console.error("[friends-audit] 单站探测异常:", err);
				process.exit(1);
			});
	} else {
		runFullAudit()
			.then(() => process.exit(0))
			.catch((err) => {
				console.error("[friends-audit] 巡检过程遭遇未捕获异常:", err);
				process.exit(0);
			});
	}
}
