import type { SiteWallpaperAsset } from "./contracts";

/**
 * 站点主壁纸资源提供层（将个人媒体资产清单与主仓主题声明代码解耦）：
 * - 个人实际壁纸文件（`public/wallpapers/*`）归属相邻私有内容仓 `../lengxiqwq-site-content/public/wallpapers/`，
 *   主仓不跟踪二进制壁纸图片，资源缺失时自动回退至同源 `fallbackColor` / `darkFallbackColor`；
 * - 主题与站点主壁纸采用灵活多对多（M:N）关系；当前 5 套公开主题各配 1 张为暂定初始配图，
 *   后续站长可直接在本文件或内容仓配置覆写，绝不锁死 1 对 1。
 */
export const PROVISIONAL_SITE_WALLPAPER_ASSETS: readonly SiteWallpaperAsset[] =
	[
		{
			id: "sakura-slope",
			label: "樱花坡道",
			desktopSrc: "/wallpapers/backup/clannad-nagisa.webp",
			mobileSrc: "/wallpapers/mobile/uehara-sei-lily-girl.webp",
			position: "center 30%",
			dot: "#F2A8BD",
			fallbackColor: "#F6EFE4",
			darkFallbackColor: "#1A1620",
			defaultHue: 340,
		},
		{
			id: "macaron-room",
			label: "甜点茶室",
			desktopSrc: "/wallpapers/desktop/inugami-korone.webp",
			mobileSrc: "/wallpapers/mobile/yanno-chan.webp",
			position: "center 38%",
			dot: "#F6BDD0",
			fallbackColor: "#FAF2F1",
			darkFallbackColor: "#1C1622",
			defaultHue: 360,
		},
		{
			id: "ocean-sky",
			label: "晴空汽水",
			desktopSrc: "/wallpapers/desktop/wallpaper-25a421.webp",
			mobileSrc: "/wallpapers/mobile/miku-desk.webp",
			position: "center 35%",
			dot: "#72BCE8",
			fallbackColor: "#EFF7FC",
			darkFallbackColor: "#111B26",
			defaultHue: 202,
		},
		{
			id: "cyber-encore",
			label: "霓虹魅影",
			desktopSrc: "/wallpapers/desktop/wuthering-waves-encore.webp",
			mobileSrc: "/wallpapers/mobile/hydrangea-girl.webp",
			position: "center 28%",
			dot: "#E368A8",
			fallbackColor: "#F3F1FC",
			darkFallbackColor: "#131024",
			defaultHue: 330,
		},
		{
			id: "firefly-breeze",
			label: "清风流萤",
			desktopSrc: "/wallpapers/desktop/wallhaven-7jx92e.webp",
			mobileSrc: "/wallpapers/mobile/miku-heart.webp",
			position: "center",
			dot: "#7FC8AE",
			fallbackColor: "#F4F6FA",
			darkFallbackColor: "#16181F",
			defaultHue: 125,
		},
		// 其余备用壁纸资产（随时可加入任意主题的 wallpaperIds 列表复用；旧 Hero 别名归属其真实对应原图）
		{
			id: "miku-garden-porch",
			label: "绿植门廊",
			desktopSrc: "/wallpapers/backup/miku-garden-porch.webp",
			mobileSrc: "/wallpapers/mobile/miku-desk.webp",
			position: "center 35%",
			dot: "#7FC8AE",
			fallbackColor: "#EFF7FC",
			darkFallbackColor: "#111B26",
			legacyIds: ["miku-porch"],
			defaultHue: 165,
		},
		{
			id: "miku-love-letter",
			label: "夕阳信笺",
			desktopSrc: "/wallpapers/backup/miku-love-letter.webp",
			mobileSrc: "/wallpapers/mobile/yanno-chan.webp",
			position: "center 28%",
			dot: "#F0C57D",
			fallbackColor: "#F6EFE4",
			darkFallbackColor: "#1A1620",
			legacyIds: ["love-letter"],
			defaultHue: 45,
		},
		{
			id: "bocchi-cream-studio",
			label: "奶油画室",
			desktopSrc: "/wallpapers/chat/center/center-bocchi-kita.webp",
			mobileSrc: "/wallpapers/mobile/uehara-sei-lily-girl.webp",
			position: "center 25%",
			dot: "#F3CCA2",
			fallbackColor: "#FAF2F1",
			darkFallbackColor: "#1C1622",
			legacyIds: ["bocchi-studio"],
			defaultHue: 35,
		},
		{
			id: "klee-nahida-dining",
			label: "林间茶歇",
			desktopSrc: "/wallpapers/desktop/genshin-klee-nahida-dining.webp",
			mobileSrc: "/wallpapers/mobile/yanno-chan.webp",
			position: "center",
			dot: "#EBC36F",
			fallbackColor: "#F4F6FA",
			darkFallbackColor: "#16181F",
			defaultHue: 45,
		},
		{
			id: "qiqi-klee-warm",
			label: "暖阳午后",
			desktopSrc: "/wallpapers/desktop/genshin-qiqi-klee.webp",
			mobileSrc: "/wallpapers/mobile/uehara-sei-lily-girl.webp",
			position: "center",
			dot: "#F0B67F",
			fallbackColor: "#F4F6FA",
			darkFallbackColor: "#16181F",
			defaultHue: 40,
		},
	] as const;

export type SiteWallpaperAssetOverride = Partial<
	Omit<SiteWallpaperAsset, "id">
>;

export interface SiteWallpaperCatalogOverrides {
	wallpaperHuePresets?: Record<string, number>;
	assetOverrides?: Readonly<Record<string, SiteWallpaperAssetOverride>>;
	extraAssets?: readonly SiteWallpaperAsset[];
}

/**
 * 合并主仓安全模板默认与内容仓配置覆写（例如同步自内容仓的 `wallpaperHuePresets` 或个人资产覆盖）：
 * 不修改原始常量数组，返回纯净的只读壁纸资产列表；运行时强制锁定 `id` 不可被覆写，并对扩展资产执行 `.trim()` 去空与去重。
 */
export function resolveSiteWallpaperCatalog(
	overrides?: SiteWallpaperCatalogOverrides,
): readonly SiteWallpaperAsset[] {
	if (
		!overrides?.wallpaperHuePresets &&
		!overrides?.assetOverrides &&
		!overrides?.extraAssets?.length
	) {
		return PROVISIONAL_SITE_WALLPAPER_ASSETS;
	}
	const huePresets = overrides.wallpaperHuePresets ?? {};
	const normalizedOverrides = new Map<string, SiteWallpaperAssetOverride>();
	if (overrides.assetOverrides) {
		for (const [rawId, patch] of Object.entries(overrides.assetOverrides)) {
			const cleanId = rawId.trim();
			if (
				!cleanId ||
				!patch ||
				typeof patch !== "object" ||
				Array.isArray(patch)
			) {
				continue;
			}
			if (!normalizedOverrides.has(cleanId)) {
				normalizedOverrides.set(cleanId, patch);
			}
		}
	}

	function normalizeLegacyIds(raw: unknown): string[] | undefined {
		if (!Array.isArray(raw)) return undefined;
		return Array.from(
			new Set(
				raw
					.filter((item): item is string => typeof item === "string")
					.map((item) => item.trim())
					.filter(Boolean),
			),
		);
	}

	const applyOverride = (
		asset: SiteWallpaperAsset,
		normalizedId: string,
	): SiteWallpaperAsset => {
		const patch = normalizedOverrides.get(normalizedId);
		const normalizedAssetLegacyIds = normalizeLegacyIds(asset.legacyIds);
		let normalizedPatch: SiteWallpaperAssetOverride | undefined;
		if (patch) {
			const { legacyIds: rawPatchLegacyIds, ...restPatch } = patch;
			const cleanedPatchLegacyIds = normalizeLegacyIds(rawPatchLegacyIds);
			normalizedPatch = {
				...restPatch,
				...(typeof restPatch.desktopSrc === "string"
					? { desktopSrc: restPatch.desktopSrc.trim() }
					: {}),
				...(typeof restPatch.mobileSrc === "string"
					? { mobileSrc: restPatch.mobileSrc.trim() }
					: {}),
				...(cleanedPatchLegacyIds !== undefined
					? { legacyIds: cleanedPatchLegacyIds }
					: {}),
			};
		}
		const baseAsset: SiteWallpaperAsset =
			normalizedAssetLegacyIds !== undefined
				? { ...asset, legacyIds: normalizedAssetLegacyIds }
				: asset;
		const merged: SiteWallpaperAsset = normalizedPatch
			? { ...baseAsset, ...normalizedPatch, id: normalizedId }
			: { ...baseAsset, id: normalizedId };
		const desktopSrc =
			typeof merged.desktopSrc === "string" && merged.desktopSrc.trim()
				? merged.desktopSrc.trim()
				: typeof asset.desktopSrc === "string"
					? asset.desktopSrc
					: "";
		const mobileSrc =
			typeof merged.mobileSrc === "string" && merged.mobileSrc.trim()
				? merged.mobileSrc.trim()
				: typeof asset.mobileSrc === "string" && asset.mobileSrc.trim()
					? asset.mobileSrc.trim()
					: desktopSrc;
		const filename = (desktopSrc || "").split("/").pop() ?? "";
		const stem = filename.replace(/\.[^.]+$/, "");
		const presetHue =
			huePresets[desktopSrc] ?? huePresets[filename] ?? huePresets[stem];
		if (typeof presetHue === "number" && Number.isFinite(presetHue)) {
			return {
				...merged,
				desktopSrc,
				mobileSrc,
				id: normalizedId,
				defaultHue: presetHue,
			};
		}
		return desktopSrc === merged.desktopSrc && mobileSrc === merged.mobileSrc
			? merged
			: { ...merged, desktopSrc, mobileSrc, id: normalizedId };
	};

	const result: SiteWallpaperAsset[] = PROVISIONAL_SITE_WALLPAPER_ASSETS.map(
		(asset) => applyOverride(asset, asset.id),
	);
	const seenIds = new Set<string>(result.map((item) => item.id));

	if (overrides.extraAssets?.length) {
		for (const extra of overrides.extraAssets) {
			if (!extra || typeof extra.id !== "string") continue;
			const cleanId = extra.id.trim();
			if (!cleanId || seenIds.has(cleanId)) continue;
			seenIds.add(cleanId);
			result.push(applyOverride(extra, cleanId));
		}
	}

	return result;
}

interface RuntimeWallpaperConfigGlobal {
	assets?: Record<
		string,
		{
			desktopSrc?: string;
			mobileSrc?: string;
			position?: string;
			fallbackColor?: string;
			darkFallbackColor?: string;
			defaultHue?: number;
			label?: string;
			dot?: string;
			legacyIds?: readonly string[];
		}
	>;
}

let cachedRuntimeConfigRef: unknown = null;
let cachedRuntimeAssets: readonly SiteWallpaperAsset[] | null = null;

/**
 * 运行时统一获取已合并内容仓覆写后的站点主壁纸资产目录：
 * - 在浏览器端自动复用 `Layout.astro` SSR 通过 `resolveSiteWallpaperCatalog` 注入的唯一运行表，
 *   确保首帧、流萤壁纸区、选图动作、状态恢复与 Hero 组件 100% 消费同一资产目录；
 * - 在纯 Node 单测或无运行表环境下安全退回模板默认清单（零 `@/config` 反向耦合）。
 */
export function getRuntimeSiteWallpaperAssets(): readonly SiteWallpaperAsset[] {
	if (typeof window === "undefined") {
		return PROVISIONAL_SITE_WALLPAPER_ASSETS;
	}
	const runtimeCfg = (
		window as Window & {
			__lengxiWallpaperRuntimeConfig?: RuntimeWallpaperConfigGlobal;
		}
	).__lengxiWallpaperRuntimeConfig;
	if (!runtimeCfg?.assets || typeof runtimeCfg.assets !== "object") {
		return PROVISIONAL_SITE_WALLPAPER_ASSETS;
	}
	if (cachedRuntimeConfigRef === runtimeCfg && cachedRuntimeAssets) {
		return cachedRuntimeAssets;
	}
	const baseIds = new Set(PROVISIONAL_SITE_WALLPAPER_ASSETS.map((a) => a.id));
	const assetOverrides: Record<string, SiteWallpaperAssetOverride> = {};
	const extraAssets: SiteWallpaperAsset[] = [];
	const seenExtraIds = new Set<string>();

	for (const [rawId, entry] of Object.entries(runtimeCfg.assets)) {
		const id = rawId.trim();
		if (!id || !entry || typeof entry !== "object" || Array.isArray(entry)) {
			continue;
		}
		const trimmedDesktopSrc =
			typeof entry.desktopSrc === "string" ? entry.desktopSrc.trim() : "";
		const cleanedLegacyIds = Array.isArray(entry.legacyIds)
			? Array.from(
					new Set(
						entry.legacyIds
							.filter((item): item is string => typeof item === "string")
							.map((item) => item.trim())
							.filter(Boolean),
					),
				)
			: undefined;
		if (baseIds.has(id)) {
			if (assetOverrides[id]) continue;
			const patch: SiteWallpaperAssetOverride = {};
			if (trimmedDesktopSrc) {
				patch.desktopSrc = trimmedDesktopSrc;
			}
			if (typeof entry.mobileSrc === "string" && entry.mobileSrc.trim()) {
				patch.mobileSrc = entry.mobileSrc.trim();
			}
			if (typeof entry.position === "string" && entry.position) {
				patch.position = entry.position;
			}
			if (typeof entry.fallbackColor === "string" && entry.fallbackColor) {
				patch.fallbackColor = entry.fallbackColor;
			}
			if (
				typeof entry.darkFallbackColor === "string" &&
				entry.darkFallbackColor
			) {
				patch.darkFallbackColor = entry.darkFallbackColor;
			}
			if (
				typeof entry.defaultHue === "number" &&
				Number.isFinite(entry.defaultHue)
			) {
				patch.defaultHue = entry.defaultHue;
			}
			if (typeof entry.label === "string" && entry.label) {
				patch.label = entry.label;
			}
			if (typeof entry.dot === "string" && entry.dot) {
				patch.dot = entry.dot;
			}
			if (cleanedLegacyIds !== undefined) {
				patch.legacyIds = cleanedLegacyIds;
			}
			if (Object.keys(patch).length > 0) {
				assetOverrides[id] = patch;
			}
		} else if (!seenExtraIds.has(id) && trimmedDesktopSrc) {
			seenExtraIds.add(id);
			const trimmedMobileSrc =
				typeof entry.mobileSrc === "string" ? entry.mobileSrc.trim() : "";
			extraAssets.push({
				id,
				label: entry.label || id,
				desktopSrc: trimmedDesktopSrc,
				mobileSrc: trimmedMobileSrc || trimmedDesktopSrc,
				position: entry.position || "center",
				dot: entry.dot || "#888888",
				fallbackColor: entry.fallbackColor || "#F4F6FA",
				darkFallbackColor:
					entry.darkFallbackColor || entry.fallbackColor || "#16181F",
				defaultHue:
					typeof entry.defaultHue === "number" &&
					Number.isFinite(entry.defaultHue)
						? entry.defaultHue
						: undefined,
				...(cleanedLegacyIds !== undefined
					? { legacyIds: cleanedLegacyIds }
					: {}),
			});
		}
	}

	cachedRuntimeConfigRef = runtimeCfg;
	cachedRuntimeAssets = resolveSiteWallpaperCatalog({
		assetOverrides,
		extraAssets,
	});
	return cachedRuntimeAssets;
}
