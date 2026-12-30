import type { MacaronShellLayout } from "./macaron/types";

/**
 * 全站多主题路由策略与布局映射（单一事实源）
 *
 * `state.ts`、`HomeThemeInit.astro`、`SiteStyleSwitcher.svelte`、`ThemeChromeHost`
 * 与 `swup-transitions.ts` 全部消费这一份规则，杜绝硬编码分叉。
 *
 * 扩展方式（任选其一，1 行生效）：
 * - 渐进单页放开：在 `CUSTOM_THEME_ROUTES` 取消注释或追加 `{ id, prefix | exact }`；
 * - 全站一键放开：将 `ENABLE_ALL_NON_EXEMPT_SUBPAGES` 改为 `true`（所有非豁免子页立即自动启用
 *   Swup 外常驻壳层 + 轨道 1 单源皮肤，/chat/ 等独立应用仍严格受 `EXEMPT_THEME_ROUTES` 保护）。
 */
export interface ThemeRouteRule {
	id: string;
	exact?: string;
	prefix?: string;
	pattern?: string;
	layout?: MacaronShellLayout;
}

/**
 * 全站非豁免子页一键接管总开关：
 * - `false`（当前默认）：仅启用 `CUSTOM_THEME_ROUTES` 中登记的页面（当前为主页 `/` 与分页 `/2/`），
 *   子页面保持原版流萤，方便逐页验收或随时放开。
 * - `true`：除 `EXEMPT_THEME_ROUTES` 外全站自动接入常驻主题壳层与单源子页皮肤。
 */
export const ENABLE_ALL_NON_EXEMPT_SUBPAGES = true;

/** 显式豁免路由：内部后台或内嵌透明评论 iframe，不被博客主题外壳包裹 */
export const EXEMPT_THEME_ROUTES: readonly ThemeRouteRule[] = [
	{ id: "console", prefix: "/console" },
	{ id: "admin", prefix: "/admin" },
	{ id: "dynamic-comments", exact: "/dynamic/comments" },
	{ id: "analytics", exact: "/analytics" },
] as const;

/** 已启用的自定义主题适配路由表 */
export const CUSTOM_THEME_ROUTES: readonly ThemeRouteRule[] = [
	{ id: "home", exact: "/", layout: "three-col" },
	{ id: "home-pagination", pattern: "^/(?!404$)\\d+$", layout: "three-col" },
	// 后续逐页开启时取消注释即可（Swup 常驻壳层 + 单源子页皮肤已全部就绪）：
	// { id: "posts", prefix: "/posts", layout: "two-col-right" },
	// { id: "projects", prefix: "/projects", layout: "two-col-left" },
	// { id: "archive", exact: "/archive", layout: "two-col-left" },
	// { id: "friends", exact: "/friends", layout: "two-col-left" },
	// { id: "dynamic", prefix: "/dynamic", layout: "two-col-left" },
	// { id: "gallery", prefix: "/gallery", layout: "two-col-left" },
	// { id: "guestbook", exact: "/guestbook", layout: "two-col-left" },
	// { id: "about", exact: "/about", layout: "two-col-left" },
] as const;

/** 各特殊页面在启用自定义主题时的桌面空间映射：
 * - /chat 聊天室启用 workspace（只保留专属顶栏，隐藏 Hero、双侧栏与页脚面板）
 * - /404 启用 single（保留专属顶栏与页脚，隐藏 Hero 与双侧栏）
 * - 其余全部 28+ 常用与冷门博客页面统一保留全屏 Hero + 顶栏 + 左右双侧栏 + 页脚
 */
export const ROUTE_LAYOUT_RULES: readonly ThemeRouteRule[] = [
	{ id: "chat-workspace", prefix: "/chat", layout: "workspace" },
	{ id: "not-found", exact: "/404", layout: "single" },
] as const;

interface CompiledThemeRouteRule extends ThemeRouteRule {
	regex?: RegExp;
}

function compileRules(
	rules: readonly ThemeRouteRule[],
): readonly CompiledThemeRouteRule[] {
	return rules.map((rule) => ({
		...rule,
		regex: rule.pattern ? new RegExp(rule.pattern) : undefined,
	}));
}

const COMPILED_EXEMPT = compileRules(EXEMPT_THEME_ROUTES);
const COMPILED_ADAPTED = compileRules(CUSTOM_THEME_ROUTES);
const COMPILED_LAYOUTS = compileRules(ROUTE_LAYOUT_RULES);

function matchRule(cleanPath: string, rule: CompiledThemeRouteRule): boolean {
	if (rule.exact !== undefined && cleanPath === rule.exact) {
		return true;
	}
	if (
		rule.prefix !== undefined &&
		(cleanPath === rule.prefix || cleanPath.startsWith(`${rule.prefix}/`))
	) {
		return true;
	}
	if (rule.regex?.test(cleanPath)) {
		return true;
	}
	return false;
}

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

/** 判断指定路径是否为显式豁免页面（如 /chat/、/console/、/admin/） */
export function isExemptThemeRoute(pathname: string): boolean {
	const clean = normalizeThemePathname(pathname);
	return COMPILED_EXEMPT.some((rule) => matchRule(clean, rule));
}

/** 判断指定路径是否为首页（含分页 /2/、/3/，显式排除 /404） */
export function isHomeThemeRoute(pathname: string): boolean {
	const clean = normalizeThemePathname(pathname);
	return clean === "/" || (clean !== "/404" && /^\/\d+$/.test(clean));
}

/** 判断指定路径是否纳入自定义主题接管范围 */
export function isCustomThemeRoute(pathname: string): boolean {
	const clean = normalizeThemePathname(pathname);
	if (isExemptThemeRoute(clean)) return false;
	if (ENABLE_ALL_NON_EXEMPT_SUBPAGES) return true;
	return COMPILED_ADAPTED.some((rule) => matchRule(clean, rule));
}

/** 解析指定路径在自定义主题下的推荐栏位布局（除 /404 外默认全部保留左右双侧栏） */
export function getThemeLayoutForRoute(pathname: string): MacaronShellLayout {
	const clean = normalizeThemePathname(pathname);
	for (const rule of COMPILED_LAYOUTS) {
		if (rule.layout && matchRule(clean, rule)) return rule.layout;
	}
	for (const rule of COMPILED_ADAPTED) {
		if (rule.layout && matchRule(clean, rule)) return rule.layout;
	}
	return "three-col";
}

/** 是否已有首页之外的适配子页面（用于切换器动态文案提示） */
export function hasAdaptedSubpages(): boolean {
	if (ENABLE_ALL_NON_EXEMPT_SUBPAGES) return true;
	return CUSTOM_THEME_ROUTES.some(
		(rule) => rule.id !== "home" && rule.id !== "home-pagination",
	);
}

export interface SerializableThemeRouteConfig {
	enableAllSubpages: boolean;
	exemptRoutes: ThemeRouteRule[];
	adaptedRoutes: ThemeRouteRule[];
	layoutRoutes: ThemeRouteRule[];
}

/** 供 Astro 内联脚本通过 define:vars 序列化的纯对象配置 */
export function getSerializableThemeRouteConfig(): SerializableThemeRouteConfig {
	return {
		enableAllSubpages: ENABLE_ALL_NON_EXEMPT_SUBPAGES,
		exemptRoutes: EXEMPT_THEME_ROUTES.map((r) => ({ ...r })),
		adaptedRoutes: CUSTOM_THEME_ROUTES.map((r) => ({ ...r })),
		layoutRoutes: ROUTE_LAYOUT_RULES.map((r) => ({ ...r })),
	};
}

/** 兼容旧导出名 */
export function getSerializableThemeRoutes(): ThemeRouteRule[] {
	return CUSTOM_THEME_ROUTES.map((rule) => ({ ...rule }));
}
