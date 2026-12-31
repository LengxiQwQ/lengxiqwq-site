/**
 * 浏览器边缘色与 color-scheme 统一协调器（纯核心模块，零 UI 组件依赖）：
 * - 统一读取页面边缘实色并转为 sRGB，兼容不识别 OKLCH 的浏览器 theme-color 标签；
 * - 消费中立语义色 `--site-edge-bg` / `--site-canvas`（兼容 `--chat-edge-bg` / `--mj-bg` / `--page-bg`）；
 * - 订阅 `lengxi:theme-skin-loaded` 确保异步皮肤 CSS 注入后立即重采边缘色；
 * - 通过 `Symbol.for` 幂等保护，确保全文档仅注册唯一监听实例。
 */

const BROWSER_CHROME_INIT_KEY = Symbol.for("lengxi.browserChrome.v2");

let probeCanvas: HTMLCanvasElement | null = null;
let probeContext: CanvasRenderingContext2D | null = null;
let themeProbe: HTMLSpanElement | null = null;

function getProbeContext(): CanvasRenderingContext2D | null {
	if (typeof document === "undefined") return null;
	if (!probeContext) {
		probeCanvas = document.createElement("canvas");
		probeCanvas.width = 1;
		probeCanvas.height = 1;
		probeContext = probeCanvas.getContext("2d", { willReadFrequently: true });
	}
	return probeContext;
}

function getThemeProbe(): HTMLSpanElement | null {
	if (typeof document === "undefined" || !document.body) return null;
	if (!themeProbe?.isConnected) {
		themeProbe = document.createElement("span");
		themeProbe.setAttribute("aria-hidden", "true");
		themeProbe.style.cssText =
			"position:fixed;width:0;height:0;pointer-events:none;visibility:hidden;contain:strict;transition:none!important;background-color:var(--chat-edge-bg,var(--page-bg))";
		document.body.append(themeProbe);
	}
	return themeProbe;
}

function resolveEdgeColorExpression(root: HTMLElement): string {
	if (root.hasAttribute("data-chat-page")) {
		return "var(--chat-edge-bg, var(--site-edge-bg, var(--site-canvas, var(--page-bg))))";
	}
	if (
		root.getAttribute("data-theme-chrome") === "persistent" ||
		root.getAttribute("data-home-theme-active") === "true"
	) {
		return "var(--site-canvas, var(--mj-bg, var(--page-bg)))";
	}
	return "var(--page-bg)";
}

export function syncBrowserTheme(): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	const scheme = root.classList.contains("dark") ? "dark" : "light";
	if (root.style.colorScheme !== scheme) root.style.colorScheme = scheme;

	const schemeMeta = document.querySelector<HTMLMetaElement>(
		'meta[name="color-scheme"]',
	);
	const supported = root.hasAttribute("data-chat-page") ? scheme : "light dark";
	if (schemeMeta && schemeMeta.content !== supported) {
		schemeMeta.content = supported;
	}

	const meta = document.querySelector<HTMLMetaElement>(
		'meta[name="theme-color"]',
	);
	const context = getProbeContext();
	if (!meta || !context) return;
	const probe = getThemeProbe();
	if (!probe) return;

	probe.style.backgroundColor = resolveEdgeColorExpression(root);
	const color = getComputedStyle(probe).backgroundColor;
	context.clearRect(0, 0, 1, 1);
	context.fillStyle = color;
	context.fillRect(0, 0, 1, 1);
	const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
	const hex = `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
	if (meta.content !== hex) meta.content = hex;
}

export function initBrowserChrome(): void {
	if (typeof window === "undefined" || typeof document === "undefined") return;
	const g = globalThis as unknown as Record<symbol, boolean | undefined>;
	if (g[BROWSER_CHROME_INIT_KEY]) return;
	g[BROWSER_CHROME_INIT_KEY] = true;

	let lastDarkState = document.documentElement.classList.contains("dark");
	let lastHueValue = document.documentElement.style.getPropertyValue("--hue");
	let lastChatHueValue =
		document.documentElement.style.getPropertyValue("--chat-hue");

	const observer = new MutationObserver((changes) => {
		const darkState = document.documentElement.classList.contains("dark");
		const hueValue = document.documentElement.style.getPropertyValue("--hue");
		const chatHueValue =
			document.documentElement.style.getPropertyValue("--chat-hue");
		const themeAttrChanged = changes.some(
			({ attributeName }) =>
				attributeName === "data-chat-page" ||
				attributeName === "data-chat-theme" ||
				attributeName === "data-site-theme" ||
				attributeName === "data-home-theme-active" ||
				attributeName === "data-theme-chrome" ||
				attributeName === "data-theme-family" ||
				attributeName === "data-theme-skin" ||
				attributeName === "data-page-kind" ||
				attributeName === "data-scroll-owner" ||
				attributeName === "data-route-mode" ||
				attributeName === "data-macaron-accent",
		);
		if (
			!themeAttrChanged &&
			darkState === lastDarkState &&
			hueValue === lastHueValue &&
			chatHueValue === lastChatHueValue
		) {
			return;
		}
		lastDarkState = darkState;
		lastHueValue = hueValue;
		lastChatHueValue = chatHueValue;
		syncBrowserTheme();
	});

	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: [
			"class",
			"style",
			"data-chat-page",
			"data-chat-theme",
			"data-site-theme",
			"data-home-theme-active",
			"data-theme-chrome",
			"data-theme-family",
			"data-theme-skin",
			"data-page-kind",
			"data-scroll-owner",
			"data-route-mode",
			"data-macaron-accent",
		],
	});

	const scheduleResyncAfterStyleInject = () => {
		requestAnimationFrame(() => {
			syncBrowserTheme();
			requestAnimationFrame(syncBrowserTheme);
		});
	};

	document.addEventListener("astro:page-load", syncBrowserTheme);
	document.addEventListener("swup:content:replace", syncBrowserTheme);
	window.addEventListener(
		"lengxi:theme-skin-loaded",
		scheduleResyncAfterStyleInject,
	);
	window.addEventListener("pageshow", syncBrowserTheme);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) syncBrowserTheme();
	});

	if (document.body) {
		syncBrowserTheme();
	} else {
		document.addEventListener("DOMContentLoaded", syncBrowserTheme, {
			once: true,
		});
	}
}
