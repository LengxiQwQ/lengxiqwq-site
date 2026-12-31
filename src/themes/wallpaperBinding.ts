import type {
	SiteWallpaperAsset,
	ThemeDeclaration,
	ThemeId,
	WallpaperDevice,
} from "./contracts";

/**
 * 历史手账 Hero 5 张旧壁纸键（均属于原手账 Hero 内切换项，不代表跨主题意图，
 * 绝不可在刷新时将未切换主题的手账访客静默迁出至其他主题）。
 */
export const LEGACY_HERO_WALLPAPER_DEFAULT_IDS: readonly string[] = [
	"sakura-slope",
	"miku-porch",
	"love-letter",
	"macaron-room",
	"bocchi-studio",
] as const;

export type WallpaperBindingIssueCode =
	| "duplicate-wallpaper-id"
	| "empty-theme-wallpapers"
	| "invalid-default-wallpaper"
	| "missing-wallpaper-asset"
	| "invalid-wallpaper-src"
	| "duplicate-legacy-wallpaper-id";

export interface WallpaperBindingIssue {
	code: WallpaperBindingIssueCode;
	severity: "error" | "warning";
	themeId?: ThemeId;
	wallpaperId?: string;
	message: string;
}

export interface WallpaperBindingValidationResult {
	valid: boolean;
	issues: WallpaperBindingIssue[];
	assetById: Map<string, SiteWallpaperAsset>;
	/** 主题 -> 该主题可用的有效壁纸资产列表（保留声明顺序） */
	themeToWallpapers: Map<ThemeId, SiteWallpaperAsset[]>;
	/** 主题 -> 该主题默认壁纸资产 */
	themeToDefaultWallpaper: Map<ThemeId, SiteWallpaperAsset>;
	/** 壁纸 ID -> 引用该壁纸的所有主题（M:N 支持） */
	wallpaperToThemes: Map<string, ThemeId[]>;
	/** 旧壁纸别名 -> 对应唯一壁纸 ID（排除重复冲突旧别名） */
	legacyIdToWallpaperId: Map<string, string>;
	ambiguousLegacyIds: Set<string>;
}

export interface ResolvedThemeWallpaper {
	themeId: ThemeId;
	status: "resolved" | "fallback-color";
	wallpaperId?: string;
	label?: string;
	src: string | null;
	device: WallpaperDevice;
	usedDeviceFallback: boolean;
	position: string;
	fallbackColor: string;
	darkFallbackColor: string;
	reason?: string;
}

export type WallpaperSelectionAction =
	| {
			action: "switch-wallpaper-in-theme";
			themeId: ThemeId;
			wallpaperId: string;
	  }
	| {
			action: "switch-theme-and-wallpaper";
			themeId: ThemeId;
			wallpaperId: string;
	  }
	| {
			action: "ambiguous-theme-choice";
			candidateThemeIds: ThemeId[];
			wallpaperId: string;
	  }
	| {
			action: "invalid";
			wallpaperId: string;
			reason: string;
	  };

function isValidImagePath(src: string | undefined): boolean {
	if (typeof src !== "string") return false;
	const trimmed = src.trim();
	if (!trimmed) return false;
	return (
		trimmed.startsWith("/") ||
		trimmed.startsWith("https://") ||
		trimmed.startsWith("http://")
	);
}

/**
 * 校验灵活多对多（M:N）的主题与站点壁纸声明：
 * - 允许单主题配置 1 张或多张壁纸，也允许不同主题复用同一壁纸；
 * - 重复 asset.id 与非法 desktopSrc 资产一律阻断进入有效映射；
 * - 每个主题至少配置 1 张有效壁纸，且 defaultWallpaperId 必须在 wallpaperIds 内且资产有效；
 * - 同一 legacyId 若被不同资产重复声明，标记为歧义并禁止误迁移。
 */
export function validateWallpaperBindings(
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
): WallpaperBindingValidationResult {
	const issues: WallpaperBindingIssue[] = [];
	const assetById = new Map<string, SiteWallpaperAsset>();
	const duplicateAssetIds = new Set<string>();
	const themeToWallpapers = new Map<ThemeId, SiteWallpaperAsset[]>();
	const themeToDefaultWallpaper = new Map<ThemeId, SiteWallpaperAsset>();
	const wallpaperToThemes = new Map<string, ThemeId[]>();
	const legacyIdToWallpaperId = new Map<string, string>();
	const ambiguousLegacyIds = new Set<string>();

	for (const asset of assets) {
		const id = asset.id.trim();
		if (!id) {
			issues.push({
				code: "invalid-wallpaper-src",
				severity: "error",
				wallpaperId: asset.id,
				message: "Wallpaper asset id must not be empty.",
			});
			continue;
		}
		if (duplicateAssetIds.has(id) || assetById.has(id)) {
			duplicateAssetIds.add(id);
			assetById.delete(id);
			issues.push({
				code: "duplicate-wallpaper-id",
				severity: "error",
				wallpaperId: id,
				message: `Duplicate site wallpaper asset id "${id}".`,
			});
			continue;
		}
		if (!isValidImagePath(asset.desktopSrc)) {
			issues.push({
				code: "invalid-wallpaper-src",
				severity: "error",
				wallpaperId: id,
				message: `Wallpaper asset "${id}" has invalid desktopSrc "${asset.desktopSrc}".`,
			});
			continue;
		}
		if (asset.mobileSrc !== undefined && !isValidImagePath(asset.mobileSrc)) {
			issues.push({
				code: "invalid-wallpaper-src",
				severity: "error",
				wallpaperId: id,
				message: `Wallpaper asset "${id}" has invalid mobileSrc "${asset.mobileSrc}".`,
			});
		}
		assetById.set(id, asset);
	}

	// 建立旧壁纸 ID 到规范资产 ID 的唯一映射（跳过因重复/非法被剔除的资产）
	for (const asset of assetById.values()) {
		if (!asset.legacyIds) continue;
		for (const rawLegacy of asset.legacyIds) {
			const legacyId = rawLegacy.trim();
			if (!legacyId) continue;
			if (
				legacyIdToWallpaperId.has(legacyId) &&
				legacyIdToWallpaperId.get(legacyId) !== asset.id
			) {
				ambiguousLegacyIds.add(legacyId);
				legacyIdToWallpaperId.delete(legacyId);
				issues.push({
					code: "duplicate-legacy-wallpaper-id",
					severity: "error",
					wallpaperId: legacyId,
					message: `Legacy wallpaper id "${legacyId}" maps to multiple wallpaper assets.`,
				});
			} else if (!ambiguousLegacyIds.has(legacyId)) {
				legacyIdToWallpaperId.set(legacyId, asset.id);
			}
		}
	}

	for (const theme of themes) {
		const rawIds = theme.wallpapers?.wallpaperIds ?? [];
		const uniqueIds = Array.from(
			new Set(rawIds.map((item) => item.trim()).filter(Boolean)),
		);

		if (uniqueIds.length === 0) {
			issues.push({
				code: "empty-theme-wallpapers",
				severity: "error",
				themeId: theme.id,
				message: `Theme "${theme.id}" must declare at least one wallpaperId.`,
			});
			continue;
		}

		const defaultId = theme.wallpapers.defaultWallpaperId.trim();
		if (!uniqueIds.includes(defaultId)) {
			issues.push({
				code: "invalid-default-wallpaper",
				severity: "error",
				themeId: theme.id,
				wallpaperId: defaultId,
				message: `Theme "${theme.id}" defaultWallpaperId "${defaultId}" is not in its wallpaperIds list.`,
			});
		}

		const resolvedList: SiteWallpaperAsset[] = [];
		for (const wpId of uniqueIds) {
			const asset = assetById.get(wpId);
			if (!asset) {
				issues.push({
					code: "missing-wallpaper-asset",
					severity: "error",
					themeId: theme.id,
					wallpaperId: wpId,
					message: `Theme "${theme.id}" references missing or invalid wallpaper asset "${wpId}".`,
				});
				continue;
			}
			resolvedList.push(asset);
			const list = wallpaperToThemes.get(wpId) ?? [];
			if (!list.includes(theme.id)) {
				list.push(theme.id);
				wallpaperToThemes.set(wpId, list);
			}
		}

		if (resolvedList.length > 0) {
			themeToWallpapers.set(theme.id, resolvedList);
			const defaultAsset =
				resolvedList.find((item) => item.id === defaultId) ?? resolvedList[0];
			themeToDefaultWallpaper.set(theme.id, defaultAsset);
		}
	}

	const valid = !issues.some((item) => item.severity === "error");
	return {
		valid,
		issues,
		assetById,
		themeToWallpapers,
		themeToDefaultWallpaper,
		wallpaperToThemes,
		legacyIdToWallpaperId,
		ambiguousLegacyIds,
	};
}

/** 将壁纸 ID 或旧别名解析为规范壁纸 ID（正式资产 ID 优先于 legacyId） */
export function resolveCanonicalWallpaperId(
	wallpaperId: string | null | undefined,
	validation: WallpaperBindingValidationResult,
): string | null {
	if (!wallpaperId) return null;
	const clean = wallpaperId.trim();
	if (!clean) return null;
	if (validation.assetById.has(clean)) return clean;
	if (!validation.ambiguousLegacyIds.has(clean)) {
		return validation.legacyIdToWallpaperId.get(clean) ?? null;
	}
	return null;
}

/** 获取指定主题允许切换的站点壁纸列表 */
export function getWallpapersForTheme(
	themeId: ThemeId,
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
): SiteWallpaperAsset[] {
	const validation = validateWallpaperBindings(themes, assets);
	return validation.themeToWallpapers.get(themeId) ?? [];
}

/** 查询引用了指定壁纸（或其旧别名）的所有主题列表（支持 1 对多与多对多） */
export function resolveThemesForWallpaper(
	wallpaperId: string | null | undefined,
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
): ThemeId[] {
	const validation = validateWallpaperBindings(themes, assets);
	const canonicalId = resolveCanonicalWallpaperId(wallpaperId, validation);
	if (!canonicalId) return [];
	return [...(validation.wallpaperToThemes.get(canonicalId) ?? [])];
}

/**
 * 唯一反查：当且仅当指定壁纸只属于唯一 1 个主题时返回该主题 ID；
 * 若属于多个主题或无效则返回 null（不臆测）。
 */
export function resolveUniqueThemeByWallpaperId(
	wallpaperId: string | null | undefined,
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
): ThemeId | null {
	const matched = resolveThemesForWallpaper(wallpaperId, themes, assets);
	return matched.length === 1 ? matched[0] : null;
}

/**
 * 解析用户在某个壁纸入口点击选图时的标准动作：
 * 1. 若目标壁纸就在当前主题的可选列表内 → 原地切换当前主题下的壁纸（不乱切主题）；
 * 2. 若目标壁纸不在当前主题内、且唯一归属单个主题 → 切换至该主题并应用该壁纸；
 * 3. 若目标壁纸被多个其他主题共享 → 返回候选主题集合由调用方明确决定；
 * 4. 若资产缺失/未关联任何主题 → 返回 invalid。
 */
export function resolveWallpaperSelectionAction(input: {
	currentThemeId: ThemeId;
	clickedWallpaperId: string;
	themes: readonly ThemeDeclaration[];
	assets: readonly SiteWallpaperAsset[];
}): WallpaperSelectionAction {
	const validation = validateWallpaperBindings(input.themes, input.assets);
	const canonicalId = resolveCanonicalWallpaperId(
		input.clickedWallpaperId,
		validation,
	);
	if (!canonicalId) {
		return {
			action: "invalid",
			wallpaperId: input.clickedWallpaperId,
			reason: "Wallpaper asset is missing or invalid.",
		};
	}

	const owners = validation.wallpaperToThemes.get(canonicalId) ?? [];
	if (owners.length === 0) {
		return {
			action: "invalid",
			wallpaperId: canonicalId,
			reason: "Wallpaper is not assigned to any theme.",
		};
	}

	if (owners.includes(input.currentThemeId)) {
		return {
			action: "switch-wallpaper-in-theme",
			themeId: input.currentThemeId,
			wallpaperId: canonicalId,
		};
	}

	if (owners.length === 1) {
		return {
			action: "switch-theme-and-wallpaper",
			themeId: owners[0],
			wallpaperId: canonicalId,
		};
	}

	return {
		action: "ambiguous-theme-choice",
		candidateThemeIds: [...owners],
		wallpaperId: canonicalId,
	};
}

/**
 * 构造供首帧内联脚本序列化的唯一壁纸反查表（仅包含唯一归属单主题的壁纸，正式 ID 优先于 legacyId）。
 */
export function buildWallpaperReverseLookupRecord(
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
): Record<string, ThemeId> {
	const validation = validateWallpaperBindings(themes, assets);
	const lookup: Record<string, ThemeId> = {};

	for (const [legacyId, wpId] of validation.legacyIdToWallpaperId.entries()) {
		if (validation.ambiguousLegacyIds.has(legacyId)) continue;
		const owners = validation.wallpaperToThemes.get(wpId) ?? [];
		if (owners.length === 1) {
			lookup[legacyId] = owners[0];
		}
	}

	for (const [wpId, owners] of validation.wallpaperToThemes.entries()) {
		if (owners.length === 1) {
			lookup[wpId] = owners[0];
		} else {
			delete lookup[wpId];
		}
	}

	return lookup;
}

/**
 * 解析指定主题在给定设备裁切下的站点主壁纸：
 * - 优先使用当前主题下用户选中的有效壁纸（preferredWallpaperId，需在该主题 wallpaperIds 内）；
 * - 否则使用该主题的 defaultWallpaperId；
 * - 同一壁纸的 desktop/mobile 裁切同源绑定，mobileSrc 缺失时回退 desktopSrc；
 * - 若资源失效（命中 failedAssetIds）或缺失，返回稳定的同主题纯色兜底，绝不切去其他主题图片。
 */
export function resolveWallpaperForTheme(
	themeId: ThemeId,
	device: WallpaperDevice,
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
	preferredWallpaperId?: string | null,
	failedAssetIds: ReadonlySet<string> = new Set(),
): ResolvedThemeWallpaper {
	const theme = themes.find((item) => item.id === themeId);
	const fallbackColor = theme?.surfaceLight ?? "#F6EFE4";
	const darkFallbackColor = theme?.surfaceDark ?? "#1A1620";

	if (!theme) {
		return {
			themeId,
			status: "fallback-color",
			src: null,
			device,
			usedDeviceFallback: false,
			position: "center",
			fallbackColor,
			darkFallbackColor,
			reason: "Unknown theme.",
		};
	}

	const validation = validateWallpaperBindings(themes, assets);
	const allowedAssets = validation.themeToWallpapers.get(themeId) ?? [];
	const canonicalPreferred = resolveCanonicalWallpaperId(
		preferredWallpaperId,
		validation,
	);
	const chosen =
		(canonicalPreferred
			? allowedAssets.find((item) => item.id === canonicalPreferred)
			: undefined) ?? validation.themeToDefaultWallpaper.get(themeId);

	if (!chosen) {
		return {
			themeId,
			status: "fallback-color",
			wallpaperId: theme.wallpapers.defaultWallpaperId,
			src: null,
			device,
			usedDeviceFallback: false,
			position: "center",
			fallbackColor,
			darkFallbackColor,
			reason: "Theme wallpaper asset is missing or invalid.",
		};
	}

	if (failedAssetIds.has(chosen.id)) {
		return {
			themeId,
			status: "fallback-color",
			wallpaperId: chosen.id,
			label: chosen.label,
			src: null,
			device,
			usedDeviceFallback: false,
			position: chosen.position ?? "center",
			fallbackColor: chosen.fallbackColor || fallbackColor,
			darkFallbackColor: chosen.darkFallbackColor || darkFallbackColor,
			reason: "Wallpaper asset failed to load; using stable theme surface.",
		};
	}

	const prefersMobile = device === "mobile";
	const mobileValid = isValidImagePath(chosen.mobileSrc);
	const desktopValid = isValidImagePath(chosen.desktopSrc);

	if (prefersMobile && mobileValid && chosen.mobileSrc) {
		return {
			themeId,
			status: "resolved",
			wallpaperId: chosen.id,
			label: chosen.label,
			src: chosen.mobileSrc,
			device,
			usedDeviceFallback: false,
			position: chosen.position ?? "center",
			fallbackColor: chosen.fallbackColor || fallbackColor,
			darkFallbackColor: chosen.darkFallbackColor || darkFallbackColor,
		};
	}

	if (desktopValid) {
		return {
			themeId,
			status: "resolved",
			wallpaperId: chosen.id,
			label: chosen.label,
			src: chosen.desktopSrc,
			device,
			usedDeviceFallback: prefersMobile,
			position: chosen.position ?? "center",
			fallbackColor: chosen.fallbackColor || fallbackColor,
			darkFallbackColor: chosen.darkFallbackColor || darkFallbackColor,
		};
	}

	return {
		themeId,
		status: "fallback-color",
		wallpaperId: chosen.id,
		label: chosen.label,
		src: null,
		device,
		usedDeviceFallback: false,
		position: chosen.position ?? "center",
		fallbackColor: chosen.fallbackColor || fallbackColor,
		darkFallbackColor: chosen.darkFallbackColor || darkFallbackColor,
		reason: "Wallpaper asset has no valid image source.",
	};
}

/**
 * 历史旧壁纸选择迁移（兼容 lengxi-hero-wallpaper-v2 与流萤壁纸键）：
 * - 仅当旧值不是历史默认值（legacyDefaultIds）且能唯一反查到单个主题时才迁移；
 * - 若该壁纸被多个主题共用则不猜测切换主题，返回 null。
 */
export function migrateLegacyWallpaperChoice(
	rawLegacyWallpaperId: string | null | undefined,
	themes: readonly ThemeDeclaration[],
	assets: readonly SiteWallpaperAsset[],
	legacyDefaultIds: ReadonlySet<string> = new Set(
		LEGACY_HERO_WALLPAPER_DEFAULT_IDS,
	),
): ThemeId | null {
	if (!rawLegacyWallpaperId) return null;
	const clean = rawLegacyWallpaperId.trim();
	if (!clean || legacyDefaultIds.has(clean)) return null;
	return resolveUniqueThemeByWallpaperId(clean, themes, assets);
}
