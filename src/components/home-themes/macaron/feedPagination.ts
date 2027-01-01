export const MACARON_FEED_PAGE_SIZE = 6;

export interface ClassicRoutePageMappingParams {
	classicRoutePage: number;
	classicPageSize: number;
	customPageSize: number;
	totalPosts: number;
}

/**
 * 解析经典静态分页（如 Astro paginate）使用的每页文章数。
 * 无效或非正数值时安全回退至 fallbackPageSize（默认 8）。
 */
export function resolveClassicPageSize(
	configuredPostsPerPage?: number,
	fallbackPageSize = 8,
): number {
	if (
		typeof configuredPostsPerPage === "number" &&
		Number.isFinite(configuredPostsPerPage) &&
		configuredPostsPerPage >= 1
	) {
		return Math.floor(configuredPostsPerPage);
	}
	if (
		typeof fallbackPageSize === "number" &&
		Number.isFinite(fallbackPageSize) &&
		fallbackPageSize >= 1
	) {
		return Math.floor(fallbackPageSize);
	}
	return 8;
}

/**
 * 容量感知分页换算：将经典静态分页路由页码（如 /2/、/3/）换算至目标自定义分页容量下的 1-based 页码。
 * 按经典该页首篇文章的 0-based 索引落点计算，避免不同页容量（例如 10 篇/页 vs 6 篇/页）被硬等价导致内容漂移。
 */
export function mapClassicRoutePageToCustomPage(
	params: ClassicRoutePageMappingParams,
): number {
	const { classicRoutePage, classicPageSize, customPageSize, totalPosts } =
		params;
	const safeTotal =
		typeof totalPosts === "number" && Number.isFinite(totalPosts)
			? Math.floor(totalPosts)
			: 0;
	if (safeTotal <= 0) return 1;

	const safeCustomSize =
		typeof customPageSize === "number" &&
		Number.isFinite(customPageSize) &&
		customPageSize >= 1
			? Math.floor(customPageSize)
			: MACARON_FEED_PAGE_SIZE;
	const maxPages = Math.max(1, Math.ceil(safeTotal / safeCustomSize));

	const safeRoutePage =
		typeof classicRoutePage === "number" && Number.isFinite(classicRoutePage)
			? Math.floor(classicRoutePage)
			: 1;
	if (safeRoutePage <= 1) return 1;

	const safeClassicSize = resolveClassicPageSize(classicPageSize);
	const startIndex = (safeRoutePage - 1) * safeClassicSize;
	if (startIndex >= safeTotal) {
		return maxPages;
	}
	return Math.max(
		1,
		Math.min(maxPages, Math.floor(startIndex / safeCustomSize) + 1),
	);
}
