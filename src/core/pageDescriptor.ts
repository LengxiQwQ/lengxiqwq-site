import type {
	PageDescriptor,
	PageDescriptorHint,
	PageKind,
	PageRegionVisibility,
	PageScrollOwner,
	SiteLayoutMode,
} from "@/themes/contracts";

export interface RouteRule {
	id: string;
	exact?: string;
	prefix?: string;
	pattern?: string;
	layout?: SiteLayoutMode;
	kind?: PageKind;
}

/** 全站非豁免子页总开关（保持既有默认 true） */
export const ENABLE_ALL_NON_EXEMPT_SUBPAGES: boolean = true;

/** 显式豁免路由：后台管理、透明评论 iframe 嵌入与 301 重定向分析别名 */
export const EXEMPT_THEME_ROUTES: readonly RouteRule[] = [
	{ id: "console", prefix: "/console", kind: "exempt" },
	{ id: "admin", prefix: "/admin", kind: "exempt" },
	{ id: "dynamic-comments", exact: "/dynamic/comments", kind: "exempt" },
	{ id: "analytics", exact: "/analytics", kind: "exempt" },
] as const;

/** 已启用的自定义主题适配路由表（首页数字分页严格为正整数 >= 1，排除 /0 与 /404） */
export const CUSTOM_THEME_ROUTES: readonly RouteRule[] = [
	{ id: "home", exact: "/", layout: "three-col", kind: "home" },
	{
		id: "home-pagination",
		pattern: "^/(?!404$)[1-9]\\d*$",
		layout: "three-col",
		kind: "home",
	},
] as const;

/** 特殊页面布局映射规则（同时覆盖 /404 与 /404.html） */
export const ROUTE_LAYOUT_RULES: readonly RouteRule[] = [
	{ id: "chat-workspace", prefix: "/chat", layout: "workspace", kind: "chat" },
	{
		id: "not-found",
		pattern: "^/404(?:\\.html)?$",
		layout: "single",
		kind: "not-found",
	},
] as const;

interface CompiledRouteRule extends RouteRule {
	regex?: RegExp;
}

function compileRules(
	rules: readonly RouteRule[],
): readonly CompiledRouteRule[] {
	return rules.map((rule) => ({
		...rule,
		regex: rule.pattern ? new RegExp(rule.pattern) : undefined,
	}));
}

const COMPILED_EXEMPT: readonly CompiledRouteRule[] =
	compileRules(EXEMPT_THEME_ROUTES);
const COMPILED_ADAPTED: readonly CompiledRouteRule[] =
	compileRules(CUSTOM_THEME_ROUTES);
const COMPILED_LAYOUTS: readonly CompiledRouteRule[] =
	compileRules(ROUTE_LAYOUT_RULES);

function matchRule(cleanPath: string, rule: CompiledRouteRule): boolean {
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
export function normalizeRoutePathname(input: string): string {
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

/** 判断指定路径是否为显式豁免页面 */
export function isExemptRoute(pathname: string): boolean {
	const clean = normalizeRoutePathname(pathname);
	return COMPILED_EXEMPT.some((rule) => matchRule(clean, rule));
}

/** 解析首页数字分页页码：`/` 返回 1，`/2/` 返回 2，`/0/`、`/404/` 及非分页返回 null */
export function parseHomePageNumber(pathname: string): number | null {
	const clean = normalizeRoutePathname(pathname);
	if (clean === "/") return 1;
	if (clean === "/404" || clean === "/404.html") return null;
	if (/^\/[1-9]\d*$/.test(clean)) {
		const num = Number.parseInt(clean.slice(1), 10);
		return Number.isFinite(num) && num >= 1 ? num : null;
	}
	return null;
}

/** 判断指定路径是否为首页（含正整数分页，显式排除 /0 与 /404） */
export function isHomeRoute(pathname: string): boolean {
	return parseHomePageNumber(pathname) !== null;
}

/** 判断指定路径是否纳入多主题壳层接管范围 */
export function isAdaptedThemeRoute(pathname: string): boolean {
	const clean = normalizeRoutePathname(pathname);
	if (isExemptRoute(clean)) return false;
	if (ENABLE_ALL_NON_EXEMPT_SUBPAGES) return true;
	return COMPILED_ADAPTED.some((rule) => matchRule(clean, rule));
}

/** 解析指定路径在多主题布局下的桌面空间模式 */
export function getLayoutModeForRoute(pathname: string): SiteLayoutMode {
	const clean = normalizeRoutePathname(pathname);
	for (const rule of COMPILED_LAYOUTS) {
		if (rule.layout && matchRule(clean, rule)) return rule.layout;
	}
	for (const rule of COMPILED_ADAPTED) {
		if (rule.layout && matchRule(clean, rule)) return rule.layout;
	}
	return "three-col";
}

function resolvePageKind(clean: string, isExempt: boolean): PageKind {
	if (isExempt) return "exempt";
	if (clean === "/404" || clean === "/404.html") return "not-found";
	if (parseHomePageNumber(clean) !== null) return "home";
	if (clean === "/chat" || clean.startsWith("/chat/")) return "chat";
	if (clean === "/posts" || clean.startsWith("/posts/")) return "post";
	if (clean === "/archive") return "archive";
	return "subpage";
}

function resolvePageRegions(
	isHome: boolean,
	isExempt: boolean,
	layout: SiteLayoutMode,
): PageRegionVisibility {
	if (isExempt) {
		return {
			hero: false,
			topbar: false,
			leftRail: false,
			rightRail: false,
			footer: false,
			floatingControls: false,
		};
	}
	if (layout === "workspace") {
		return {
			hero: false,
			topbar: true,
			leftRail: false,
			rightRail: false,
			footer: false,
			floatingControls: false,
		};
	}
	if (layout === "single") {
		return {
			hero: false,
			topbar: true,
			leftRail: false,
			rightRail: false,
			footer: true,
			floatingControls: true,
		};
	}
	return {
		hero: isHome,
		topbar: true,
		leftRail: layout === "three-col" || layout === "two-col-left",
		rightRail: layout === "three-col" || layout === "two-col-right",
		footer: true,
		floatingControls: true,
	};
}

/**
 * 统一页面描述解析器：
 * - 优先尊重目标页面显式声明的 `hint`（例如 404.astro 显式声明 `kind: "not-found"`，
 *   确保任意真实不存在 URL 如 `/non-existent/` 或 `/99999/` 均正确走 `not-found` + `single` 且不显示 Hero）；
 * - 路径规则仅在无显式覆盖时作预判；
 * - Astro SSR、首帧内联脚本、运行时主题引擎与 Swup 过渡消费同一份规则。
 */
export function resolvePageDescriptor(
	pathname: string,
	hint?: PageDescriptorHint,
): PageDescriptor {
	const clean = normalizeRoutePathname(pathname);
	const isExempt = hint?.kind === "exempt" ? true : isExemptRoute(clean);
	const isAdapted = !isExempt && isAdaptedThemeRoute(clean);

	if (hint?.kind === "not-found") {
		const layout: SiteLayoutMode = hint.layout ?? "single";
		return {
			pathname: clean,
			kind: "not-found",
			isHome: false,
			pageNumber: null,
			isExempt: false,
			isAdapted: true,
			layout,
			scrollOwner: "document",
			regions: resolvePageRegions(false, false, layout),
		};
	}

	const kind: PageKind = hint?.kind ?? resolvePageKind(clean, isExempt);
	const pageNumber = kind === "home" ? parseHomePageNumber(clean) : null;
	const isHome = kind === "home" && pageNumber !== null;
	const layout: SiteLayoutMode =
		hint?.layout ??
		(kind === "not-found"
			? "single"
			: kind === "chat"
				? "workspace"
				: getLayoutModeForRoute(clean));
	const scrollOwner: PageScrollOwner =
		layout === "workspace" ? "workspace" : "document";
	const regions = resolvePageRegions(isHome, isExempt, layout);

	return {
		pathname: clean,
		kind,
		isHome,
		pageNumber,
		isExempt,
		isAdapted,
		layout,
		scrollOwner,
		regions,
	};
}

const VALID_PAGE_KINDS = new Set<PageKind>([
	"home",
	"post",
	"archive",
	"chat",
	"not-found",
	"subpage",
	"exempt",
]);

const VALID_LAYOUT_MODES = new Set<SiteLayoutMode>([
	"three-col",
	"two-col-left",
	"two-col-right",
	"single",
	"workspace",
]);

/**
 * 从当前页面容器与根节点解析显式页面语义提示：
 * - 当存在主内容容器（#swup-container）时严格以容器声明为准（缺省即无显式覆盖），
 *   绝不回落读取 <html> 上前一个页面（如 404）残留的属性；
 * - 仅在无 #swup-container 的独立页面中读取根节点声明。
 */
export function extractDeclaredPageHint(
	containerAttrs: { kind?: string | null; layout?: string | null } | null,
	rootAttrs: { kind?: string | null; layout?: string | null } | null,
): PageDescriptorHint | undefined {
	const source = containerAttrs ?? rootAttrs;
	if (!source) return undefined;
	const rawKind = source.kind ?? "";
	const rawLayout = source.layout ?? "";
	const kind = VALID_PAGE_KINDS.has(rawKind as PageKind)
		? (rawKind as PageKind)
		: undefined;
	const layout = VALID_LAYOUT_MODES.has(rawLayout as SiteLayoutMode)
		? (rawLayout as SiteLayoutMode)
		: undefined;
	if (!kind && !layout) return undefined;
	return { kind, layout };
}

export function hasAdaptedSubpageRoutes(): boolean {
	if (ENABLE_ALL_NON_EXEMPT_SUBPAGES) return true;
	return CUSTOM_THEME_ROUTES.some(
		(rule) => rule.id !== "home" && rule.id !== "home-pagination",
	);
}

export interface SerializableRouteDescriptorConfig {
	enableAllSubpages: boolean;
	exemptRoutes: RouteRule[];
	adaptedRoutes: RouteRule[];
	layoutRoutes: RouteRule[];
}

export function getSerializableRouteDescriptorConfig(): SerializableRouteDescriptorConfig {
	return {
		enableAllSubpages: ENABLE_ALL_NON_EXEMPT_SUBPAGES,
		exemptRoutes: EXEMPT_THEME_ROUTES.map((r) => ({ ...r })),
		adaptedRoutes: CUSTOM_THEME_ROUTES.map((r) => ({ ...r })),
		layoutRoutes: ROUTE_LAYOUT_RULES.map((r) => ({ ...r })),
	};
}
