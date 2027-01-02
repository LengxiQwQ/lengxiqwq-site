import type {
	SiteWallpaperAsset,
	ThemeDeclaration,
	ThemeId,
	WallpaperDevice,
} from "@/themes/contracts";
import {
	getWallpapersForTheme,
	resolveWallpaperForTheme,
} from "@/themes/wallpaperBinding";

export interface EffectiveSiteWallpaper {
	themeId: ThemeId;
	wallpaperId: string | null;
	src: string | null;
	position: string;
	fallbackColor: string;
	darkFallbackColor: string;
	defaultHue?: number;
	status: "resolved" | "fallback-color";
	allowedWallpaperIds: readonly string[];
	allowedSrcs: readonly string[];
}

export interface SerializableWallpaperRuntimeConfig {
	mapKey: string;
	themes: Record<
		string,
		{
			defaultWallpaperId: string;
			wallpaperIds: string[];
			surfaceLight: string;
			surfaceDark: string;
		}
	>;
	assets: Record<
		string,
		{
			desktopSrc: string;
			mobileSrc: string;
			position: string;
			fallbackColor: string;
			darkFallbackColor: string;
			defaultHue?: number;
			label?: string;
			dot?: string;
			legacyIds?: readonly string[];
		}
	>;
}

/**
 * 站点主壁纸唯一纯决策函数（供 Hero、Layout 首帧、流萤多图/单图与选图动作共用）：
 * - 输入主题 ID、设备裁切、目录、资产表、主题偏好映射与已失效资产集合；
 * - 确定性返回目标壁纸、允许轮播集合（`allowedWallpaperIds` / `allowedSrcs`）与失效安全底色。
 */
export function resolveEffectiveSiteWallpaper(input: {
	themeId: ThemeId;
	device: WallpaperDevice;
	catalog: readonly ThemeDeclaration[];
	assets: readonly SiteWallpaperAsset[];
	preferredMap?: Readonly<Record<string, string>>;
	failedAssetIds?: ReadonlySet<string>;
}): EffectiveSiteWallpaper {
	const { themeId, device, catalog, assets, preferredMap, failedAssetIds } =
		input;

	const preferredId = preferredMap?.[themeId] ?? null;
	const resolved = resolveWallpaperForTheme(
		themeId,
		device,
		catalog,
		assets,
		preferredId,
		failedAssetIds,
	);
	const allowedAssets = getWallpapersForTheme(themeId, catalog, assets);
	const allowedWallpaperIds = allowedAssets.map((a) => a.id);
	const allowedSrcs = allowedAssets
		.map((a) =>
			device === "mobile" ? a.mobileSrc || a.desktopSrc : a.desktopSrc,
		)
		.filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx);

	const matchedAsset = resolved.wallpaperId
		? assets.find((a) => a.id === resolved.wallpaperId)
		: undefined;

	return {
		themeId,
		wallpaperId: resolved.wallpaperId ?? null,
		src: resolved.src,
		position: resolved.position,
		fallbackColor: resolved.fallbackColor,
		darkFallbackColor: resolved.darkFallbackColor,
		defaultHue: matchedAsset?.defaultHue,
		status: resolved.status,
		allowedWallpaperIds,
		allowedSrcs,
	};
}

/**
 * 生成可序列化站点壁纸运行表（供 Layout.astro 挂载唯一浏览器内联决策器，
 * 消除 Layout / WallpaperSection 多图 / WallpaperSection 单图三处重复实现）。
 */
export function buildSerializableWallpaperRuntimeConfig(
	catalog: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
	mapKey: string,
): SerializableWallpaperRuntimeConfig {
	const themes: SerializableWallpaperRuntimeConfig["themes"] = {};
	for (const t of catalog) {
		themes[t.id] = {
			defaultWallpaperId: t.wallpapers.defaultWallpaperId,
			wallpaperIds: [...t.wallpapers.wallpaperIds],
			surfaceLight: t.surfaceLight,
			surfaceDark: t.surfaceDark,
		};
	}
	const assetMap: SerializableWallpaperRuntimeConfig["assets"] = {};
	for (const a of assets) {
		const hasExplicitLegacyIds = Array.isArray(a.legacyIds);
		const cleanedLegacyIds = hasExplicitLegacyIds
			? Array.from(
					new Set(
						(a.legacyIds as readonly unknown[])
							.filter((item): item is string => typeof item === "string")
							.map((item) => item.trim())
							.filter(Boolean),
					),
				)
			: undefined;
		assetMap[a.id] = {
			desktopSrc: a.desktopSrc,
			mobileSrc: a.mobileSrc || a.desktopSrc,
			position: a.position || "center",
			fallbackColor: a.fallbackColor,
			darkFallbackColor: a.darkFallbackColor || a.fallbackColor,
			defaultHue: a.defaultHue,
			label: a.label,
			dot: a.dot,
			...(hasExplicitLegacyIds ? { legacyIds: cleanedLegacyIds } : {}),
		};
	}
	return {
		mapKey,
		themes,
		assets: assetMap,
	};
}
