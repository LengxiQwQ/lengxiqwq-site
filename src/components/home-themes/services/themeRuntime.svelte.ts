import { untrack } from "svelte";
import { DARK_MODE, LIGHT_MODE } from "@/constants/constants";
import {
	normalizeRoutePathname,
	resolvePageDescriptor,
} from "@/core/pageDescriptor";
import {
	getCommittedPathname,
	getCommittedSearch,
	hasCommittedPathname,
	isRealBrowserRuntime,
	setCommittedPathname,
} from "@/core/selectionStore";
import { siteActions } from "@/core/siteActions";
import {
	acquireDocumentScrollLock,
	resetDocumentScrollLocks,
	showSiteOverlayToast,
} from "@/core/siteOverlayState.svelte";
import { resolveFamilyPresentation } from "@/core/themeResolver";
import type {
	FamilyChromeHost,
	PageHeroMeta,
	PageRegionVisibility,
	PageScrollOwner,
	SiteTrack,
} from "@/themes/contracts";
import { setTheme } from "@/utils/setting-utils";
import {
	applyMotionPrefsToDom,
	clearMotionPrefsFromDom,
	readMotionPrefs,
} from "../macaron/motionPrefs";
import {
	createMusicBridge,
	type MusicBridgeSnapshot,
} from "../macaron/musicStore.svelte";
import type { MacaronAccentKey, MacaronShellLayout } from "../macaron/types";
import {
	loadZakkaSfxEnabled,
	playZakkaSfx,
	setZakkaSfxEnabled,
} from "../macaron/zakkaSfx";
import {
	DEFAULT_HOME_THEME,
	getCachedThemeSkin,
	getHomeThemeMeta,
	getRuntimeFamilyDefinitions,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
	loadThemeSkin,
	type ThemeFamilyId,
	type ThemeSkinId,
} from "../registry";
import {
	applyExternalThemeBoundary,
	ensureThemeStorageSyncListener,
	getStoredHomeTheme,
	HOME_THEME_ROUTE_SYNC_EVENT,
	readDeclaredPageHintFromDom,
	syncThemeSelectionFromExternalBoundary,
} from "../state";

export { acquireDocumentScrollLock, resetDocumentScrollLocks };

export interface ThemeRuntimeState {
	themeId: HomeThemeId;
	family: ThemeFamilyId;
	skin: ThemeSkinId;
	chromeHost: FamilyChromeHost;
	hasCustomHomeFeed: boolean;
	active: boolean;
	layout: MacaronShellLayout;
	scrollOwner: PageScrollOwner;
	regions: PageRegionVisibility;
	currentPath: string;
	isHome: boolean;
	pageHeroMeta: PageHeroMeta | null;
	isDark: boolean;
	sfxEnabled: boolean;
	activeAccent: MacaronAccentKey;
}

const defaultMeta = getHomeThemeMeta(DEFAULT_HOME_THEME);

const DEFAULT_HOME_REGIONS: PageRegionVisibility = {
	hero: true,
	topbar: true,
	leftRail: true,
	rightRail: true,
	footer: true,
	floatingControls: true,
};

function parsePositiveIntAttr(raw: string | null): number | undefined {
	if (!raw) return undefined;
	const parsed = Number.parseInt(raw, 10);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

/** 从当前 #swup-container 读取非首页微缩 Hero 的标题与文章元信息（Swup 换页后同步更新） */
export function readPageHeroMetaFromDom(isHome: boolean): PageHeroMeta | null {
	if (
		isHome ||
		typeof document === "undefined" ||
		typeof document.getElementById !== "function"
	) {
		return null;
	}
	const container = document.getElementById("swup-container");
	// 流式 HTML 冷启动早水合时 #swup-container 尚未解析：暂返回 null，保留 SSR initialPageMeta 并待 DOMContentLoaded 补齐
	if (!container && document.readyState === "loading") {
		return null;
	}
	const rawTitle = (container?.getAttribute("data-hero-title") ?? "").trim();
	const fallbackHeading = (
		container?.querySelector<HTMLElement>("h1")?.textContent ?? ""
	).trim();
	const rawDocTitle = (document.title || "").trim();
	const lastSepIdx = rawDocTitle.lastIndexOf(" - ");
	const fallbackDocTitle =
		lastSepIdx > 0 ? rawDocTitle.slice(0, lastSepIdx).trim() : rawDocTitle;
	const title = rawTitle || fallbackHeading || fallbackDocTitle;
	if (!title) return null;

	const rawDesc = (container?.getAttribute("data-hero-desc") ?? "").trim();
	const description = rawDesc && rawDesc !== title ? rawDesc : undefined;
	const category =
		(container?.getAttribute("data-current-post-category") ?? "").trim() ||
		undefined;
	const published =
		(container?.getAttribute("data-hero-published") ?? "").trim() || undefined;
	const words = parsePositiveIntAttr(
		container?.getAttribute("data-hero-words") ?? null,
	);
	const minutes = parsePositiveIntAttr(
		container?.getAttribute("data-hero-minutes") ?? null,
	);
	const isPost = container?.getAttribute("data-hero-is-post") === "true";

	return {
		title,
		description,
		category,
		published,
		words,
		minutes,
		isPost: isPost || undefined,
	};
}

function isSamePageHeroMeta(
	a: PageHeroMeta | null,
	b: PageHeroMeta | null,
): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	return (
		a.title === b.title &&
		a.description === b.description &&
		a.category === b.category &&
		a.published === b.published &&
		a.words === b.words &&
		a.minutes === b.minutes &&
		a.isPost === b.isPost
	);
}

function readInitialRuntimeState(): ThemeRuntimeState {
	if (!isRealBrowserRuntime()) {
		return {
			themeId: DEFAULT_HOME_THEME,
			family: defaultMeta.family,
			skin: defaultMeta.skin ?? "zakka-paper",
			chromeHost: defaultMeta.chromeHost,
			hasCustomHomeFeed: defaultMeta.hasCustomHomeFeed,
			active: defaultMeta.chromeHost === "persistent-slots",
			layout: "three-col",
			scrollOwner: "document",
			regions: { ...DEFAULT_HOME_REGIONS },
			currentPath: "/",
			isHome: true,
			pageHeroMeta: null,
			isDark: false,
			sfxEnabled: false,
			activeAccent: "strawberry",
		};
	}

	if (!hasCommittedPathname()) {
		setCommittedPathname(
			`${window.location.pathname || "/"}${window.location.search || ""}`,
		);
	}
	const page = resolvePageDescriptor(
		getCommittedPathname(),
		readDeclaredPageHintFromDom(),
	);
	const nextPath = page.pathname;
	const nextThemeId = getStoredHomeTheme();
	const meta = getHomeThemeMeta(nextThemeId);
	const presentation = resolveFamilyPresentation(
		meta,
		page,
		getRuntimeFamilyDefinitions(),
	);
	const isAdapted = page.isAdapted;
	const savedAccent = document.documentElement.getAttribute(
		"data-macaron-accent",
	);
	const activeAccent: MacaronAccentKey =
		savedAccent === "strawberry" ||
		savedAccent === "mint" ||
		savedAccent === "sky" ||
		savedAccent === "lavender" ||
		savedAccent === "lemon"
			? savedAccent
			: "strawberry";

	return {
		themeId: nextThemeId,
		family: presentation.family,
		skin: meta.skin ?? "zakka-paper",
		chromeHost: presentation.chromeHost,
		hasCustomHomeFeed: presentation.hasCustomHomeFeed,
		active: presentation.chromeHost === "persistent-slots" && isAdapted,
		layout: presentation.effectiveLayout,
		scrollOwner: presentation.scrollOwner,
		regions: { ...presentation.regions },
		currentPath: nextPath,
		isHome: page.isHome,
		pageHeroMeta: readPageHeroMetaFromDom(page.isHome),
		isDark: document.documentElement.classList.contains("dark"),
		sfxEnabled: loadZakkaSfxEnabled(),
		activeAccent,
	};
}

const GLOBAL_THEME_RUNTIME_KEY = Symbol.for("lengxi.themeRuntime.v2");
const GLOBAL_MUSIC_BRIDGE_KEY = Symbol.for("lengxi.musicBridge.v2");

function getOrCreateThemeRuntime(): ThemeRuntimeState {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			ThemeRuntimeState | undefined
		>;
		if (g[GLOBAL_THEME_RUNTIME_KEY]) {
			return g[GLOBAL_THEME_RUNTIME_KEY];
		}
		const created = $state<ThemeRuntimeState>(readInitialRuntimeState());
		g[GLOBAL_THEME_RUNTIME_KEY] = created;
		return created;
	}
	return readInitialRuntimeState();
}

export const themeRuntime: ThemeRuntimeState = getOrCreateThemeRuntime();

interface ThemeRuntimeHandles {
	envSyncRefCount: number;
	envSyncCleanup: (() => void) | null;
	mountRefCount: number;
	runtimeCleanup: (() => void) | null;
	musicBridgeRefCount: number;
	musicBridgeUnmount: (() => void) | null;
	lastMotionAppliedActive: boolean | null;
}

const GLOBAL_THEME_HANDLES_KEY = Symbol.for("lengxi.themeRuntimeHandles.v1");
const localThemeHandles: ThemeRuntimeHandles = {
	envSyncRefCount: 0,
	envSyncCleanup: null,
	mountRefCount: 0,
	runtimeCleanup: null,
	musicBridgeRefCount: 0,
	musicBridgeUnmount: null,
	lastMotionAppliedActive: null,
};

function getThemeRuntimeHandles(): ThemeRuntimeHandles {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			ThemeRuntimeHandles | undefined
		>;
		if (!g[GLOBAL_THEME_HANDLES_KEY]) {
			g[GLOBAL_THEME_HANDLES_KEY] = {
				envSyncRefCount: 0,
				envSyncCleanup: null,
				mountRefCount: 0,
				runtimeCleanup: null,
				musicBridgeRefCount: 0,
				musicBridgeUnmount: null,
				lastMotionAppliedActive: null,
			};
		}
		return g[GLOBAL_THEME_HANDLES_KEY];
	}
	return localThemeHandles;
}

// 单例音乐桥接（全站常驻手账壳层通过 globalThis Symbol 共享唯一音频视图快照，底层接入公共 audioService）
let musicBridgeInstance: ReturnType<typeof createMusicBridge> | null = null;

export function getSharedMusicBridge(): ReturnType<typeof createMusicBridge> {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			ReturnType<typeof createMusicBridge> | undefined
		>;
		if (!g[GLOBAL_MUSIC_BRIDGE_KEY]) {
			g[GLOBAL_MUSIC_BRIDGE_KEY] = createMusicBridge([]);
		}
		musicBridgeInstance = g[GLOBAL_MUSIC_BRIDGE_KEY];
		return musicBridgeInstance;
	}
	if (!musicBridgeInstance) {
		musicBridgeInstance = createMusicBridge([]);
	}
	return musicBridgeInstance;
}

export function seedSharedMusicPlaylist(playlist: SiteTrack[]): void {
	if (!playlist || playlist.length === 0) return;
	const bridge = getSharedMusicBridge();
	if (bridge.state.playlist.length === 0) {
		bridge.state.playlist = playlist;
	}
}

export function getSharedMusicSnapshot(): MusicBridgeSnapshot {
	return getSharedMusicBridge().state;
}

/** 兼容转发：统一委托给全站宿主持有的公共浮层 Toast 状态 */
export function showThemeToast(msg: string): void {
	showSiteOverlayToast(msg);
}

/** 兼容转发：统一委托给站点公共搜索动作 */
export function openThemeSearch(): void {
	siteActions.openSearch();
}

/** 兼容转发：统一委托给站点公共搜索关闭动作 */
export function closeThemeSearch(): void {
	siteActions.closeSearch();
}

export function toggleThemeDarkMode(): void {
	const nextDark = !themeRuntime.isDark;
	themeRuntime.isDark = nextDark;
	setTheme(nextDark ? DARK_MODE : LIGHT_MODE);
}

export function toggleThemeSfx(): void {
	const next = !themeRuntime.sfxEnabled;
	themeRuntime.sfxEnabled = next;
	setZakkaSfxEnabled(next);
	showThemeToast(next ? "轻音效已开启 ♪" : "已静音");
}

export function changeThemeAccent(accent: MacaronAccentKey): void {
	themeRuntime.activeAccent = accent;
	if (typeof document !== "undefined") {
		document.documentElement.setAttribute("data-macaron-accent", accent);
	}
	try {
		localStorage.setItem("lengxi-macaron-accent", accent);
	} catch {}
}

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

export function scrollToThemeDesk(): void {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("mj:cancel-hero-flip"));
	}
	playZakkaSfx("paper");
	const desk =
		document.getElementById("mj-zakka-desk") ??
		document.getElementById("main-grid");
	if (!desk || typeof window === "undefined") return;
	const topbar = document.getElementById("theme-chrome-top");
	const mainGrid = document.getElementById("main-grid");
	const navHeight =
		topbar && topbar.offsetHeight > 0 ? topbar.offsetHeight : 66;
	const rawMarginTop = mainGrid
		? Number.parseFloat(window.getComputedStyle(mainGrid).marginTop)
		: Number.NaN;
	const clearance =
		Number.isFinite(rawMarginTop) && rawMarginTop > 0
			? Math.min(28, Math.max(12, Math.round(rawMarginTop)))
			: 18;
	const targetTop = Math.max(
		0,
		Math.round(
			desk.getBoundingClientRect().top + window.scrollY - navHeight - clearance,
		),
	);
	window.scrollTo({
		top: targetTop,
		behavior: prefersReducedMotion() ? "instant" : "smooth",
	});
}

export function scrollToThemeTop(): void {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("mj:cancel-hero-flip"));
	}
	playZakkaSfx("chime");
	window.scrollTo({
		top: 0,
		behavior: prefersReducedMotion() ? "instant" : "smooth",
	});
}

export function syncThemeRuntimeFromEnvironment(pathname?: string): void {
	if (!isRealBrowserRuntime()) return;
	const page = resolvePageDescriptor(
		pathname ?? getCommittedPathname(),
		readDeclaredPageHintFromDom(),
	);
	const nextPath = page.pathname;
	const nextThemeId = getStoredHomeTheme();
	const meta = getHomeThemeMeta(nextThemeId);
	const presentation = resolveFamilyPresentation(
		meta,
		page,
		getRuntimeFamilyDefinitions(),
	);
	const nextFamily = presentation.family;
	const nextSkin: ThemeSkinId = meta.skin ?? "zakka-paper";
	const isAdapted = page.isAdapted;
	const nextIsHome = page.isHome;
	const nextLayout = presentation.effectiveLayout;
	const nextScrollOwner = presentation.scrollOwner;
	const nextActive =
		presentation.chromeHost === "persistent-slots" && isAdapted;
	const nextIsDark = document.documentElement.classList.contains("dark");

	if (themeRuntime.themeId !== nextThemeId) themeRuntime.themeId = nextThemeId;
	if (themeRuntime.family !== nextFamily) themeRuntime.family = nextFamily;
	if (themeRuntime.skin !== nextSkin) themeRuntime.skin = nextSkin;
	if (themeRuntime.chromeHost !== presentation.chromeHost) {
		themeRuntime.chromeHost = presentation.chromeHost;
	}
	if (themeRuntime.hasCustomHomeFeed !== presentation.hasCustomHomeFeed) {
		themeRuntime.hasCustomHomeFeed = presentation.hasCustomHomeFeed;
	}
	if (themeRuntime.currentPath !== nextPath) {
		themeRuntime.currentPath = nextPath;
	}
	if (themeRuntime.isHome !== nextIsHome) themeRuntime.isHome = nextIsHome;
	const nextPageHeroMeta = readPageHeroMetaFromDom(nextIsHome);
	if (!isSamePageHeroMeta(themeRuntime.pageHeroMeta, nextPageHeroMeta)) {
		themeRuntime.pageHeroMeta = nextPageHeroMeta;
	}
	if (themeRuntime.layout !== nextLayout) themeRuntime.layout = nextLayout;
	if (themeRuntime.scrollOwner !== nextScrollOwner) {
		themeRuntime.scrollOwner = nextScrollOwner;
	}
	const prevRegions = themeRuntime.regions;
	if (
		!prevRegions ||
		prevRegions.hero !== presentation.regions.hero ||
		prevRegions.topbar !== presentation.regions.topbar ||
		prevRegions.leftRail !== presentation.regions.leftRail ||
		prevRegions.rightRail !== presentation.regions.rightRail ||
		prevRegions.footer !== presentation.regions.footer ||
		prevRegions.floatingControls !== presentation.regions.floatingControls
	) {
		themeRuntime.regions = { ...presentation.regions };
	}
	if (themeRuntime.active !== nextActive) themeRuntime.active = nextActive;
	if (themeRuntime.isDark !== nextIsDark) themeRuntime.isDark = nextIsDark;

	// 冷启动直达按需加载皮肤（例如 DEV 扩展主题刷新）时静默补齐皮肤样式，避免干净页面预载
	if (meta.skinLoader && !getCachedThemeSkin(nextThemeId)) {
		void loadThemeSkin(nextThemeId);
	}

	const handles = getThemeRuntimeHandles();
	const shouldApplyMotion = nextActive && nextFamily === "macaron";
	if (handles.lastMotionAppliedActive !== shouldApplyMotion) {
		handles.lastMotionAppliedActive = shouldApplyMotion;
		if (shouldApplyMotion) {
			applyMotionPrefsToDom(readMotionPrefs());
		} else {
			clearMotionPrefsFromDom();
		}
	}
}

/**
 * 极轻量路由/主题环境同步订阅（仅监听主题切换事件与 Swup 切页）：
 * 在原版流萤、未适配子页与 /chat/ 下零 MutationObserver、零音乐初始化、零快捷键劫持！
 */
export function retainThemeEnvSync(): () => void {
	const handles = getThemeRuntimeHandles();
	let released = false;
	handles.envSyncRefCount += 1;

	if (handles.envSyncRefCount === 1 && isRealBrowserRuntime()) {
		untrack(() => {
			if (!hasCommittedPathname()) {
				setCommittedPathname(
					`${window.location.pathname || "/"}${window.location.search || ""}`,
				);
			}
			ensureThemeStorageSyncListener();
			syncThemeSelectionFromExternalBoundary();
			syncThemeRuntimeFromEnvironment();
		});
		const onSync = () => {
			syncThemeRuntimeFromEnvironment();
		};
		const onPopState = (event: PopStateEvent) => {
			// 若 Swup 尚未完成跨页替换（pathname 已变但 committedPathname 仍为旧页），不提前以投机 URL 重算旧 DOM
			const currentWindowPath = normalizeRoutePathname(
				window.location.pathname || "/",
			);
			const committed = getCommittedPathname();
			if (currentWindowPath !== normalizeRoutePathname(committed)) {
				return;
			}
			// F08 / R-C03-B3A P1-3：纯 #hash 变更（同路径同 search）绝不重放外部主题边界，防止跨标签同步后锚点退回复活未剥离的 ?theme=
			const currentWindowSearch = window.location.search || "";
			if (currentWindowSearch === getCommittedSearch()) {
				return;
			}
			// F08 / P0-4：同路径不同 search 且归 Swup 接管并会真正触发导航（swup.location.url !== currentSwupUrl）时交由 content:replace 提交；
			// 若 swup.location.url 已等于 currentSwupUrl（Swup 将因 isSameResolvedUrl 早退）或非 Swup 历史项，则由本监听兜底收口防双漏
			const rawState = event.state as { source?: unknown } | null | undefined;
			const swup = (
				window as Window & { swup?: { location?: { url?: string } } }
			).swup;
			const currentSwupUrl = `${window.location.pathname || "/"}${currentWindowSearch}`;
			if (
				swup &&
				rawState?.source === "swup" &&
				swup.location?.url !== currentSwupUrl
			) {
				return;
			}
			const fullUrl = `${window.location.pathname || "/"}${currentWindowSearch}`;
			setCommittedPathname(fullUrl);
			applyExternalThemeBoundary(fullUrl);
			syncThemeRuntimeFromEnvironment(getCommittedPathname());
		};
		const onPageShow = (event: PageTransitionEvent) => {
			if (!event.persisted) return;
			const fullUrl = `${window.location.pathname || "/"}${window.location.search || ""}`;
			setCommittedPathname(fullUrl);
			applyExternalThemeBoundary(fullUrl, {
				recheckStorage: true,
				skipPersist: true,
			});
			syncThemeRuntimeFromEnvironment(getCommittedPathname());
		};
		const onRouteSync = (e: Event) => {
			const detail = (e as CustomEvent<{ pathname?: string }>).detail;
			syncThemeRuntimeFromEnvironment(detail?.pathname);
		};
		const onSwupSync = () => {
			// Swup 换页滚锁清理由宿主 siteHostAdapter.ts 按断连/离页条件统一回收（闭合 D-2 / R-C04-B2A-CORE-R2 P1-1），此处严禁无差别重置
			syncThemeRuntimeFromEnvironment();
		};
		const onDomReady = () => {
			syncThemeRuntimeFromEnvironment();
		};
		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
		}
		window.addEventListener(HOME_THEME_CHANGE_EVENT, onSync);
		window.addEventListener(HOME_THEME_ROUTE_SYNC_EVENT, onRouteSync);
		window.addEventListener("popstate", onPopState);
		window.addEventListener("pageshow", onPageShow);
		document.addEventListener("swup:content:replace", onSwupSync);
		handles.envSyncCleanup = () => {
			document.removeEventListener("DOMContentLoaded", onDomReady);
			window.removeEventListener(HOME_THEME_CHANGE_EVENT, onSync);
			window.removeEventListener(HOME_THEME_ROUTE_SYNC_EVENT, onRouteSync);
			window.removeEventListener("popstate", onPopState);
			window.removeEventListener("pageshow", onPageShow);
			document.removeEventListener("swup:content:replace", onSwupSync);
		};
	}

	return () => {
		if (released) return;
		released = true;
		handles.envSyncRefCount = Math.max(0, handles.envSyncRefCount - 1);
		if (handles.envSyncRefCount === 0 && handles.envSyncCleanup) {
			handles.envSyncCleanup();
			handles.envSyncCleanup = null;
		}
	};
}

/**
 * 家族常驻槽位按需挂载（仅监听暗色同步与手账动效偏好；
 * 全局 Ctrl+K / 搜索 / Toast / 滚动锁均归宿主按文档寿命持有，站内音乐桥接由 `retainThemeMusicBridge` 独立门控）
 */
export function retainThemeRuntime(
	initialPlaylist: SiteTrack[] = [],
): () => void {
	const releaseEnvSync = retainThemeEnvSync();
	const handles = getThemeRuntimeHandles();
	untrack(() => {
		seedSharedMusicPlaylist(initialPlaylist);
	});
	let released = false;
	handles.mountRefCount += 1;

	if (handles.mountRefCount === 1 && isRealBrowserRuntime()) {
		untrack(() => {
			themeRuntime.sfxEnabled = loadZakkaSfxEnabled();
			const savedAccent = document.documentElement.getAttribute(
				"data-macaron-accent",
			);
			if (
				savedAccent === "strawberry" ||
				savedAccent === "mint" ||
				savedAccent === "sky" ||
				savedAccent === "lavender" ||
				savedAccent === "lemon"
			) {
				themeRuntime.activeAccent = savedAccent;
			}

			syncThemeRuntimeFromEnvironment();
		});

		const syncDark = () => {
			const nextDark = document.documentElement.classList.contains("dark");
			if (themeRuntime.isDark !== nextDark) {
				themeRuntime.isDark = nextDark;
			}
		};

		const observer = new MutationObserver(syncDark);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class"],
		});

		window.addEventListener("theme-change", syncDark);

		handles.runtimeCleanup = () => {
			observer.disconnect();
			window.removeEventListener("theme-change", syncDark);
			clearMotionPrefsFromDom();
			handles.lastMotionAppliedActive = false;
		};
	}

	return () => {
		if (released) return;
		released = true;
		releaseEnvSync();
		handles.mountRefCount = Math.max(0, handles.mountRefCount - 1);
		if (handles.mountRefCount === 0 && handles.runtimeCleanup) {
			handles.runtimeCleanup();
			handles.runtimeCleanup = null;
		}
	};
}

/**
 * 独立引用计数的站内音乐桥接挂载：
 * 仅在非工作区且启用左栏播放器（或用户主动点击顶栏音乐键）时挂载，
 * 避免 `/chat/` 工作区或 `/404/` 单栏页冷启动抢跑站内音乐引擎与歌词拉取。
 */
export function retainThemeMusicBridge(
	initialPlaylist: SiteTrack[] = [],
): () => void {
	const handles = getThemeRuntimeHandles();
	untrack(() => {
		seedSharedMusicPlaylist(initialPlaylist);
	});
	const bridge = getSharedMusicBridge();
	let released = false;
	handles.musicBridgeRefCount += 1;

	if (handles.musicBridgeRefCount === 1 && isRealBrowserRuntime()) {
		untrack(() => {
			handles.musicBridgeUnmount = bridge.mount();
		});
	}

	return () => {
		if (released) return;
		released = true;
		handles.musicBridgeRefCount = Math.max(0, handles.musicBridgeRefCount - 1);
		if (handles.musicBridgeRefCount === 0 && handles.musicBridgeUnmount) {
			handles.musicBridgeUnmount();
			handles.musicBridgeUnmount = null;
		}
	};
}
