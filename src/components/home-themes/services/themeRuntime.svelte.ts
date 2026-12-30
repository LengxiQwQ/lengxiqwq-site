import { untrack } from "svelte";
import { DARK_MODE, LIGHT_MODE } from "@/constants/constants";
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
import type {
	MacaronAccentKey,
	MacaronShellLayout,
	MacaronTrack,
} from "../macaron/types";
import {
	loadZakkaSfxEnabled,
	playZakkaSfx,
	setZakkaSfxEnabled,
} from "../macaron/zakkaSfx";
import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	type HomeThemeId,
	type ThemeFamilyId,
	type ThemeSkinId,
} from "../registry";
import {
	getThemeLayoutForRoute,
	isCustomThemeRoute,
	isHomeThemeRoute,
	normalizeThemePathname,
} from "../routes";
import { getStoredHomeTheme, HOME_THEME_ROUTE_SYNC_EVENT } from "../state";

export interface ThemeRuntimeState {
	themeId: HomeThemeId;
	family: ThemeFamilyId;
	skin: ThemeSkinId;
	active: boolean;
	layout: MacaronShellLayout;
	currentPath: string;
	isHome: boolean;
	isDark: boolean;
	sfxEnabled: boolean;
	activeAccent: MacaronAccentKey;
	searchOpen: boolean;
	toastMessage: string | null;
}

const defaultMeta = getHomeThemeMeta(DEFAULT_HOME_THEME);

function readInitialRuntimeState(): ThemeRuntimeState {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return {
			themeId: DEFAULT_HOME_THEME,
			family: defaultMeta.family,
			skin: defaultMeta.skin ?? "zakka-paper",
			active: true,
			layout: "three-col",
			currentPath: "/",
			isHome: true,
			isDark: false,
			sfxEnabled: false,
			activeAccent: "strawberry",
			searchOpen: false,
			toastMessage: null,
		};
	}

	const nextPath = normalizeThemePathname(window.location.pathname || "/");
	const nextThemeId = getStoredHomeTheme();
	const meta = getHomeThemeMeta(nextThemeId);
	const isAdapted = isCustomThemeRoute(nextPath);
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
		family: meta.family,
		skin: meta.skin ?? "zakka-paper",
		active: meta.mode === "custom-svelte" && isAdapted,
		layout: getThemeLayoutForRoute(nextPath),
		currentPath: nextPath,
		isHome: isHomeThemeRoute(nextPath),
		isDark: document.documentElement.classList.contains("dark"),
		sfxEnabled: loadZakkaSfxEnabled(),
		activeAccent,
		searchOpen: false,
		toastMessage: null,
	};
}

const GLOBAL_THEME_RUNTIME_KEY = Symbol.for("lengxi.themeRuntime.v2");
const GLOBAL_MUSIC_BRIDGE_KEY = Symbol.for("lengxi.musicBridge.v2");

function getOrCreateThemeRuntime(): ThemeRuntimeState {
	if (typeof window !== "undefined") {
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

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let envSyncRefCount = 0;
let envSyncCleanup: (() => void) | null = null;
let mountRefCount = 0;
let runtimeCleanup: (() => void) | null = null;
let lastMotionAppliedActive: boolean | null = null;
let docScrollLockCount = 0;

/** 引用计数文档滚动锁，彻底杜绝抽屉与搜索弹窗嵌套开启后关闭把 overflow 永久锁死在 hidden */
export function acquireDocumentScrollLock(): () => void {
	if (typeof document === "undefined") return () => {};
	let released = false;
	docScrollLockCount += 1;
	if (docScrollLockCount === 1) {
		document.documentElement.style.overflow = "hidden";
	}
	return () => {
		if (released) return;
		released = true;
		docScrollLockCount = Math.max(0, docScrollLockCount - 1);
		if (docScrollLockCount === 0) {
			document.documentElement.style.overflow = "";
		}
	};
}

export function resetDocumentScrollLocks(): void {
	docScrollLockCount = 0;
	if (typeof document !== "undefined") {
		document.documentElement.style.overflow = "";
	}
}

// 单例音乐桥接（全站所有壳层与控件通过 globalThis Symbol 共享唯一播放态）
let musicBridgeInstance: ReturnType<typeof createMusicBridge> | null = null;
let musicBridgeUnmount: (() => void) | null = null;

export function getSharedMusicBridge(): ReturnType<typeof createMusicBridge> {
	if (typeof window !== "undefined") {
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

export function seedSharedMusicPlaylist(playlist: MacaronTrack[]): void {
	if (!playlist || playlist.length === 0) return;
	const bridge = getSharedMusicBridge();
	if (bridge.state.playlist.length === 0) {
		bridge.state.playlist = playlist;
	}
}

export function getSharedMusicSnapshot(): MusicBridgeSnapshot {
	return getSharedMusicBridge().state;
}

export function showThemeToast(msg: string): void {
	if (toastTimer) clearTimeout(toastTimer);
	themeRuntime.toastMessage = msg;
	toastTimer = setTimeout(() => {
		themeRuntime.toastMessage = null;
		toastTimer = null;
	}, 2900);
}

export function openThemeSearch(): void {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("mj:close-nav-menus"));
		window.dispatchEvent(new CustomEvent("mj:close-style-switcher"));
	}
	themeRuntime.searchOpen = true;
}

export function closeThemeSearch(): void {
	themeRuntime.searchOpen = false;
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
	playZakkaSfx("paper");
	const desk =
		document.getElementById("mj-zakka-desk") ??
		document.getElementById("main-grid");
	if (desk) {
		desk.scrollIntoView({
			behavior: prefersReducedMotion() ? "instant" : "smooth",
			block: "start",
		});
	}
}

export function scrollToThemeTop(): void {
	playZakkaSfx("chime");
	window.scrollTo({
		top: 0,
		behavior: prefersReducedMotion() ? "instant" : "smooth",
	});
}

export function syncThemeRuntimeFromEnvironment(pathname?: string): void {
	if (typeof window === "undefined" || typeof document === "undefined") return;
	const nextPath = normalizeThemePathname(
		pathname ?? (window.location.pathname || "/"),
	);
	const nextThemeId = getStoredHomeTheme();
	const meta = getHomeThemeMeta(nextThemeId);
	const nextFamily = meta.family;
	const nextSkin: ThemeSkinId = meta.skin ?? "zakka-paper";
	const isAdapted = isCustomThemeRoute(nextPath);
	const nextIsHome = isHomeThemeRoute(nextPath);
	const nextLayout = getThemeLayoutForRoute(nextPath);
	const nextActive = meta.mode === "custom-svelte" && isAdapted;
	const nextIsDark = document.documentElement.classList.contains("dark");

	if (themeRuntime.themeId !== nextThemeId) themeRuntime.themeId = nextThemeId;
	if (themeRuntime.family !== nextFamily) themeRuntime.family = nextFamily;
	if (themeRuntime.skin !== nextSkin) themeRuntime.skin = nextSkin;
	if (themeRuntime.currentPath !== nextPath) {
		themeRuntime.currentPath = nextPath;
	}
	if (themeRuntime.isHome !== nextIsHome) themeRuntime.isHome = nextIsHome;
	if (themeRuntime.layout !== nextLayout) themeRuntime.layout = nextLayout;
	if (themeRuntime.active !== nextActive) themeRuntime.active = nextActive;
	if (themeRuntime.isDark !== nextIsDark) themeRuntime.isDark = nextIsDark;

	const shouldApplyMotion = nextActive && nextFamily === "macaron";
	if (lastMotionAppliedActive !== shouldApplyMotion) {
		lastMotionAppliedActive = shouldApplyMotion;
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
	envSyncRefCount += 1;

	if (envSyncRefCount === 1 && typeof window !== "undefined") {
		untrack(() => {
			syncThemeRuntimeFromEnvironment();
		});
		const onSync = () => {
			syncThemeRuntimeFromEnvironment();
		};
		const onRouteSync = (e: Event) => {
			const detail = (e as CustomEvent<{ pathname?: string }>).detail;
			syncThemeRuntimeFromEnvironment(detail?.pathname);
		};
		const onSwupSync = () => {
			resetDocumentScrollLocks();
			syncThemeRuntimeFromEnvironment();
		};
		window.addEventListener(HOME_THEME_CHANGE_EVENT, onSync);
		window.addEventListener(HOME_THEME_ROUTE_SYNC_EVENT, onRouteSync);
		window.addEventListener("popstate", onSync);
		document.addEventListener("swup:content:replace", onSwupSync);
		envSyncCleanup = () => {
			window.removeEventListener(HOME_THEME_CHANGE_EVENT, onSync);
			window.removeEventListener(HOME_THEME_ROUTE_SYNC_EVENT, onRouteSync);
			window.removeEventListener("popstate", onSync);
			document.removeEventListener("swup:content:replace", onSwupSync);
		};
	}

	return () => {
		envSyncRefCount = Math.max(0, envSyncRefCount - 1);
		if (envSyncRefCount === 0 && envSyncCleanup) {
			envSyncCleanup();
			envSyncCleanup = null;
		}
	};
}

/**
 * 完整运行时引用计数挂载（仅当自定义主题真实激活时才调用）：
 * 无论同时挂载 1 个还是 4 个壳层 Island，全局 MutationObserver / Ctrl+K / MusicBridge 只注册唯一一份，
 * 切回原版流萤或进入 /chat/ 时引用计数归零并彻底释放全部资源！
 */
export function retainThemeRuntime(
	initialPlaylist: MacaronTrack[] = [],
): () => void {
	const releaseEnvSync = retainThemeEnvSync();
	untrack(() => {
		seedSharedMusicPlaylist(initialPlaylist);
	});
	const bridge = getSharedMusicBridge();
	mountRefCount += 1;

	if (mountRefCount === 1 && typeof window !== "undefined") {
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
			musicBridgeUnmount = bridge.mount();
		});

		const syncDark = () => {
			const nextDark = document.documentElement.classList.contains("dark");
			if (themeRuntime.isDark !== nextDark) {
				themeRuntime.isDark = nextDark;
			}
		};
		const onGlobalKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				if (!document.documentElement.hasAttribute("data-home-theme-active")) {
					return;
				}
				e.preventDefault();
				themeRuntime.searchOpen = !themeRuntime.searchOpen;
			}
		};

		const observer = new MutationObserver(syncDark);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class"],
		});

		window.addEventListener("theme-change", syncDark);
		document.addEventListener("keydown", onGlobalKey);

		runtimeCleanup = () => {
			observer.disconnect();
			window.removeEventListener("theme-change", syncDark);
			document.removeEventListener("keydown", onGlobalKey);
			musicBridgeUnmount?.();
			musicBridgeUnmount = null;
			clearMotionPrefsFromDom();
			lastMotionAppliedActive = false;
			if (toastTimer) {
				clearTimeout(toastTimer);
				toastTimer = null;
			}
		};
	}

	return () => {
		releaseEnvSync();
		mountRefCount = Math.max(0, mountRefCount - 1);
		if (mountRefCount === 0 && runtimeCleanup) {
			runtimeCleanup();
			runtimeCleanup = null;
		}
	};
}
