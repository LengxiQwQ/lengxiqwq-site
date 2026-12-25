import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEME_STORAGE_KEY,
	type HomeThemeId,
	isValidHomeTheme,
	loadThemeComponent,
} from "./registry";

export function isStyledHomeRoute(pathname: string): boolean {
	const clean = (pathname || "/").replace(/\/+$/, "") || "/";
	if (clean === "/") return true;
	return /^\/\d+$/.test(clean);
}

export function getStoredHomeTheme(): HomeThemeId {
	if (typeof window === "undefined") return DEFAULT_HOME_THEME;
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
		meta.mode === "custom-svelte" && isStyledHomeRoute(currentPath);

	root.setAttribute("data-home-theme", themeId);
	if (active) {
		root.setAttribute("data-home-theme-active", "true");
	} else {
		root.removeAttribute("data-home-theme-active");
	}
}

export function setHomeTheme(themeId: HomeThemeId): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(HOME_THEME_STORAGE_KEY, themeId);
	} catch {
		// ignore storage restriction
	}
	applyHomeThemeToDocument(themeId);
	window.dispatchEvent(
		new CustomEvent(HOME_THEME_CHANGE_EVENT, { detail: { themeId } }),
	);
}

/**
 * 丝滑切换主题：
 * 1. 先预加载目标主题的异步分包（切皮肤绝不出现空白闪屏）；
 * 2. 使用浏览器原生 View Transitions API 做柔和交叉淡入淡出，并复位滚动位置；
 * 3. 在不支持 View Transitions 或用户开启减弱动效时优雅降级为瞬时无抖切换。
 */
export async function switchHomeThemeSmoothly(
	themeId: HomeThemeId,
): Promise<void> {
	if (typeof window === "undefined" || typeof document === "undefined") return;

	const meta = getHomeThemeMeta(themeId);
	if (meta.mode === "custom-svelte") {
		await loadThemeComponent(themeId);
	}

	const commit = () => {
		setHomeTheme(themeId);
		if (isStyledHomeRoute(window.location.pathname)) {
			window.scrollTo({ top: 0, behavior: "instant" });
		}
	};

	const reduceMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;

	if (
		typeof document.startViewTransition === "function" &&
		!reduceMotion &&
		isStyledHomeRoute(window.location.pathname)
	) {
		document.documentElement.classList.add("is-theme-switching");
		try {
			const vt = document.startViewTransition(() => {
				commit();
			});
			await vt.finished;
		} catch {
			// ignore interrupted transition
		} finally {
			document.documentElement.classList.remove("is-theme-switching");
		}
		return;
	}

	commit();
}

export function syncHomeThemeForRoute(pathname: string): void {
	applyHomeThemeToDocument(getStoredHomeTheme(), pathname);
}
