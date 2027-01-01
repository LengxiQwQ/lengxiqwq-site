import { backgroundWallpaper } from "@/config";
import type { SiteWallpaperAsset } from "@/themes/contracts";
import {
	resolveSiteWallpaperCatalog,
	type SiteWallpaperCatalogOverrides,
} from "@/themes/wallpaperCatalog";

export interface SiteWallpaperConfigSource {
	wallpaperHuePresets?: Record<string, number>;
	assetOverrides?: SiteWallpaperCatalogOverrides["assetOverrides"];
	extraAssets?: SiteWallpaperCatalogOverrides["extraAssets"];
}

/**
 * 从站点壁纸配置对象安全提取可选覆写（`wallpaperHuePresets`、`assetOverrides`、`extraAssets`），
 * 并透传至 `resolveSiteWallpaperCatalog` 统一合并生成壁纸资产目录。
 */
export function resolveConfiguredSiteWallpaperAssets(
	source: SiteWallpaperConfigSource | null | undefined,
): readonly SiteWallpaperAsset[] {
	if (!source) {
		return resolveSiteWallpaperCatalog();
	}
	const assetOverrides =
		source.assetOverrides &&
		typeof source.assetOverrides === "object" &&
		!Array.isArray(source.assetOverrides)
			? source.assetOverrides
			: undefined;
	const extraAssets = Array.isArray(source.extraAssets)
		? source.extraAssets
		: undefined;
	return resolveSiteWallpaperCatalog({
		wallpaperHuePresets: source.wallpaperHuePresets,
		assetOverrides,
		extraAssets,
	});
}

/**
 * SSR / Astro 构建侧统一壁纸目录提供器：
 * - 将内容仓同步配置（`wallpaperHuePresets`、`assetOverrides`、`extraAssets`）
 *   单点注入 `resolveSiteWallpaperCatalog`；
 * - 供 `Layout.astro`、`HomeThemeInit.astro` 共同消费，并经 `Layout.astro` 序列化至运行表供全站客户端复用。
 */
export function getConfiguredSiteWallpaperAssets(): readonly SiteWallpaperAsset[] {
	return resolveConfiguredSiteWallpaperAssets(
		backgroundWallpaper as SiteWallpaperConfigSource,
	);
}
