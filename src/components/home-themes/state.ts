import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEME_STORAGE_KEY,
	type HomeThemeId,
	isValidHomeTheme,
	loadThemeComponent,
} from "./registry";
import { isCustomThemeRoute } from "./routes";

/** 向后兼容别名：统一指向 routes.ts 中的单一路由事实源 */
export const isStyledHomeRoute = isCustomThemeRoute;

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
		meta.mode === "custom-svelte" && isCustomThemeRoute(currentPath);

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
 * 2. 使用浏览器原生 View Transitions API 做柔和交叉淡入淡出，并同步 flush DOM 与滚动复位；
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

	const onAdaptedRoute = isCustomThemeRoute(window.location.pathname);

	const commit = () => {
		setHomeTheme(themeId);
		if (onAdaptedRoute) {
			window.scrollTo({ top: 0, behavior: "instant" });
		}
	};

	const reduceMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;

	if (
		typeof document.startViewTransition === "function" &&
		!reduceMotion &&
		onAdaptedRoute
	) {
		document.documentElement.classList.add("is-theme-switching");
		try {
			const vt = document.startViewTransition(async () => {
				commit();
				// 等待微任务队列，确保订阅者（如 HomeThemeHost）DOM 同步就绪后再截图过渡
				await Promise.resolve();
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
