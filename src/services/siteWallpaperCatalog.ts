import { backgroundWallpaper } from "@/config";
import type { SiteWallpaperAsset } from "@/themes/contracts";
import { resolveSiteWallpaperCatalog } from "@/themes/wallpaperCatalog";

/**
 * SSR / Astro 构建侧统一壁纸目录提供器：
 * - 将内容仓同步配置（如 `backgroundWallpaper.wallpaperHuePresets` 及未来资产覆写）
 *   单点注入 `resolveSiteWallpaperCatalog`；
 * - 供 `Layout.astro`、`HomeThemeInit.astro` 共同消费，并经 `Layout.astro` 序列化至运行表供全站客户端复用。
 */
export function getConfiguredSiteWallpaperAssets(): readonly SiteWallpaperAsset[] {
	return resolveSiteWallpaperCatalog({
		wallpaperHuePresets: backgroundWallpaper.wallpaperHuePresets,
	});
}
