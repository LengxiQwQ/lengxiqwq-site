import {
	DARK_MODE,
	DEFAULT_THEME,
	LIGHT_MODE,
	SYSTEM_MODE,
	WALLPAPER_BANNER,
	WALLPAPER_FULLSCREEN,
	WALLPAPER_NONE,
	WALLPAPER_OVERLAY,
} from "@constants/constants";
import { getCommittedPathname } from "@/core/selectionStore";
import type {
	FullscreenWallpaperLayout,
	LIGHT_DARK_MODE,
	WALLPAPER_MODE,
} from "@/types/config";
import {
	backgroundWallpaper,
	displaySettingsConfig,
	expressiveCodeConfig,
	sakuraConfig,
	siteConfig,
} from "../config";
import { isHomePage as checkIsHomePage } from "./layout-utils";

// Declare global functions
declare global {
	interface Window {
		initSemifullScrollDetection?: () => void;
		semifullScrollHandler?: () => void;
	}
}

export function getDefaultHue(): number {
	const fallback = String(siteConfig.themeColor.hue ?? 355);
	// 检查是否在浏览器环境中
	if (typeof document === "undefined") {
		return Number.parseInt(fallback, 10);
	}
	const configCarrier = document.getElementById("config-carrier");
	return Number.parseInt(configCarrier?.dataset.hue || fallback, 10);
}

export function getDefaultTheme(): LIGHT_DARK_MODE {
	// 如果配置文件中设置了 defaultMode，使用配置的值
	// 否则使用 DEFAULT_THEME（向后兼容）
	return siteConfig.themeColor.defaultMode ?? DEFAULT_THEME;
}

// 获取系统主题
export function getSystemTheme(): LIGHT_DARK_MODE {
	if (typeof window === "undefined") {
		return LIGHT_MODE;
	}
	return window.matchMedia("(prefers-color-scheme: dark)").matches
		? DARK_MODE
		: LIGHT_MODE;
}

// 解析主题（如果是system模式，则获取系统主题）
export function resolveTheme(theme: LIGHT_DARK_MODE): LIGHT_DARK_MODE {
	if (theme === SYSTEM_MODE) {
		return getSystemTheme();
	}
	return theme;
}

const SESSION_STORAGE_FALLBACK_KEY = Symbol.for(
	"lengxi.sessionStorageFallback.v1",
);

function getSessionStorageFallback(): Map<string, string | null> | null {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return null;
	}
	const g = globalThis as Record<
		symbol,
		Map<string, string | null> | undefined
	>;
	if (!g[SESSION_STORAGE_FALLBACK_KEY]) {
		g[SESSION_STORAGE_FALLBACK_KEY] = new Map<string, string | null>();
	}
	return g[SESSION_STORAGE_FALLBACK_KEY];
}

export function resetSessionStorageFallback(): void {
	getSessionStorageFallback()?.clear();
}

function getSafeLocalStorage(): Storage | null {
	try {
		if (typeof globalThis === "undefined") return null;
		const storage = (globalThis as { localStorage?: Storage }).localStorage;
		if (!storage || typeof storage.getItem !== "function") {
			return null;
		}
		return storage;
	} catch {
		return null;
	}
}

export function safeGetStorageItem(key: string): string | null {
	const fallback = getSessionStorageFallback();
	if (fallback?.has(key)) {
		return fallback.get(key) ?? null;
	}
	try {
		const storage = getSafeLocalStorage();
		if (!storage) return null;
		return storage.getItem(key);
	} catch {
		return fallback?.get(key) ?? null;
	}
}

export function safeSetStorageItem(key: string, value: string): void {
	const fallback = getSessionStorageFallback();
	try {
		const storage = getSafeLocalStorage();
		if (!storage || typeof storage.setItem !== "function") {
			fallback?.set(key, value);
			return;
		}
		storage.setItem(key, value);
		fallback?.delete(key);
	} catch {
		// 隐私模式或存储配额受限时保留当前会话内存态，确保切页与设置读取不丢当次选择
		fallback?.set(key, value);
	}
}

export function safeRemoveStorageItem(key: string): void {
	const fallback = getSessionStorageFallback();
	try {
		const storage = getSafeLocalStorage();
		if (!storage || typeof storage.removeItem !== "function") {
			fallback?.set(key, null);
			return;
		}
		storage.removeItem(key);
		fallback?.delete(key);
	} catch {
		// 隐私模式或存储受限时在当前会话标记为已移除
		fallback?.set(key, null);
	}
}

export function getHue(): number {
	// 优先读取当前 DOM 树上已生效的 CSS 变量，确保首屏首帧秒开对齐
	if (typeof window !== "undefined" && typeof document !== "undefined") {
		const docHue = document.documentElement?.style?.getPropertyValue("--hue");
		if (docHue?.trim()) {
			const parsed = Number.parseInt(docHue.trim(), 10);
			if (!Number.isNaN(parsed)) return parsed;
		}
	}
	const stored = safeGetStorageItem("hue");
	if (!stored || stored === "165") {
		return getDefaultHue();
	}
	const parsed = Number.parseInt(stored, 10);
	return Number.isNaN(parsed) ? getDefaultHue() : parsed;
}

export function setHue(hue: number): void {
	// 先检查是否在浏览器环境
	if (typeof window === "undefined" || typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("hue", String(hue));
	const r = document.querySelector(":root") as HTMLElement;
	if (!r) {
		return;
	}
	r.style.setProperty("--hue", String(hue));
}

export type ThemeHueMode = "custom" | "auto" | "preset";

export function getThemeHueMode(): ThemeHueMode {
	const stored = safeGetStorageItem("themeHueMode");
	if (stored === "custom" || stored === "auto" || stored === "preset") {
		return stored;
	}
	// 向后兼容：检查历史设置项 followWallpaperHue
	const follow = safeGetStorageItem("followWallpaperHue");
	if (follow === "false") {
		return "custom";
	}
	return "preset";
}

export function setThemeHueMode(mode: ThemeHueMode): void {
	if (typeof window === "undefined") {
		return;
	}
	safeSetStorageItem("themeHueMode", mode);
	// 保持原字段同步以便向后兼容
	const follow = mode !== "custom";
	safeSetStorageItem("followWallpaperHue", String(follow));

	window.dispatchEvent(
		new CustomEvent("themeHueModeChange", { detail: { mode } }),
	);
	window.dispatchEvent(
		new CustomEvent("followWallpaperHueChange", { detail: { enable: follow } }),
	);
}

export function getFollowWallpaperHue(): boolean {
	return getThemeHueMode() !== "custom";
}

export function setFollowWallpaperHue(enable: boolean): void {
	setThemeHueMode(enable ? "preset" : "custom");
}

export function getWallpaperHuePresets(): Record<string, number> {
	const stored = safeGetStorageItem("wallpaperHuePresets");
	if (!stored) {
		return {};
	}
	try {
		const parsed: unknown = JSON.parse(stored);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, number>;
		}
		return {};
	} catch {
		return {};
	}
}

export function setWallpaperHuePresets(presets: Record<string, number>): void {
	if (typeof window === "undefined") {
		return;
	}
	try {
		safeSetStorageItem("wallpaperHuePresets", JSON.stringify(presets));
	} catch (e) {
		console.warn("Failed to save wallpaper hue presets:", e);
	}
	window.dispatchEvent(
		new CustomEvent("wallpaperHuePresetsChange", { detail: { presets } }),
	);
}

/**
 * 规范化壁纸路径键名（去除查询参数和哈希）
 */
export function normalizeWallpaperKey(src: string): string {
	if (!src) return "";
	let clean = src.split("?")[0].split("#")[0];
	try {
		if (clean.startsWith("http://") || clean.startsWith("https://")) {
			clean = new URL(clean).pathname;
		}
	} catch {}
	try {
		clean = decodeURIComponent(clean);
	} catch {}
	return clean;
}

/**
 * 查询指定壁纸的预设色相
 * 优先级：用户在本地保存的预设 -> backgroundWallpaper.wallpaperHuePresets 配置项
 * 支持完整路径、文件名、无后缀名匹配
 */
export function getPresetHueForWallpaper(src: string): number | undefined {
	if (!src) return undefined;
	const cleanSrc = normalizeWallpaperKey(src);
	const filename = cleanSrc.split("/").pop() || "";
	const nameWithoutExt = filename.replace(/\.[^.]+$/, "");

	// 1. 用户自定义预设 (localStorage)
	const userPresets = getWallpaperHuePresets();
	if (typeof userPresets[cleanSrc] === "number") return userPresets[cleanSrc];
	if (typeof userPresets[filename] === "number") return userPresets[filename];
	if (typeof userPresets[nameWithoutExt] === "number")
		return userPresets[nameWithoutExt];

	// 2. 配置文件中的预设 (backgroundWallpaper.wallpaperHuePresets)
	const configPresets = backgroundWallpaper.wallpaperHuePresets;
	if (configPresets) {
		if (typeof configPresets[cleanSrc] === "number")
			return configPresets[cleanSrc];
		if (typeof configPresets[filename] === "number")
			return configPresets[filename];
		if (typeof configPresets[nameWithoutExt] === "number")
			return configPresets[nameWithoutExt];
	}

	return undefined;
}

/**
 * 保存单个壁纸的预设色相
 */
export function saveWallpaperPresetHue(src: string, hue: number): void {
	if (!src) return;
	const cleanSrc = normalizeWallpaperKey(src);
	const filename = cleanSrc.split("/").pop() || "";
	const nameWithoutExt = filename.replace(/\.[^.]+$/, "");
	const presets = getWallpaperHuePresets();
	presets[cleanSrc] = hue;
	presets[filename] = hue;
	presets[nameWithoutExt] = hue;
	setWallpaperHuePresets(presets);
}

/**
 * 移除单个壁纸的用户预设色相（恢复为默认提取或默认预设）
 */
export function removeWallpaperPresetHue(src: string): void {
	if (!src) return;
	const cleanSrc = normalizeWallpaperKey(src);
	const filename = cleanSrc.split("/").pop() || "";
	const nameWithoutExt = filename.replace(/\.[^.]+$/, "");

	const presets = getWallpaperHuePresets();
	delete presets[cleanSrc];
	delete presets[filename];
	delete presets[nameWithoutExt];
	setWallpaperHuePresets(presets);
}

export function applyThemeToDocument(theme: LIGHT_DARK_MODE): void {
	// 检查是否在浏览器环境中
	if (typeof document === "undefined") {
		return;
	}

	// 解析主题
	const resolvedTheme = resolveTheme(theme);

	// 获取当前主题状态的完整信息
	const currentIsDark = document.documentElement.classList.contains("dark");
	const currentTheme = document.documentElement.getAttribute("data-theme");

	// 计算目标主题状态
	let targetIsDark = false; // 初始化默认值
	switch (resolvedTheme) {
		case LIGHT_MODE:
			targetIsDark = false;
			break;
		case DARK_MODE:
			targetIsDark = true;
			break;
		default:
			// 处理默认情况，使用当前主题状态
			targetIsDark = currentIsDark;
			break;
	}

	// 检测是否真的需要主题切换：
	// 1. dark类状态是否改变
	// 2. expressiveCode主题是否需要更新
	const needsThemeChange = currentIsDark !== targetIsDark;
	const expectedTheme = targetIsDark
		? expressiveCodeConfig.darkTheme
		: expressiveCodeConfig.lightTheme;
	const needsCodeThemeUpdate = currentTheme !== expectedTheme;

	// 如果既不需要主题切换也不需要代码主题更新，直接返回
	if (!needsThemeChange && !needsCodeThemeUpdate) {
		return;
	}

	// 批量 DOM 操作，减少重绘
	if (needsThemeChange) {
		// 添加过渡保护类（但会导致大量重绘，所以使用更轻量的方式）
		// document.documentElement.classList.add("is-theme-transitioning");

		// 直接切换主题，利用 CSS 变量的特性让浏览器优化过渡
		if (targetIsDark) {
			document.documentElement.classList.add("dark");
		} else {
			document.documentElement.classList.remove("dark");
		}

		// 同步 CSS color-scheme，防止 iOS Safari Auto Dark Mode 强制蓝色链接
		document.documentElement.style.colorScheme = targetIsDark
			? "dark"
			: "light";
	}

	// Set the theme for Expressive Code based on current mode
	if (needsCodeThemeUpdate) {
		document.documentElement.setAttribute("data-theme", expectedTheme);
	}
}

// 系统主题监听器引用
let systemThemeListener:
	| ((e: MediaQueryListEvent | MediaQueryList) => void)
	| null = null;

export function setTheme(theme: LIGHT_DARK_MODE): void {
	// 检查是否在浏览器环境中
	if (typeof document === "undefined") {
		return;
	}

	// 先应用主题
	applyThemeToDocument(theme);

	// 保存到 localStorage（隐私/配额异常时绝不中断下方系统监听器同步）
	safeSetStorageItem("theme", theme);

	// 如果切换到 system 模式，需要监听系统主题变化
	if (theme === SYSTEM_MODE) {
		setupSystemThemeListener();
	} else {
		// 如果切换其他模式，移除系统主题监听
		cleanupSystemThemeListener();
	}
}

// 设置系统主题监听器
export function setupSystemThemeListener(): void {
	// 先清理之前的监听器
	cleanupSystemThemeListener();

	if (typeof window === "undefined") {
		return;
	}

	const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

	// 处理系统主题变化的回调
	const handleSystemThemeChange = (e: MediaQueryListEvent | MediaQueryList) => {
		const isDark = e.matches;
		const currentIsDark = document.documentElement.classList.contains("dark");

		// 如果主题状态没有变化，直接返回
		if (currentIsDark === isDark) {
			return;
		}

		// 直接应用系统主题，不使用过渡保护类以避免大量重绘
		if (isDark) {
			document.documentElement.classList.add("dark");
		} else {
			document.documentElement.classList.remove("dark");
		}

		// 同步 CSS color-scheme，防止 iOS Safari Auto Dark Mode 强制蓝色链接
		document.documentElement.style.colorScheme = isDark ? "dark" : "light";

		// Set the theme for Expressive Code
		const expressiveTheme = isDark
			? expressiveCodeConfig.darkTheme
			: expressiveCodeConfig.lightTheme;
		document.documentElement.setAttribute("data-theme", expressiveTheme);

		// 触发自定义事件通知其他组件（仅在真正切换时触发）
		window.dispatchEvent(new CustomEvent("theme-change"));
	};

	// 立即调用一次以设置初始状态
	handleSystemThemeChange(mediaQuery);

	// 监听系统主题变化（现代浏览器）
	if (mediaQuery.addEventListener) {
		mediaQuery.addEventListener("change", handleSystemThemeChange);
	} else {
		// 兼容旧浏览器
		mediaQuery.addListener(handleSystemThemeChange);
	}

	systemThemeListener = handleSystemThemeChange;
}

// 清理系统主题监听器
function cleanupSystemThemeListener() {
	if (typeof window === "undefined" || !systemThemeListener) {
		return;
	}

	const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

	if (mediaQuery.removeEventListener) {
		mediaQuery.removeEventListener("change", systemThemeListener);
	} else {
		// 兼容旧浏览器
		mediaQuery.removeListener(systemThemeListener);
	}

	systemThemeListener = null;
}

export function getStoredTheme(): LIGHT_DARK_MODE {
	const stored = safeGetStorageItem("theme");
	// 兼容旧站 Shirone 遗留在 localStorage 中的 "auto" 模式，自动迁移为 Firefly 的 "system"
	if (stored === "auto") {
		safeSetStorageItem("theme", SYSTEM_MODE);
		return SYSTEM_MODE;
	}
	if (stored === LIGHT_MODE || stored === DARK_MODE || stored === SYSTEM_MODE) {
		return stored;
	}
	return getDefaultTheme();
}

// 初始化主题监听器（用于页面加载后）
export function initThemeListener(): void {
	if (typeof window === "undefined") {
		return;
	}

	const theme = getStoredTheme();

	// 如果主题是 system 模式，需要监听系统主题变化
	if (theme === SYSTEM_MODE) {
		setupSystemThemeListener();
	}
}

// Wallpaper mode functions

/**
 * 同步首页标题显示（hidden 类）：首页 + banner/fullscreen 模式显示标题，其余情况隐藏。
 * SSR 按 config 默认模式渲染 hidden（默认 overlay/none 时带 hidden），而模式可运行时切换、
 * 页面也会经 Swup 切换（body.is-home 变化），因此需要按当前 mode + 是否首页重新计算。
 * 标题开关（user-hidden 类）独立控制，不受影响。
 */
export function syncBannerHomeTextVisibility(): void {
	const overlay = document.querySelector(
		".banner-home-text-overlay",
	) as HTMLElement | null;
	if (!overlay) return;
	const mode = document.documentElement.getAttribute("data-wallpaper-mode");
	const isHome = checkIsHomePage(getCommittedPathname());
	const show =
		isHome && (mode === WALLPAPER_BANNER || mode === WALLPAPER_FULLSCREEN);
	overlay.classList.toggle("hidden", !show);
}

export function getDefaultFullscreenLayout(): FullscreenWallpaperLayout {
	return backgroundWallpaper.fullscreen?.layout ?? "hero";
}

export function getStoredFullscreenLayout(): FullscreenWallpaperLayout {
	const defaultLayout = getDefaultFullscreenLayout();
	const isSwitchable = displaySettingsConfig.fullscreenLayoutSwitchable;
	if (!isSwitchable) {
		safeRemoveStorageItem("fullscreenLayout");
		return defaultLayout;
	}
	const stored = safeGetStorageItem("fullscreenLayout");
	return stored === "hero" || stored === "classic" ? stored : defaultLayout;
}

export function applyFullscreenLayoutToDocument(
	layout: FullscreenWallpaperLayout,
	animate = true,
): void {
	if (typeof document === "undefined") return;

	const safeLayout: FullscreenWallpaperLayout =
		layout === "hero" ? "hero" : "classic";
	const html = document.documentElement;
	if (animate) {
		html.classList.add("is-fullscreen-layout-transitioning");
		window.setTimeout(() => {
			html.classList.remove("is-fullscreen-layout-transitioning");
		}, 520);
	}
	html.setAttribute("data-fullscreen-layout", safeLayout);

	const mode = html.getAttribute("data-wallpaper-mode");
	const transparent =
		mode === WALLPAPER_OVERLAY ||
		(mode === WALLPAPER_FULLSCREEN && safeLayout === "hero");
	document.body?.classList.toggle("wallpaper-transparent", transparent);
	window.dispatchEvent(
		new CustomEvent("fullscreenLayoutChange", {
			detail: { layout: safeLayout },
		}),
	);
}

export function setFullscreenLayout(layout: FullscreenWallpaperLayout): void {
	const safeLayout: FullscreenWallpaperLayout =
		layout === "hero" ? "hero" : "classic";
	safeSetStorageItem("fullscreenLayout", safeLayout);
	applyFullscreenLayoutToDocument(safeLayout);
}

export function applyWallpaperModeToDocument(
	mode: WALLPAPER_MODE,
	animate = true,
): void {
	const html = document.documentElement;
	const isHeroFullscreen =
		html.getAttribute("data-fullscreen-layout") === "hero";

	// 先启用过渡类再设置模式：确保 --content-top 变化时 top 过渡已激活（否则位置瞬间到位不动画）
	if (animate) {
		html.classList.add("is-wallpaper-transitioning");
		window.setTimeout(
			() => html.classList.remove("is-wallpaper-transitioning"),
			520,
		);
	}

	html.setAttribute("data-wallpaper-mode", mode);

	// 首页标题显示：按当前模式 + 是否首页同步 hidden 类（SSR 按 config 默认模式渲染 hidden，
	// 模式运行时切换后需同步）。
	syncBannerHomeTextVisibility();

	// 卡片透明类：唯一运行时写入者（解析期由 body 起始脚本写入）
	const transparent =
		mode === WALLPAPER_OVERLAY ||
		(mode === WALLPAPER_FULLSCREEN && isHeroFullscreen);
	document.body.classList.toggle("wallpaper-transparent", transparent);

	updateNavbarTransparency(mode);
	window.dispatchEvent(
		new CustomEvent("wallpaperModeChange", { detail: { mode } }),
	);
}

export function updateNavbarTransparency(mode: WALLPAPER_MODE): void {
	const navbar = document.getElementById("navbar");
	if (!navbar) return;

	let transparentMode: string;
	let blurAmount: number;

	// 根据当前壁纸模式设置导航栏透明模式和模糊效果
	if (
		document.documentElement.hasAttribute("data-chat-page") ||
		mode === WALLPAPER_OVERLAY ||
		mode === WALLPAPER_NONE
	) {
		transparentMode = "none";
		blurAmount = 0;
	} else if (mode === WALLPAPER_FULLSCREEN) {
		// 全屏壁纸：首页 + semifull 动态透明，其余半透明玻璃
		const isHomePage = checkIsHomePage(getCommittedPathname());
		const fsMode =
			backgroundWallpaper.fullscreen?.navbar?.transparentMode || "semifull";
		const glassBlur = backgroundWallpaper.fullscreen?.navbar?.blur ?? 20;
		transparentMode = fsMode === "semifull" && isHomePage ? "semifull" : "semi";
		blurAmount = glassBlur;
	} else {
		// Banner模式：semifull 仅首页动态，非首页与 fullscreen 一致为半透明
		const isHomePage = checkIsHomePage(getCommittedPathname());
		const tMode = backgroundWallpaper.banner?.navbar?.transparentMode || "semi";
		transparentMode = tMode === "semifull" && !isHomePage ? "semi" : tMode;
		blurAmount = backgroundWallpaper.banner?.navbar?.blur ?? 20;
	}

	// 更新导航栏的透明模式属性
	navbar.setAttribute("data-transparent-mode", transparentMode);
	navbar.style.setProperty("--navbar-glass-blur", `${blurAmount}px`);

	// 移除现有的透明模式类
	navbar.classList.remove(
		"navbar-transparent-semi",
		"navbar-transparent-full",
		"navbar-transparent-semifull",
	);

	// 移除scrolled类
	navbar.classList.remove("scrolled");

	// 滚动检测功能
	if (
		transparentMode === "semifull" &&
		(mode === WALLPAPER_BANNER || mode === WALLPAPER_FULLSCREEN) &&
		typeof window.initSemifullScrollDetection === "function"
	) {
		// 在Banner和全屏壁纸模式的semifull下启用滚动检测
		window.initSemifullScrollDetection();
	} else if (window.semifullScrollHandler) {
		// 移除滚动监听器
		window.removeEventListener("scroll", window.semifullScrollHandler);
		delete window.semifullScrollHandler;
		navbar.style.removeProperty("--navbar-scroll-progress");
		navbar.style.removeProperty("--navbar-dynamic-blur");
	}
}

export function setWallpaperMode(mode: WALLPAPER_MODE): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("wallpaperMode", mode);
	applyWallpaperModeToDocument(mode);
}

export function initWallpaperMode(): void {
	// 初始化透明模式参数（透明度/模糊度/卡片透明度）
	applyStoredOverlaySettingsToDocument();
	const win =
		typeof window !== "undefined"
			? (window as Window & {
					__siteThemeWallpaperOverride?: {
						mode?: WALLPAPER_MODE;
						fullscreenLayout?: FullscreenWallpaperLayout | null;
					} | null;
				})
			: null;
	const override = win?.__siteThemeWallpaperOverride;
	if (override?.fullscreenLayout) {
		applyFullscreenLayoutToDocument(override.fullscreenLayout, false);
	}
	const effectiveMode = override?.mode || getStoredWallpaperMode();
	applyWallpaperModeToDocument(effectiveMode, false);
}

export function getStoredWallpaperMode(): WALLPAPER_MODE {
	const isSwitchable = displaySettingsConfig.wallpaperModeSwitchable;
	if (!isSwitchable) {
		safeRemoveStorageItem("wallpaperMode");
		return backgroundWallpaper.mode;
	}

	return (
		(safeGetStorageItem("wallpaperMode") as WALLPAPER_MODE) ||
		backgroundWallpaper.mode
	);
}

// Overlay settings functions
function clampNumber(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export function getDefaultOverlayOpacity(): number {
	return backgroundWallpaper.overlay?.opacity ?? 0.8;
}

export function getDefaultOverlayBlur(): number {
	return backgroundWallpaper.overlay?.blur ?? 3;
}

export function getDefaultOverlayCardOpacity(): number {
	return backgroundWallpaper.overlay?.cardOpacity ?? 0.8;
}

export function getStoredOverlayOpacity(): number {
	const stored = safeGetStorageItem("overlayOpacity");
	if (stored === null) {
		return getDefaultOverlayOpacity();
	}
	const parsed = Number.parseFloat(stored);
	if (Number.isNaN(parsed)) {
		return getDefaultOverlayOpacity();
	}
	return clampNumber(parsed, 0, 1);
}

export function getStoredOverlayBlur(): number {
	const stored = safeGetStorageItem("overlayBlur");
	if (stored === null) {
		return getDefaultOverlayBlur();
	}
	const parsed = Number.parseFloat(stored);
	if (Number.isNaN(parsed)) {
		return getDefaultOverlayBlur();
	}
	return clampNumber(parsed, 0, 20);
}

export function getStoredOverlayCardOpacity(): number {
	const stored = safeGetStorageItem("overlayCardOpacity");
	if (stored === null) {
		return getDefaultOverlayCardOpacity();
	}
	const parsed = Number.parseFloat(stored);
	if (Number.isNaN(parsed)) {
		return getDefaultOverlayCardOpacity();
	}
	return clampNumber(parsed, 0, 1);
}

export function applyOverlayOpacityToDocument(opacity: number): void {
	if (typeof document === "undefined") {
		return;
	}
	const safeOpacity = clampNumber(opacity, 0, 1);
	const wallpaperWrapper = document.getElementById("wallpaper-wrapper");
	if (wallpaperWrapper) {
		wallpaperWrapper.style.setProperty(
			"--overlay-opacity",
			String(safeOpacity),
		);
	}
}

export function applyOverlayBlurToDocument(blur: number): void {
	if (typeof document === "undefined") {
		return;
	}
	const safeBlur = clampNumber(blur, 0, 20);
	const wallpaperWrapper = document.getElementById("wallpaper-wrapper");
	if (wallpaperWrapper) {
		wallpaperWrapper.style.setProperty("--overlay-blur", `${safeBlur}px`);
	}
}

export function applyOverlayCardOpacityToDocument(cardOpacity: number): void {
	if (typeof document === "undefined") {
		return;
	}
	const safeCardOpacity = clampNumber(cardOpacity, 0, 1);
	document.documentElement.style.setProperty(
		"--card-transparent-opacity",
		String(safeCardOpacity),
	);
}

export function setOverlayOpacity(opacity: number): void {
	const safeOpacity = clampNumber(opacity, 0, 1);
	safeSetStorageItem("overlayOpacity", String(safeOpacity));
	applyOverlayOpacityToDocument(safeOpacity);
}

export function setOverlayBlur(blur: number): void {
	const safeBlur = clampNumber(blur, 0, 20);
	safeSetStorageItem("overlayBlur", String(safeBlur));
	applyOverlayBlurToDocument(safeBlur);
}

export function setOverlayCardOpacity(cardOpacity: number): void {
	const safeCardOpacity = clampNumber(cardOpacity, 0, 1);
	safeSetStorageItem("overlayCardOpacity", String(safeCardOpacity));
	applyOverlayCardOpacityToDocument(safeCardOpacity);
}

export function applyStoredOverlaySettingsToDocument(): void {
	applyOverlayOpacityToDocument(getStoredOverlayOpacity());
	applyOverlayBlurToDocument(getStoredOverlayBlur());
	applyOverlayCardOpacityToDocument(getStoredOverlayCardOpacity());
}

// Waves animation functions
export function getDefaultWavesEnabled(): boolean {
	const wavesConfig = backgroundWallpaper.common?.waves?.enable;
	if (typeof wavesConfig === "object") {
		// 如果是分设备配置，检查当前设备
		const isMobile =
			typeof window !== "undefined" ? window.innerWidth < 768 : false;
		return isMobile
			? (wavesConfig.mobile ?? false)
			: (wavesConfig.desktop ?? false);
	}
	return wavesConfig ?? false;
}

export function getStoredWavesEnabled(): boolean {
	const stored = safeGetStorageItem("wavesEnabled");
	if (stored === null) {
		return getDefaultWavesEnabled();
	}
	return stored === "true";
}

export function setWavesEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("wavesEnabled", String(enabled));
	applyWavesEnabledToDocument(enabled);
}

export function applyWavesEnabledToDocument(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	// 更新 html 属性，CSS 会立即生效
	document.documentElement.setAttribute("data-waves-enabled", String(enabled));
	// 同时更新元素样式（兼容性）
	const wavesElement = document.getElementById("header-waves");
	if (wavesElement) {
		if (enabled) {
			wavesElement.style.display = "";
			wavesElement.classList.remove("waves-disabled");
		} else {
			wavesElement.style.display = "none";
			wavesElement.classList.add("waves-disabled");
		}
	}
}

// Gradient transition functions
export function getDefaultGradientEnabled(): boolean {
	const gradientConfig = backgroundWallpaper.common?.gradient?.enable;
	if (typeof gradientConfig === "object") {
		const isMobile =
			typeof window !== "undefined" ? window.innerWidth < 768 : false;
		return isMobile
			? (gradientConfig.mobile ?? true)
			: (gradientConfig.desktop ?? true);
	}
	return gradientConfig ?? true;
}

export function getStoredGradientEnabled(): boolean {
	const stored = safeGetStorageItem("gradientEnabled");
	if (stored === null) {
		return getDefaultGradientEnabled();
	}
	return stored === "true";
}

export function setGradientEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("gradientEnabled", String(enabled));
	applyGradientEnabledToDocument(enabled);
}

export function applyGradientEnabledToDocument(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	document.documentElement.setAttribute(
		"data-gradient-enabled",
		String(enabled),
	);
	const gradientElement = document.getElementById("wallpaper-gradient");
	if (gradientElement) {
		if (enabled) {
			gradientElement.style.display = "";
			gradientElement.classList.remove("gradient-disabled");
		} else {
			gradientElement.style.display = "none";
			gradientElement.classList.add("gradient-disabled");
		}
	}
}

// Sakura effect functions
export function getDefaultSakuraEnabled(): boolean {
	return sakuraConfig?.enable ?? false;
}

export function getStoredSakuraEnabled(): boolean {
	const stored = safeGetStorageItem("sakuraEnabled");
	if (stored === null) {
		return getDefaultSakuraEnabled();
	}
	return stored === "true";
}

export function setSakuraEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("sakuraEnabled", String(enabled));
	document.documentElement.setAttribute("data-sakura-enabled", String(enabled));
	// 实时切换樱花特效
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("sakuraToggle", { detail: { enabled } }),
		);
	}
}

// Banner title functions
export function getDefaultBannerTitleEnabled(): boolean {
	return backgroundWallpaper.common?.homeText?.enable ?? true;
}

export function getDefaultBannerCarouselEnabled(): boolean {
	return backgroundWallpaper.common?.carousel?.enable ?? false;
}

export function getStoredBannerTitleEnabled(): boolean {
	const stored = safeGetStorageItem("bannerTitleEnabled");
	if (stored === null) {
		return getDefaultBannerTitleEnabled();
	}
	return stored === "true";
}

export function getStoredBannerCarouselEnabled(): boolean {
	const isSwitchable = displaySettingsConfig.bannerCarouselSwitchable;
	if (!isSwitchable) {
		return getDefaultBannerCarouselEnabled();
	}
	const stored = safeGetStorageItem("bannerCarouselEnabled");
	if (stored === null) {
		return getDefaultBannerCarouselEnabled();
	}
	return stored === "true";
}

export function setBannerTitleEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("bannerTitleEnabled", String(enabled));
	applyBannerTitleEnabledToDocument(enabled);
}

export function setBannerCarouselEnabled(enabled: boolean): void {
	const safeEnabled = !!enabled;
	const isSwitchable = displaySettingsConfig.bannerCarouselSwitchable;
	if (isSwitchable) {
		safeSetStorageItem("bannerCarouselEnabled", String(safeEnabled));
	}
	applyBannerCarouselEnabledToDocument(safeEnabled);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent("bannerCarouselChange", {
				detail: { enabled: safeEnabled },
			}),
		);
	}
}

export function applyBannerTitleEnabledToDocument(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	// 更新 html 属性，CSS 会立即生效
	document.documentElement.setAttribute(
		"data-banner-title-enabled",
		String(enabled),
	);
	// 同时更新元素样式（兼容性）
	const bannerTextOverlay = document.querySelector(
		".banner-home-text-overlay",
	) as HTMLElement;
	if (bannerTextOverlay) {
		if (enabled) {
			bannerTextOverlay.classList.remove("user-hidden");
		} else {
			bannerTextOverlay.classList.add("user-hidden");
		}
	}
}

export function applyBannerCarouselEnabledToDocument(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	document.documentElement.setAttribute(
		"data-banner-carousel-enabled",
		String(enabled),
	);
}

// Card border functions
export function getDefaultCardBorderEnabled(): boolean {
	return siteConfig.card?.border ?? true;
}

export function getStoredCardBorderEnabled(): boolean {
	const stored = safeGetStorageItem("cardBorderEnabled");
	if (stored === null) {
		return getDefaultCardBorderEnabled();
	}
	return stored === "true";
}

export function setCardBorderEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("cardBorderEnabled", String(enabled));
	if (enabled) {
		document.documentElement.classList.add("enable-card-border");
	} else {
		document.documentElement.classList.remove("enable-card-border");
	}
}

// Card follow theme functions
export function getDefaultCardFollowThemeEnabled(): boolean {
	return siteConfig.card?.followTheme ?? true;
}

export function getStoredCardFollowThemeEnabled(): boolean {
	const stored = safeGetStorageItem("cardFollowThemeEnabled");
	if (stored === null) {
		return getDefaultCardFollowThemeEnabled();
	}
	return stored === "true";
}

export function setCardFollowThemeEnabled(enabled: boolean): void {
	if (typeof document === "undefined") {
		return;
	}
	safeSetStorageItem("cardFollowThemeEnabled", String(enabled));
	if (enabled) {
		document.body.classList.add("card-follow-theme-hue");
	} else {
		document.body.classList.remove("card-follow-theme-hue");
	}
}
