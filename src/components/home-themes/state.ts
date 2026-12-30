import { revealClassicNavbarAndSyncScroll } from "@/utils/scroll-utils";
import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEME_STORAGE_KEY,
	type HomeThemeId,
	isValidHomeTheme,
	loadThemeComponent,
	loadThemeSkin,
	type ThemeFamilyId,
	type ThemeSkinId,
} from "./registry";
import {
	getThemeLayoutForRoute,
	isCustomThemeRoute,
	isHomeThemeRoute,
} from "./routes";
import { ensureShellDataLoaded } from "./services/shellDataStore.svelte";

/** 向后兼容别名：统一指向 routes.ts 中的单一路由事实源 */
export const isStyledHomeRoute: (pathname: string) => boolean =
	isCustomThemeRoute;

export interface ThemeChangeEventDetail {
	themeId: HomeThemeId;
	family: ThemeFamilyId;
	skin?: ThemeSkinId;
	sameFamily: boolean;
}

export function getStoredHomeTheme(): HomeThemeId {
	if (typeof window === "undefined") return DEFAULT_HOME_THEME;
	try {
		const params = new URLSearchParams(window.location.search);
		const queryTheme = params.get("theme");
		if (isValidHomeTheme(queryTheme)) {
			try {
				window.localStorage.setItem(HOME_THEME_STORAGE_KEY, queryTheme);
			} catch {
				// ignore storage restriction
			}
			return queryTheme;
		}
	} catch {
		// ignore URL parsing error
	}
	try {
		const stored = window.localStorage.getItem(HOME_THEME_STORAGE_KEY);
		if (isValidHomeTheme(stored)) return stored;
	} catch {
		// ignore storage restriction
	}
	return DEFAULT_HOME_THEME;
}

export function applyHomeThemeToDocument(
	themeId: HomeThemeId,
	pathname?: string,
): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	const currentPath =
		pathname ??
		(typeof window !== "undefined" ? window.location.pathname : "/");
	const meta = getHomeThemeMeta(themeId);
	const active =
		meta.mode === "custom-svelte" && isCustomThemeRoute(currentPath);

	root.setAttribute("data-home-theme", themeId);
	root.setAttribute("data-site-theme", themeId);
	root.setAttribute("data-theme-family", meta.family);
	root.setAttribute(
		"data-mj-is-home",
		isHomeThemeRoute(currentPath) ? "true" : "false",
	);

	if (meta.skin) {
		root.setAttribute("data-theme-skin", meta.skin);
	} else {
		root.removeAttribute("data-theme-skin");
	}

	if (active) {
		root.setAttribute("data-home-theme-active", "true");
		root.setAttribute("data-theme-layout", getThemeLayoutForRoute(currentPath));
		root.setAttribute("data-theme-chrome", "persistent");
		if (meta.legacyVariantAttr) {
			root.setAttribute("data-macaron-variant", meta.legacyVariantAttr);
		} else {
			root.removeAttribute("data-macaron-variant");
		}
	} else {
		root.removeAttribute("data-home-theme-active");
		root.removeAttribute("data-theme-layout");
		root.removeAttribute("data-theme-chrome");
		root.removeAttribute("data-macaron-variant");
	}
}

export function setHomeTheme(themeId: HomeThemeId, sameFamily = false): void {
	if (typeof window === "undefined") return;
	const meta = getHomeThemeMeta(themeId);
	try {
		window.localStorage.setItem(HOME_THEME_STORAGE_KEY, themeId);
	} catch {
		// ignore storage restriction
	}
	try {
		const url = new URL(window.location.href);
		if (
			url.searchParams.has("theme") &&
			url.searchParams.get("theme") !== themeId
		) {
			url.searchParams.delete("theme");
			window.history.replaceState(window.history.state, "", url.toString());
		}
	} catch {
		// ignore history errors
	}
	applyHomeThemeToDocument(themeId);
	window.dispatchEvent(
		new CustomEvent<ThemeChangeEventDetail>(HOME_THEME_CHANGE_EVENT, {
			detail: {
				themeId,
				family: meta.family,
				skin: meta.skin,
				sameFamily,
			},
		}),
	);
}

let themeTransitionSeq = 0;

/**
 * 丝滑切换主题：
 * 1. 先预加载目标主题的主体或轻量皮肤包（零白屏等待）；
 * 2. 同家族切换（如 macaron-journal ⇄ macaron-v01）：纯皮肤热换装，不卸载壳层、不重置滚动位置、音乐播放不断音；
 * 3. 跨家族切换（如 macaron-* ⇄ classic-firefly）：使用 View Transitions 交叉淡入淡出并保持当前阅读滚动位置。
 */
export async function switchHomeThemeSmoothly(
	themeId: HomeThemeId,
): Promise<void> {
	if (typeof window === "undefined" || typeof document === "undefined") return;

	const transitionId = ++themeTransitionSeq;
	const prevThemeId = getStoredHomeTheme();
	const prevMeta = getHomeThemeMeta(prevThemeId);
	const nextMeta = getHomeThemeMeta(themeId);
	const sameFamily =
		prevMeta.mode === "custom-svelte" &&
		nextMeta.mode === "custom-svelte" &&
		prevMeta.family === nextMeta.family;

	const onAdaptedRoute = isCustomThemeRoute(window.location.pathname);
	const onHomeRoute = isHomeThemeRoute(window.location.pathname);
	const onChatRoute =
		document.documentElement.hasAttribute("data-chat-page") ||
		window.location.pathname.startsWith("/chat");

	const savedScrollY = window.scrollY;
	const contentCol = onChatRoute
		? null
		: document.getElementById("content-column");
	const prevContentViewportTop = contentCol
		? contentCol.getBoundingClientRect().top
		: null;

	if (nextMeta.mode === "custom-svelte") {
		if (sameFamily || onChatRoute) {
			await loadThemeSkin(themeId);
		} else if (onHomeRoute) {
			await Promise.all([loadThemeComponent(themeId), ensureShellDataLoaded()]);
		} else if (onAdaptedRoute) {
			await Promise.all([loadThemeSkin(themeId), ensureShellDataLoaded()]);
		}
	}

	if (transitionId !== themeTransitionSeq) return;

	const restoreScrollPosition = () => {
		if (onChatRoute) return;
		const maxScroll = Math.max(
			0,
			document.documentElement.scrollHeight - window.innerHeight,
		);
		let targetY: number;
		if (sameFamily) {
			targetY = Math.min(savedScrollY, maxScroll);
		} else if (onHomeRoute && savedScrollY <= 40) {
			targetY = 0;
		} else if (contentCol && prevContentViewportTop !== null) {
			const postDocTop =
				contentCol.getBoundingClientRect().top + window.scrollY;
			const rawTarget = postDocTop - prevContentViewportTop;
			targetY = Math.max(0, Math.min(Math.round(rawTarget), maxScroll));
		} else {
			targetY = Math.min(savedScrollY, maxScroll);
		}
		if (Math.abs(window.scrollY - targetY) > 1) {
			window.scrollTo({ top: targetY, behavior: "instant" });
		}
		if (nextMeta.mode === "native-ssr") {
			revealClassicNavbarAndSyncScroll();
		}
	};

	const commit = () => {
		if (nextMeta.mode === "native-ssr") {
			revealClassicNavbarAndSyncScroll();
		}
		setHomeTheme(themeId, sameFamily || onChatRoute);
		if (!sameFamily && !onChatRoute) {
			restoreScrollPosition();
		}
	};

	// 全站 5 套主题均已同构 SSR 输出并预热就绪：
	// 直接使用轻量同步属性热切（<20ms 即时响应），避免 startViewTransition 在万字代码长文上截屏 SVG 滤镜造成数百毫秒卡顿
	document.documentElement.classList.add("is-theme-switching");
	commit();
	requestAnimationFrame(() => {
		restoreScrollPosition();
		if (transitionId === themeTransitionSeq) {
			document.documentElement.classList.remove("is-theme-switching");
		}
	});
}

export const HOME_THEME_ROUTE_SYNC_EVENT = "lengxi:home-theme-route-sync";

export function syncHomeThemeForRoute(pathname: string): void {
	applyHomeThemeToDocument(getStoredHomeTheme(), pathname);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent<{ pathname: string }>(HOME_THEME_ROUTE_SYNC_EVENT, {
				detail: { pathname },
			}),
		);
	}
}
