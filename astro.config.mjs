import { setMaxListeners } from "node:events";
import fs from "node:fs";
import path from "node:path";
import cloudflare from "@astrojs/cloudflare";
import { unified } from "@astrojs/markdown-remark";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import swup from "@swup/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, fontProviders } from "astro/config";
import expressiveCode from "astro-expressive-code";
import icon from "astro-icon";
import { pluginLanguageLogo } from "ec-lang-logo"; /* Language Logo */
import { pluginCollapsible } from "expressive-code-collapsible"; /* Collapsible */
import { pluginLanguageBadge } from "expressive-code-language-badge"; /* Language Badge */
import katex from "katex";
import {
	createDevContentBridge,
	runFriendsReciprocalScript,
} from "./scripts/dev-content-bridge";
import "katex/dist/contrib/mhchem.mjs"; // 加载 mhchem 扩展
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeCallouts from "rehype-callouts";
import rehypeCodeGroup from "rehype-code-group"; /* Tab 代码块 */
import rehypeComponents from "rehype-components"; /* Render the custom directive content */
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkAdmonitionToBlockquoteCallout from "remark-admonition-to-blockquote-callout";
import remarkDirective from "remark-directive"; /* Handle directives */
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import {
	expressiveCodeConfig,
	fontConfig,
	fontsList,
	mermaidConfig,
	plantumlConfig,
	siteConfig,
} from "./src/config";
import I18nKey from "./src/i18n/i18nKey";
import { i18n } from "./src/i18n/translation";
import { GithubCardComponent } from "./src/plugins/rehype-component-github-card.mjs";
import { rehypeDiagramPanZoom } from "./src/plugins/rehype-diagram-panzoom.mjs";
import rehypeEmailProtection from "./src/plugins/rehype-email-protection.mjs";
import rehypeExternalLinks from "./src/plugins/rehype-external-links.mjs";
import rehypeFigure from "./src/plugins/rehype-figure.mjs";
import rehypeImageReferrerPolicy from "./src/plugins/rehype-image-referrerpolicy.mjs";
import { rehypeMermaid } from "./src/plugins/rehype-mermaid.mjs";
import { rehypePlantuml } from "./src/plugins/rehype-plantuml.mjs";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "./src/plugins/remark-excerpt.js";
import { remarkImageGrid } from "./src/plugins/remark-image-grid.js";
import { remarkMermaid } from "./src/plugins/remark-mermaid.js";
import { remarkPlantuml } from "./src/plugins/remark-plantuml.js";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.mjs";
import { remarkWikiLink } from "./src/plugins/remark-wiki-link.js";
import { collectUsedFontCssVars } from "./src/utils/fontHelper";
import { getContentLastmodMap } from "./src/utils/sitemapHelper";

if (process.env.NODE_ENV === "development") {
	setMaxListeners(20);
}

const adapter = process.env.CF_WORKERS
	? cloudflare({
			prerenderEnvironment: "node",
		})
	: undefined;

// 进程内唯一开发期双仓受管桥接（所有开发写 API 与 contentRepoWatcher 共用单一异步串行队列与指纹防抖）
let sharedBridgeReloadTarget = null;
const devContentBridge = createDevContentBridge({
	onConfigReload: (destFilePath) => {
		sharedBridgeReloadTarget?.ws.send({
			type: "full-reload",
			triggeredBy: destFilePath.replace(/\\/g, "/"),
		});
	},
});

// Vite 插件：本地开发环境下处理友链审查裁决与自检巡检请求，避免纯静态模式限制
function friendsAuditDevApiPlugin() {
	return {
		name: "vite-plugin-friends-audit-api",
		configureServer(server) {
			sharedBridgeReloadTarget = server;
			server.middlewares.use((req, res, next) => {
				const url = req.url?.split("?")[0];
				if (url !== "/api/friends-audit" && url !== "/api/friends-audit/") {
					return next();
				}
				if (req.method !== "POST") {
					return next();
				}

				// 严格限制仅允许本地来源调用，杜绝第三方恶意网页跨域 CSRF 触发命令
				const origin = req.headers.origin || req.headers.referer;
				if (origin) {
					try {
						const originUrl = new URL(origin);
						const isLocal =
							originUrl.hostname === "localhost" ||
							originUrl.hostname === "127.0.0.1" ||
							originUrl.hostname === "::1" ||
							originUrl.hostname === "[::1]";
						if (!isLocal) {
							res.statusCode = 403;
							return res.end(
								JSON.stringify({
									error: "Forbidden: Cross-origin requests not allowed",
								}),
							);
						}
					} catch {
						res.statusCode = 403;
						return res.end(
							JSON.stringify({ error: "Forbidden: Invalid origin" }),
						);
					}
				}

				let bodyStr = "";
				req.on("data", (chunk) => {
					bodyStr += chunk;
				});
				req.on("end", async () => {
					res.setHeader("Content-Type", "application/json");
					try {
						const body = JSON.parse(bodyStr || "{}");
						const { action, siteurl, decision } = body;
						const auditFile = path.resolve("src/constants/friends-audit.json");

						// 1. 全站自检巡检动作：跨平台无 shell 调用巡检脚本（C-4 + P1-3 透传失败状态）
						if (action === "run-full-check") {
							const fullResult = await runFriendsReciprocalScript({
								repoRoot: process.cwd(),
							});
							if (!fullResult.ok) {
								res.statusCode = 500;
								return res.end(
									JSON.stringify({
										success: false,
										error: fullResult.error,
									}),
								);
							}
							let auditData = {};
							if (fs.existsSync(auditFile)) {
								try {
									auditData = JSON.parse(fs.readFileSync(auditFile, "utf-8"));
								} catch {}
							}
							const total = Object.keys(auditData).length;
							const pending = Object.values(auditData).filter(
								(r) => r.decision === "pending",
							).length;
							const normal = Object.values(auditData).filter(
								(r) => r.decision === "normal",
							).length;
							res.statusCode = 200;
							return res.end(
								JSON.stringify({
									success: true,
									summary: { total, pending, normal },
								}),
							);
						}

						// 2. 单站现场重测动作：直接复用统一巡检脚本的单站探测引擎（C-4：数组参数防注入与 Windows ENOENT）
						if (action === "probe-single") {
							const trimmedSiteUrl =
								typeof siteurl === "string" ? siteurl.trim() : "";
							if (!trimmedSiteUrl) {
								res.statusCode = 400;
								return res.end(JSON.stringify({ error: "Missing siteurl" }));
							}
							const probeResult = await runFriendsReciprocalScript({
								repoRoot: process.cwd(),
								siteurl: trimmedSiteUrl,
								targetUrl: body.targetUrl ? String(body.targetUrl) : undefined,
							});
							let auditData = {};
							if (fs.existsSync(auditFile)) {
								try {
									auditData = JSON.parse(fs.readFileSync(auditFile, "utf-8"));
								} catch {}
							}
							res.statusCode = probeResult.ok ? 200 : 500;
							return res.end(
								JSON.stringify({
									success: probeResult.ok,
									siteurl: trimmedSiteUrl,
									record: auditData[trimmedSiteUrl] || null,
									error: probeResult.ok ? undefined : probeResult.error,
								}),
							);
						}

						// 3. 修改自定义友链地址
						if (action === "save-target-url") {
							if (!siteurl || !body.targetUrl) {
								res.statusCode = 400;
								return res.end(
									JSON.stringify({ error: "Missing siteurl or targetUrl" }),
								);
							}
							let auditData = {};
							if (fs.existsSync(auditFile)) {
								try {
									auditData = JSON.parse(fs.readFileSync(auditFile, "utf-8"));
								} catch {}
							}
							const prev = auditData[siteurl] || {
								missingCount: 0,
								failCount: 0,
								lastChecked: "",
								lastStatus: "found",
								decision: "normal",
							};
							auditData[siteurl] = {
								...prev,
								targetUrl: body.targetUrl.trim(),
							};
							fs.writeFileSync(
								auditFile,
								JSON.stringify(auditData, null, "\t"),
								"utf-8",
							);
							res.statusCode = 200;
							return res.end(
								JSON.stringify({
									success: true,
									siteurl,
									targetUrl: body.targetUrl.trim(),
								}),
							);
						}

						// 4. 本地添加新友链动作：严格经 dev-content-bridge 写绑定内容仓并同步主仓受管清单，绝不双写或回落改主仓模板
						if (action === "add-friend") {
							const result = await devContentBridge.addFriendToContentSource({
								title: String(body.title || ""),
								desc: body.desc ? String(body.desc) : "",
								siteurl: String(siteurl || ""),
								imgurl: body.imgurl ? String(body.imgurl) : "",
								tags: Array.isArray(body.tags) ? body.tags : undefined,
								friendPageUrl: body.friendPageUrl
									? String(body.friendPageUrl)
									: "",
								addedAt: body.addedAt ? String(body.addedAt) : undefined,
							});
							res.statusCode = result.status;
							if (!result.ok) {
								return res.end(
									JSON.stringify({
										error: result.error,
										reason: result.reason,
									}),
								);
							}
							return res.end(
								JSON.stringify({
									success: true,
									message: result.message,
									data: result.data,
								}),
							);
						}

						// 3. 人工裁决状态写入
						if (!siteurl || !decision) {
							res.statusCode = 400;
							return res.end(JSON.stringify({ error: "Missing parameters" }));
						}

						let auditData = {};
						if (fs.existsSync(auditFile)) {
							try {
								auditData = JSON.parse(fs.readFileSync(auditFile, "utf-8"));
							} catch {
								auditData = {};
							}
						}

						const prev = auditData[siteurl] || {
							missingCount: 0,
							failCount: 0,
							lastChecked: new Date().toISOString(),
							lastStatus: "found",
							decision: "normal",
						};

						auditData[siteurl] = {
							...prev,
							decision,
							decisionTime: new Date().toISOString(),
						};

						if (decision === "whitelisted") {
							auditData[siteurl].missingCount = 0;
							auditData[siteurl].failCount = 0;
							auditData[siteurl].protectedCount = 0;
						}

						fs.writeFileSync(
							auditFile,
							JSON.stringify(auditData, null, "\t"),
							"utf-8",
						);

						res.statusCode = 200;
						res.end(
							JSON.stringify({
								success: true,
								siteurl,
								decision,
								record: auditData[siteurl],
							}),
						);
					} catch (e) {
						res.statusCode = 500;
						res.end(JSON.stringify({ error: e.message, stack: e.stack }));
					}
				});
			});
		},
	};
}

// Vite 插件：本地开发环境下处理壁纸预设色相保存请求，直接写入项目配置文件
function wallpaperHuePresetsDevApiPlugin() {
	return {
		name: "vite-plugin-wallpaper-hue-presets-api",
		configureServer(server) {
			sharedBridgeReloadTarget = server;
			server.middlewares.use((req, res, next) => {
				const url = req.url?.split("?")[0];
				if (
					url !== "/api/wallpaper-hue-presets" &&
					url !== "/api/wallpaper-hue-presets/"
				) {
					return next();
				}
				if (req.method !== "POST" && req.method !== "GET") {
					return next();
				}

				const origin = req.headers.origin || req.headers.referer;
				if (origin) {
					try {
						const originUrl = new URL(origin);
						const isLocal =
							originUrl.hostname === "localhost" ||
							originUrl.hostname === "127.0.0.1" ||
							originUrl.hostname === "::1" ||
							originUrl.hostname === "[::1]";
						if (!isLocal) {
							res.statusCode = 403;
							return res.end(
								JSON.stringify({
									error: "Forbidden: Cross-origin requests not allowed",
								}),
							);
						}
					} catch {
						res.statusCode = 403;
						return res.end(
							JSON.stringify({ error: "Forbidden: Invalid origin" }),
						);
					}
				}

				if (req.method === "GET") {
					const readResult =
						devContentBridge.readWallpaperHuePresetsFromContentSource();
					res.setHeader("Content-Type", "application/json");
					res.statusCode = readResult.status;
					if (!readResult.ok) {
						return res.end(
							JSON.stringify({
								error: readResult.error,
								reason: readResult.reason,
							}),
						);
					}
					return res.end(
						JSON.stringify({
							success: true,
							presets: readResult.presets,
							version: readResult.version,
							source: readResult.source,
						}),
					);
				}

				let bodyStr = "";
				req.on("data", (chunk) => {
					bodyStr += chunk;
				});
				req.on("end", async () => {
					res.setHeader("Content-Type", "application/json");
					try {
						const body = JSON.parse(bodyStr || "{}");
						const saveResult =
							await devContentBridge.saveWallpaperHuePresetsToContentSource(
								body.presets,
								{
									baseVersion: body.baseVersion,
									basePresets: body.basePresets,
								},
							);
						res.statusCode = saveResult.status;
						if (!saveResult.ok) {
							return res.end(
								JSON.stringify({
									error: saveResult.error,
									reason: saveResult.reason,
									currentVersion: saveResult.currentVersion,
									currentPresets: saveResult.currentPresets,
									conflictingKeys: saveResult.conflictingKeys,
								}),
							);
						}
						return res.end(
							JSON.stringify({
								success: true,
								count: saveResult.count,
								updatedFiles: saveResult.updatedFiles,
								version: saveResult.version,
								presets: saveResult.presets,
								merged: saveResult.merged,
							}),
						);
					} catch (e) {
						res.statusCode = 500;
						return res.end(JSON.stringify({ error: String(e) }));
					}
				});
			});
		},
	};
}

// Vite 插件：本地开发环境下处理聊天室四栏壁纸库上传与固定参数保存，写入内容仓 chatConfig.ts
function chatWallpapersDevApiPlugin() {
	const checkLocalOrigin = (req, res) => {
		const origin = req.headers.origin || req.headers.referer;
		if (!origin) return true;
		try {
			const originUrl = new URL(origin);
			const isLocal =
				originUrl.hostname === "localhost" ||
				originUrl.hostname === "127.0.0.1" ||
				originUrl.hostname === "::1" ||
				originUrl.hostname === "[::1]";
			if (!isLocal) {
				res.statusCode = 403;
				res.end(
					JSON.stringify({
						error: "Forbidden: Cross-origin requests not allowed",
					}),
				);
				return false;
			}
			return true;
		} catch {
			res.statusCode = 403;
			res.end(JSON.stringify({ error: "Forbidden: Invalid origin" }));
			return false;
		}
	};

	const readJsonBody = (req, maxBytes = 32 * 1024 * 1024) =>
		new Promise((resolve, reject) => {
			const chunks = [];
			let total = 0;
			req.on("data", (chunk) => {
				total += chunk.length;
				if (total > maxBytes) {
					reject(new Error("Payload too large"));
					return;
				}
				chunks.push(chunk);
			});
			req.on("end", () => {
				try {
					const raw = Buffer.concat(chunks).toString("utf-8");
					resolve(JSON.parse(raw || "{}"));
				} catch (err) {
					reject(err);
				}
			});
			req.on("error", reject);
		});

	return {
		name: "vite-plugin-chat-wallpapers-api",
		configureServer(server) {
			sharedBridgeReloadTarget = server;
			server.middlewares.use(async (req, res, next) => {
				const url = req.url?.split("?")[0];
				const isSaveConfig =
					url === "/api/chat-wallpapers" || url === "/api/chat-wallpapers/";
				const isUpload =
					url === "/api/chat-wallpapers/upload" ||
					url === "/api/chat-wallpapers/upload/";
				if (!isSaveConfig && !isUpload) return next();
				if (isSaveConfig && req.method === "GET") {
					if (!checkLocalOrigin(req, res)) return;
					const readRes =
						devContentBridge.readChatWallpapersFromContentSource();
					res.setHeader("Content-Type", "application/json");
					res.statusCode = readRes.status;
					if (!readRes.ok) {
						return res.end(
							JSON.stringify({
								error: readRes.error,
								reason: readRes.reason,
							}),
						);
					}
					return res.end(
						JSON.stringify({
							success: true,
							wallpapers: readRes.wallpapers,
							version: readRes.version,
							source: readRes.source,
						}),
					);
				}
				if (req.method !== "POST") return next();
				if (!checkLocalOrigin(req, res)) return;

				res.setHeader("Content-Type", "application/json");
				try {
					if (isUpload) {
						const body = await readJsonBody(req);
						const uploadRes =
							await devContentBridge.uploadChatWallpaperToContentSource({
								slot: String(body.slot || ""),
								name: body.name ? String(body.name) : undefined,
								filename: body.filename ? String(body.filename) : undefined,
								dataUrl: String(body.dataUrl || ""),
								transform: body.transform || {},
								...(body.retryUploadId !== undefined
									? { retryUploadId: body.retryUploadId }
									: {}),
							});
						res.statusCode = uploadRes.status;
						if (!uploadRes.ok) {
							return res.end(
								JSON.stringify({
									error: uploadRes.error,
									reason: uploadRes.reason,
									retryUploadId: uploadRes.retryUploadId,
								}),
							);
						}
						return res.end(
							JSON.stringify({ success: true, item: uploadRes.item }),
						);
					}

					const body = await readJsonBody(req, 2 * 1024 * 1024);
					const saveRes =
						await devContentBridge.saveChatWallpapersConfigToContentSource(
							body.wallpapers,
							{
								baseVersion: body.baseVersion,
								baseWallpapers: body.baseWallpapers,
							},
						);
					res.statusCode = saveRes.status;
					if (!saveRes.ok) {
						return res.end(
							JSON.stringify({
								error: saveRes.error,
								reason: saveRes.reason,
								currentVersion: saveRes.currentVersion,
								currentWallpapers: saveRes.currentWallpapers,
								conflicts: saveRes.conflicts,
							}),
						);
					}
					return res.end(
						JSON.stringify({
							success: true,
							version: saveRes.version,
							merged: saveRes.merged,
							wallpapers: saveRes.wallpapers,
						}),
					);
				} catch (e) {
					res.statusCode = 500;
					return res.end(JSON.stringify({ error: String(e) }));
				}
			});
		},
	};
}

// Vite 插件：记录开发服务器运行锁，在服务退出时自动清理，防止多实例冲突
function devServerLockPlugin() {
	return {
		name: "vite-plugin-dev-server-lock",
		configureServer(server) {
			const lockPath = path.resolve(".dev.lock");
			const port = server.config.server.port || 4321;
			try {
				fs.writeFileSync(
					lockPath,
					JSON.stringify(
						{
							pid: process.pid,
							port,
							startTime: new Date().toISOString(),
							cwd: process.cwd(),
						},
						null,
						2,
					),
					"utf8",
				);
			} catch {}

			const cleanup = () => {
				try {
					if (fs.existsSync(lockPath)) {
						const raw = fs.readFileSync(lockPath, "utf8");
						const data = JSON.parse(raw);
						if (data.pid === process.pid) {
							fs.unlinkSync(lockPath);
						}
					}
				} catch {}
			};

			server.httpServer?.once("close", cleanup);
			process.once("exit", cleanup);
			process.once("SIGINT", () => {
				cleanup();
				process.exit(0);
			});
			process.once("SIGTERM", () => {
				cleanup();
				process.exit(0);
			});
		},
	};
}

// Vite 插件：本地开发时实时监听私有内容仓，统一经 dev-content-bridge 串行走受管物化清单同步
function contentRepoWatcher() {
	return {
		name: "vite-plugin-content-repo-watcher",
		configureServer(server) {
			sharedBridgeReloadTarget = server;
			const watcherHandle = devContentBridge.createManagedContentWatcherHandler(
				{
					onConfigReload: (destFilePath) => {
						server.ws.send({
							type: "full-reload",
							triggeredBy: destFilePath.replace(/\\/g, "/"),
						});
					},
				},
			);
			if (!watcherHandle.contentDir) {
				return;
			}

			server.watcher.add(watcherHandle.contentDir);
			server.watcher.on("change", (filePath) =>
				watcherHandle.handleEvent("change", filePath),
			);
			server.watcher.on("add", (filePath) =>
				watcherHandle.handleEvent("add", filePath),
			);
			server.watcher.on("unlink", (filePath) =>
				watcherHandle.handleEvent("unlink", filePath),
			);
			server.httpServer?.once("close", () => {
				watcherHandle.dispose();
				if (sharedBridgeReloadTarget === server) {
					sharedBridgeReloadTarget = null;
				}
			});
		},
	};
}

/**
 * 开发扩展样例虚拟模块桥梁（virtual:lengxi-dev-themes）：
 * - 生产构建（command === "build"）输出零引用空实现，确保 src/themes/dev/* 与 Cinema*.svelte 零字节进入生产包；
 * - 本地开发（command === "serve"）仅同步重导出 100% 纯 TS 的 declarations.ts（零 .svelte / .css 边），
 *   彻底避免 Astro SSR crawlGraph 在干净页面注入开发样例样式。
 */
function devThemesVirtualPlugin() {
	const virtualId = "virtual:lengxi-dev-themes";
	const resolvedId = `\0${virtualId}`;
	let isBuild = false;
	return {
		name: "lengxi-dev-themes-virtual",
		configResolved(config) {
			isBuild = config.command === "build";
		},
		resolveId(id) {
			if (id === virtualId) return resolvedId;
		},
		load(id) {
			if (id !== resolvedId) return;
			if (isBuild) {
				return [
					"export const DEV_FAMILY_DEFINITIONS = [];",
					"export const DEV_FAMILIES_WITH_CUSTOM_CHROME = [];",
					"export const DEV_EXTENSION_THEME_DECLARATIONS = [];",
					'export const DEV_THEMES_STORAGE_KEY = "lengxi-dev-themes";',
					"export function isDevThemesEnabledInBrowser() { return false; }",
				].join("\n");
			}
			return 'export * from "/src/themes/dev/declarations.ts";';
		},
	};
}

// https://astro.build/config
export default defineConfig({
	site: siteConfig.site_url,

	base: "/",
	trailingSlash: "always",

	redirects: {
		// 动态路由迁移：旧 moments 路径 301 重定向至新 dynamic 路径
		"/moments": "/dynamic",
	},

	// 字体配置 - 只加载实际使用的字体，跳过未引用的以加快构建
	fonts: (() => {
		// 禁用字体功能时直接返回空数组，跳过 Astro Font API 集成
		if (!fontConfig.enable) return [];

		const used = collectUsedFontCssVars(fontConfig);
		return fontsList
			.filter((f) => used.has(f.cssVariable))
			.map((f) => {
				let provider;
				switch (f.provider) {
					case "google":
						provider = fontProviders.google();
						break;
					case "fontsource":
						provider = fontProviders.fontsource();
						break;
					case "local":
						provider = fontProviders.local();
						break;
					case "bunny":
						provider = fontProviders.bunny();
						break;
					case "fontshare":
						provider = fontProviders.fontshare();
						break;
					case "npm":
						provider = fontProviders.npm();
						break;
					default:
						provider = f.provider;
				}
				return { ...f, provider };
			});
	})(),

	adapter,

	// 图像优化配置
	image: {
		// 组件可自行传入 layout/widths；这里只控制 Markdown 正文图片
		layout: "none",
	},

	integrations: [
		swup({
			theme: false,
			animationClass: "transition-swup-", // see https://swup.js.org/options/#animationselector
			// the default value `transition-` cause transition delay
			// when the Tailwind class `transition-all` is used
			containers: [
				"#banner-overlay-container",
				"#banner-dim-container",
				"#swup-container",
				"#left-sidebar-dynamic",
				"#right-sidebar-dynamic",
				"#floating-toc-wrapper",
			],
			smoothScrolling: false,
			loadOnIdle: false,
			cache: true,
			preload: { hover: true, visible: false },
			accessibility: true,
			updateHead: {
				awaitAssets: true,
				persistAssets: true, // 跨页保留 CSS/JS 资源标签，避免移除再重插导致 FOUC
				persistTags: false,
			},
			updateBodyClass: false,
			globalInstance: true,
			// 滚动相关配置优化
			resolveUrl: (url) => url,
			animateHistoryBrowsing: false,
			skipPopStateHandling: (event) => {
				// 跳过锚点链接的处理，让浏览器原生处理
				return event.state?.url?.includes("#");
			},
		}),
		icon({
			include: {
				"material-symbols": ["*"],
				"fa7-brands": ["*"],
				"fa7-regular": ["*"],
				"fa7-solid": ["*"],
				"simple-icons": ["*"],
				mdi: ["*"],
				mingcute: ["*"],
			},
		}),
		expressiveCode({
			themes: [expressiveCodeConfig.darkTheme, expressiveCodeConfig.lightTheme],
			useDarkModeMediaQuery: false,
			themeCssSelector: (theme) => `[data-theme='${theme.name}']`,
			plugins: [
				// pluginLanguageBadge 配置 - 从expressiveCodeConfig读取设置
				...(expressiveCodeConfig.pluginLanguageBadge?.enable === true
					? [pluginLanguageBadge()]
					: []),
				// pluginLanguageLogo 配置 - 从expressiveCodeConfig读取设置
				...(expressiveCodeConfig.pluginLanguageLogo?.enable === true
					? [
							pluginLanguageLogo({
								color: expressiveCodeConfig.pluginLanguageLogo.color ?? "mono",
								excludedLangs:
									expressiveCodeConfig.pluginLanguageLogo.excludedLangs ?? [],
							}),
						]
					: []),
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				// pluginCollapsible 配置 - 从expressiveCodeConfig读取设置，使用i18n文本
				...(expressiveCodeConfig.pluginCollapsible?.enable === true
					? [
							pluginCollapsible({
								lineThreshold:
									expressiveCodeConfig.pluginCollapsible.lineThreshold || 15,
								previewLines:
									expressiveCodeConfig.pluginCollapsible.previewLines || 8,
								defaultCollapsed:
									expressiveCodeConfig.pluginCollapsible.defaultCollapsed ??
									true,
								expandButtonText: i18n(I18nKey.codeCollapsibleShowMore),
								collapseButtonText: i18n(I18nKey.codeCollapsibleShowLess),
								expandedAnnouncement: i18n(I18nKey.codeCollapsibleExpanded),
								collapsedAnnouncement: i18n(I18nKey.codeCollapsibleCollapsed),
							}),
						]
					: []),
			],
			defaultProps: {
				wrap: false,
				overridesByLang: {
					shellsession: {
						showLineNumbers: false,
					},
				},
			},
			styleOverrides: {
				borderRadius: "0.75rem",
				codeFontSize: "0.875rem",
				codeFontFamily:
					"var(--font-code, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace)",
				codeLineHeight: "1.5rem",
				frames: {},
				textMarkers: {
					delHue: 0,
					insHue: 180,
					markHue: 250,
				},
				languageBadge: {
					fontSize: "0.75rem",
					fontWeight: "bold",
					borderRadius: "0.25rem",
					opacity: "1",
					borderWidth: "0px",
					borderColor: "transparent",
				},
			},
			frames: {
				// 保留原生复制按钮，外观由 src/styles/expressive-code.css 覆盖成主题风格
				showCopyToClipboardButton: true,
			},
		}),
		svelte(),
		sitemap({
			serialize: (() => {
				let cachedMap = null;
				return (item) => {
					if (!cachedMap) {
						cachedMap = getContentLastmodMap();
					}
					const url = new URL(item.url);
					const pathname = url.pathname;
					const decodedPathname = decodeURI(pathname);
					const realDate =
						cachedMap.dates.get(pathname) ||
						cachedMap.dates.get(decodedPathname);

					if (pathname === "/" || pathname === "") {
						item.changefreq = "daily";
						item.priority = 1.0;
						if (cachedMap.latestPostDate) {
							item.lastmod = cachedMap.latestPostDate;
						} else {
							delete item.lastmod;
						}
					} else if (
						pathname.startsWith("/posts/") ||
						pathname.startsWith("/projects/")
					) {
						item.changefreq = "weekly";
						item.priority = 0.8;
						if (realDate) {
							item.lastmod = realDate;
						} else {
							delete item.lastmod;
						}
					} else {
						item.changefreq = "monthly";
						item.priority = 0.5;
						// 静态页面不伪报当前构建时间，保持 Google 对 sitemap 的权威信任
						delete item.lastmod;
					}
					return item;
				};
			})(),
			filter: (page) => {
				// 根据页面开关配置过滤sitemap
				const url = new URL(page);
				const pathname = url.pathname;
				// 动态页评论嵌入页仅供 iframe 内部调用，不应进 sitemap
				if (pathname === "/dynamic/comments/") {
					return false;
				}
				if (pathname === "/dynamic/" && !siteConfig.pages.dynamic) {
					return false;
				}
				if (
					(pathname === "/projects/" || pathname.startsWith("/projects/")) &&
					!siteConfig.pages.projects
				) {
					return false;
				}
				if (pathname === "/devices/" && !siteConfig.pages.devices) {
					return false;
				}
				if (pathname === "/timeline/" && !siteConfig.pages.timeline) {
					return false;
				}
				if (pathname.startsWith("/gallery/") && !siteConfig.pages.gallery) {
					return false;
				}
				if (pathname === "/friends/" && !siteConfig.pages.friends) {
					return false;
				}
				if (pathname === "/guestbook/" && !siteConfig.pages.guestbook) {
					return false;
				}
				if (pathname === "/booknav/" && !siteConfig.pages.booknav) {
					return false;
				}
				if (pathname === "/bilibili/" && !siteConfig.pages.bilibili) {
					return false;
				}
				if (pathname === "/bangumi/" && !siteConfig.pages.bangumi) {
					return false;
				}
				if (pathname === "/vndb/" && !siteConfig.pages.vndb) {
					return false;
				}
				if (pathname === "/myanimelist/" && !siteConfig.pages.mal) {
					return false;
				}
				if (pathname === "/sponsor/" && !siteConfig.pages.sponsor) {
					return false;
				}
				return true;
			},
		}),
		mdx(),
	],
	markdown: {
		processor: unified({
			remarkPlugins: [
				...(siteConfig.post.rehypeCallouts.enablePythonMarkdownAdmonitions !==
				false
					? [remarkAdmonitionToBlockquoteCallout]
					: []),
				remarkMath,
				remarkReadingTime,
				remarkWikiLink,
				remarkImageGrid,
				remarkExcerpt,
				remarkDirective,
				remarkSectionize,
				parseDirectiveNode,
				remarkMermaid,
				[remarkPlantuml, plantumlConfig],
			],
			rehypePlugins: [
				[rehypeKatex, { katex }],
				[rehypeCallouts, { theme: siteConfig.post.rehypeCallouts.theme }],
				rehypeSlug,
				rehypeCodeGroup,
				[rehypeMermaid, mermaidConfig],
				rehypePlantuml,
				rehypeDiagramPanZoom,
				rehypeFigure,
				[
					rehypeImageReferrerPolicy,
					{ domains: siteConfig.imageOptimization?.noReferrerDomains || [] },
				],
				[rehypeExternalLinks, { siteUrl: siteConfig.site_url }],
				[rehypeEmailProtection, { method: "base64" }], // 邮箱保护插件，支持 'base64' 或 'rot13'
				[
					rehypeComponents,
					{
						components: {
							github: GithubCardComponent,
						},
					},
				],
				[
					rehypeAutolinkHeadings,
					{
						behavior: "append",
						properties: {
							className: ["anchor"],
						},
						content: {
							type: "element",
							tagName: "span",
							properties: {
								className: ["anchor-icon"],
								"data-pagefind-ignore": true,
							},
							children: [
								{
									type: "text",
									value: "#",
								},
							],
						},
					},
				],
			],
		}),
	},
	vite: {
		plugins: [
			tailwindcss(),
			devThemesVirtualPlugin(),
			contentRepoWatcher(),
			devServerLockPlugin(),
			friendsAuditDevApiPlugin(),
			wallpaperHuePresetsDevApiPlugin(),
			chatWallpapersDevApiPlugin(),
		],
		server: {
			watch: {
				ignored: ["**/package/**", "**/Firefly-docs/**"],
			},
		},
		optimizeDeps: {
			include: ["marked", "@fancyapps/ui"],
		},
		resolve: {
			dedupe: ["svelte"],
			alias: {
				"@rehype-callouts-theme": `rehype-callouts/theme/${siteConfig.post.rehypeCallouts.theme}`,
			},
		},
		build: {
			minify: "esbuild",
			esbuildOptions: {
				minify: true,
				// 删除 debugger 语句；console.log / console.debug 无副作用，未使用返回值时会被 dead code elimination 移除，
				// console.warn / console.error 保留，确保生产环境出错时仍有日志可查
				drop: ["debugger"],
				pure: ["console.log", "console.debug"],
			},
			rollupOptions: {
				onwarn(warning, warn) {
					// temporarily suppress this warning
					if (
						warning.message.includes("is dynamically imported by") &&
						warning.message.includes("but also statically imported by")
					) {
						return;
					}
					warn(warning);
				},
			},
			// CSS 优化
			cssCodeSplit: true,
			cssMinify: "esbuild",
			assetsInlineLimit: 4096,
		},
	},
});
