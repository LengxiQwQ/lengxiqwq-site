/**
 * 渐进式全站手账适配路由注册表（单一事实源）
 *
 * `state.ts`、`HomeThemeInit.astro`、`SiteStyleSwitcher.svelte` 与 `swup-transitions.ts`
 * 全部消费这一份规则，杜绝硬编码分叉。
 *
 * 未来每完成一个子页面的手账适配，只需在 `CUSTOM_THEME_ROUTES` 追加一行规则即可全站自动接管：
 * - `exact`：归一化去尾斜杠后的精确路径（如 "/friends"）
 * - `prefix`：前缀路径（如 "/projects" 自动匹配 "/projects" 及 "/projects/xxx"）
 * - `pattern`：正则表达式源码字符串（如 "^/\\d+$" 匹配分页 /2/、/3/）
 *
 * 注意：所有规则均保持纯 JSON 可序列化，以便 `HomeThemeInit.astro` 通过 `define:vars`
 * 注入首屏内联防闪脚本。
 */
export interface ThemeRouteRule {
	id: string;
	exact?: string;
	prefix?: string;
	pattern?: string;
}

export const CUSTOM_THEME_ROUTES: readonly ThemeRouteRule[] = [
	{ id: "home", exact: "/" },
	{ id: "home-pagination", pattern: "^/\\d+$" },
	// 后续每完成一个子页面适配，在此登记一行即可：
	// { id: "projects", prefix: "/projects" },
	// { id: "posts", prefix: "/posts" },
	// { id: "archive", exact: "/archive" },
	// { id: "friends", exact: "/friends" },
	// { id: "dynamic", exact: "/dynamic" },
	// { id: "gallery", prefix: "/gallery" },
	// { id: "guestbook", exact: "/guestbook" },
	// { id: "about", exact: "/about" },
] as const;

interface CompiledThemeRouteRule extends ThemeRouteRule {
	regex?: RegExp;
}

const COMPILED_ROUTES: readonly CompiledThemeRouteRule[] =
	CUSTOM_THEME_ROUTES.map((rule) => ({
		...rule,
		regex: rule.pattern ? new RegExp(rule.pattern) : undefined,
	}));

/** 归一化路径（剥离协议域名、查询串、哈希与尾部斜杠，空路径回落为 "/"） */
export function normalizeThemePathname(input: string): string {
	let raw = input || "/";
	if (/^https?:\/\//i.test(raw)) {
		try {
			raw = new URL(raw).pathname;
		} catch {
			// 非标准 URL 原样按路径截断
		}
	}
	const pathOnly = raw.split(/[?#]/)[0] || "/";
	return pathOnly.replace(/\/+$/, "") || "/";
}

/** 判断指定路径是否已纳入自定义主题接管范围 */
export function isCustomThemeRoute(pathname: string): boolean {
	const clean = normalizeThemePathname(pathname);
	for (const rule of COMPILED_ROUTES) {
		if (rule.exact !== undefined && clean === rule.exact) {
			return true;
		}
		if (
			rule.prefix !== undefined &&
			(clean === rule.prefix || clean.startsWith(`${rule.prefix}/`))
		) {
			return true;
		}
		if (rule.regex?.test(clean)) {
			return true;
		}
	}
	return false;
}

/** 是否已有首页之外的适配子页面（用于切换器动态文案提示） */
export function hasAdaptedSubpages(): boolean {
	return CUSTOM_THEME_ROUTES.some(
		(rule) => rule.id !== "home" && rule.id !== "home-pagination",
	);
}

/** 供 Astro 内联脚本通过 define:vars 序列化的纯对象副本 */
export function getSerializableThemeRoutes(): ThemeRouteRule[] {
	return CUSTOM_THEME_ROUTES.map((rule) => ({ ...rule }));
}
