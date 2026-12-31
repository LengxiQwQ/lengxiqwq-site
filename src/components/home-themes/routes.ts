import {
	CUSTOM_THEME_ROUTES,
	ENABLE_ALL_NON_EXEMPT_SUBPAGES,
	EXEMPT_THEME_ROUTES,
	getLayoutModeForRoute,
	getSerializableRouteDescriptorConfig,
	hasAdaptedSubpageRoutes,
	isAdaptedThemeRoute,
	isExemptRoute,
	isHomeRoute,
	normalizeRoutePathname,
	ROUTE_LAYOUT_RULES,
	type RouteRule,
	resolvePageDescriptor,
	type SerializableRouteDescriptorConfig,
} from "@/core/pageDescriptor";
import type { PageDescriptor, SiteLayoutMode } from "@/themes/contracts";

/**
 * 向后兼容路由入口：所有判定与规则均统一委托给 `src/core/pageDescriptor.ts` 单一事实源。
 */
export type ThemeRouteRule = RouteRule;
export type SerializableThemeRouteConfig = SerializableRouteDescriptorConfig;

export type { PageDescriptor, SiteLayoutMode };
export {
	CUSTOM_THEME_ROUTES,
	ENABLE_ALL_NON_EXEMPT_SUBPAGES,
	EXEMPT_THEME_ROUTES,
	ROUTE_LAYOUT_RULES,
	resolvePageDescriptor,
};

export const normalizeThemePathname: (input: string) => string =
	normalizeRoutePathname;
export const isExemptThemeRoute: (pathname: string) => boolean = isExemptRoute;
export const isHomeThemeRoute: (pathname: string) => boolean = isHomeRoute;
export const isCustomThemeRoute: (pathname: string) => boolean =
	isAdaptedThemeRoute;
export const getThemeLayoutForRoute: (pathname: string) => SiteLayoutMode =
	getLayoutModeForRoute;
export const hasAdaptedSubpages: () => boolean = hasAdaptedSubpageRoutes;
export const getSerializableThemeRouteConfig: () => SerializableThemeRouteConfig =
	getSerializableRouteDescriptorConfig;

/** 兼容旧导出名 */
export function getSerializableThemeRoutes(): ThemeRouteRule[] {
	return CUSTOM_THEME_ROUTES.map((rule) => ({ ...rule }));
}
