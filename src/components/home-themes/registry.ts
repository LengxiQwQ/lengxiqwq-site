import type { Component } from "svelte";
import { resolveThemeId } from "@/core/themeResolver";
import {
	getPublicFamilyDefinitions,
	getPublicFamilyPackById,
	getPublicPreloadedSkinsMap,
	getPublicThemePacks,
	type ThemePack,
} from "@/themes/assembly";
import type {
	FamilyChromeHost,
	FamilyChromeSlotProps,
	PublicThemeId,
	ThemeDeclaration,
	ThemeFamilyDefinition,
	ThemeFamilyId,
	ThemeId,
	ThemeSkinId,
	ThemeSkinModule,
	ThemeWallpaperConfig,
} from "@/themes/contracts";
import {
	getDevExtensionDeclarations,
	getDevFamilyDefinitions,
	hasDevCustomChromeSlot,
	loadDevFamilyChromeSlotModule,
	loadDevFamilyHomeFeed,
	loadDevSkinModule,
} from "@/themes/dev/runtimeRegistry";
import {
	DEFAULT_PUBLIC_THEME_ID,
	getThemeCatalog,
	SITE_THEME_CHANGE_EVENT,
	SITE_THEME_STORAGE_KEY,
} from "@/themes/registry";
import type { HomeThemeComponent } from "./contract";

export type HomeThemeId = PublicThemeId | ThemeId;
export type {
	FamilyChromeHost,
	FamilyChromeSlotProps,
	ThemeFamilyDefinition,
	ThemeFamilyId,
	ThemeId,
	ThemeSkinId,
	ThemeSkinModule,
	ThemeWallpaperConfig,
};

export interface HomeThemeOption {
	id: HomeThemeId;
	/** 所属界面家族：同家族主题共用外壳组件，切换时无需卸载 DOM */
	family: ThemeFamilyId;
	/** 皮肤变体标识，注入至 html[data-theme-skin] */
	skin?: ThemeSkinId;
	/** 兼容历史 URL 参数或存储中的旧主题 ID */
	legacyIds?: readonly string[];
	/** 兼容历史 data-macaron-variant 值 */
	legacyVariantAttr?: string;
	name: string;
	shortName: string;
	description: string;
	swatches: readonly [string, string, string, string];
	badge?: string;
	surfaceLight: string;
	surfaceDark: string;
	wallpapers: ThemeWallpaperConfig;
	/** 派生自家族定义的外壳承载方式（astro-static | persistent-slots） */
	chromeHost: FamilyChromeHost;
	/** 派生自家族定义的是否启用自定义首页主体 */
	hasCustomHomeFeed: boolean;
	/** 仅限开发/测试环境的扩展样例标记 */
	devOnly?: boolean;
	/** 首页主体加载器（生产从 assembly.ts 派生；开发样例仅按需动态加载 dev/loaders.ts） */
	loader?: () => Promise<{ default: HomeThemeComponent } | null>;
	/** 常驻槽位适配器加载器（仅在家族声明自定义槽位时按需加载） */
	chromeSlotLoader?: () => Promise<{
		default: Component<FamilyChromeSlotProps>;
	} | null>;
	/** 轻量皮肤包按需加载器（纯静态 public-skins.css 皮肤无需额外加载器） */
	skinLoader?: () => Promise<ThemeSkinModule | null>;
}

export const DEFAULT_HOME_THEME: PublicThemeId = DEFAULT_PUBLIC_THEME_ID;
export const HOME_THEME_STORAGE_KEY: string = SITE_THEME_STORAGE_KEY;
export const HOME_THEME_CHANGE_EVENT: string = SITE_THEME_CHANGE_EVENT;

function isDevEnv(): boolean {
	return Boolean(import.meta.env.DEV);
}

/** 获取当前运行时有效主题声明目录（生产恒为 5 套公开主题；DEV 仅并入纯 TS 元数据，零 .svelte 边） */
export function getRuntimeThemeCatalog(
	includeDev: boolean = isDevEnv(),
): readonly ThemeDeclaration[] {
	if (!includeDev || !isDevEnv()) {
		return getThemeCatalog();
	}
	return getThemeCatalog(getDevExtensionDeclarations());
}

/** 获取当前运行时有效家族定义（生产仅公开家族；DEV 并入纯 TS 开发家族定义） */
export function getRuntimeFamilyDefinitions(
	includeDev: boolean = isDevEnv(),
): readonly ThemeFamilyDefinition[] {
	const publicFamilies = getPublicFamilyDefinitions();
	if (!includeDev || !isDevEnv()) return publicFamilies;
	return [...publicFamilies, ...getDevFamilyDefinitions()];
}

function getFamilyDefinitionRuntime(
	familyId: ThemeFamilyId,
	includeDev: boolean,
): ThemeFamilyDefinition | undefined {
	return getRuntimeFamilyDefinitions(includeDev).find(
		(item) => item.id === familyId,
	);
}

function declarationToOption(
	decl: ThemeDeclaration,
	includeDev: boolean,
	publicPack?: ThemePack,
): HomeThemeOption {
	const familyDef = getFamilyDefinitionRuntime(decl.family, includeDev);
	const publicFamilyPack = getPublicFamilyPackById(decl.family);
	const chromeHost: FamilyChromeHost =
		familyDef?.chromeHost ?? "persistent-slots";
	const hasCustomHomeFeed = familyDef?.hasCustomHomeFeed ?? false;

	const isDevFamily = Boolean(includeDev && !publicFamilyPack);
	const isDevTheme = Boolean(decl.devOnly && includeDev);

	return {
		id: decl.id,
		family: decl.family,
		skin: decl.skin,
		legacyIds: decl.legacyIds,
		legacyVariantAttr: decl.legacyVariantAttr,
		name: decl.name,
		shortName: decl.shortName,
		description: decl.description,
		swatches: decl.swatches,
		badge: decl.badge,
		surfaceLight: decl.surfaceLight,
		surfaceDark: decl.surfaceDark,
		wallpapers: decl.wallpapers,
		chromeHost,
		hasCustomHomeFeed,
		devOnly: decl.devOnly,
		loader: publicFamilyPack?.homeFeedLoader
			? publicFamilyPack.homeFeedLoader
			: isDevFamily && hasCustomHomeFeed
				? () => loadDevFamilyHomeFeed(decl.family)
				: undefined,
		chromeSlotLoader: publicFamilyPack?.chromeSlotLoader
			? publicFamilyPack.chromeSlotLoader
			: isDevFamily && hasDevCustomChromeSlot(decl.family)
				? () => loadDevFamilyChromeSlotModule(decl.family)
				: undefined,
		skinLoader: publicPack?.skinLoader
			? publicPack.skinLoader
			: isDevTheme && decl.skin
				? () => loadDevSkinModule(decl.skin)
				: undefined,
	};
}

/** 正式公开主题选项（永远仅含 5 套公开主题，从单一静态组装表派生） */
export const HOME_THEMES: readonly HomeThemeOption[] =
	getPublicThemePacks().map((pack) =>
		declarationToOption(pack.declaration, false, pack),
	);

/** 动态实时派生当前环境运行时主题选项列表（消除初始化快照失步） */
export function getRuntimeThemeOptions(
	includeDev: boolean = isDevEnv(),
): readonly HomeThemeOption[] {
	if (!includeDev || !isDevEnv()) return HOME_THEMES;
	const devOptions = getDevExtensionDeclarations().map((decl) =>
		declarationToOption(decl, true),
	);
	return [...HOME_THEMES, ...devOptions];
}

export function getSelectableThemes(
	includeDevSamples = false,
): readonly HomeThemeOption[] {
	if (!isDevEnv() || !includeDevSamples) {
		return HOME_THEMES;
	}
	return getRuntimeThemeOptions(true);
}

const familyComponentCache = new Map<ThemeFamilyId, HomeThemeComponent>();
const pendingFamilyLoads = new Map<
	ThemeFamilyId,
	Promise<HomeThemeComponent | null>
>();
const familyChromeSlotCache = new Map<
	ThemeFamilyId,
	Component<FamilyChromeSlotProps>
>();
const pendingChromeSlotLoads = new Map<
	ThemeFamilyId,
	Promise<Component<FamilyChromeSlotProps> | null>
>();
const loadedSkinCache = new Map<ThemeId, ThemeSkinModule>(
	Object.entries(getPublicPreloadedSkinsMap()) as Array<
		[ThemeId, ThemeSkinModule]
	>,
);
const pendingSkinLoads = new Map<ThemeId, Promise<ThemeSkinModule | null>>();

export function resolveHomeThemeId(value: unknown): HomeThemeId | null {
	const resolved = resolveThemeId(value, getRuntimeThemeCatalog());
	return resolved ? resolved.theme.id : null;
}

export function isValidHomeTheme(value: unknown): value is HomeThemeId {
	return (
		typeof value === "string" &&
		getRuntimeThemeOptions().some((theme) => theme.id === value)
	);
}

export function getHomeThemeMeta(id: ThemeId): HomeThemeOption {
	const resolved = resolveThemeId(id, getRuntimeThemeCatalog());
	const targetId = resolved ? resolved.theme.id : DEFAULT_HOME_THEME;
	const options = getRuntimeThemeOptions();
	return options.find((theme) => theme.id === targetId) ?? HOME_THEMES[0];
}

export function getCachedThemeComponent(
	id: ThemeId,
): HomeThemeComponent | null {
	const meta = getHomeThemeMeta(id);
	return familyComponentCache.get(meta.family) ?? null;
}

export function registerPreloadedThemeComponent(
	id: ThemeId,
	comp: HomeThemeComponent,
): void {
	const meta = getHomeThemeMeta(id);
	familyComponentCache.set(meta.family, comp);
}

/** 判断指定常驻家族是否声明了专属槽位适配器（供冷启动避免先闪通用兜底壳） */
export function hasDeclaredFamilyChromeSlot(familyId: ThemeFamilyId): boolean {
	if (getPublicFamilyPackById(familyId)?.chromeSlotLoader) return true;
	return isDevEnv() && hasDevCustomChromeSlot(familyId);
}

export function getCachedFamilyChromeSlot(
	familyId: ThemeFamilyId,
): Component<FamilyChromeSlotProps> | null {
	return familyChromeSlotCache.get(familyId) ?? null;
}

/** 按需加载并缓存非默认常驻家族的槽位适配器组件（未提供自定义适配器时返回 null，由通用壳承接） */
export async function loadFamilyChromeSlot(
	familyId: ThemeFamilyId,
): Promise<Component<FamilyChromeSlotProps> | null> {
	const publicLoader = getPublicFamilyPackById(familyId)?.chromeSlotLoader;
	const useDevLoader =
		!publicLoader && isDevEnv() && hasDevCustomChromeSlot(familyId);
	if (!publicLoader && !useDevLoader) return null;

	const cached = familyChromeSlotCache.get(familyId);
	if (cached) return cached;

	const inflight = pendingChromeSlotLoads.get(familyId);
	if (inflight) return inflight;

	const loaderPromise = publicLoader
		? publicLoader()
		: loadDevFamilyChromeSlotModule(familyId);

	const promise = loaderPromise
		.then((mod) => {
			pendingChromeSlotLoads.delete(familyId);
			if (!mod?.default) return null;
			familyChromeSlotCache.set(familyId, mod.default);
			return mod.default;
		})
		.catch((err) => {
			pendingChromeSlotLoads.delete(familyId);
			console.error(
				`[HomeThemes] Failed to load chrome slot adapter for family "${familyId}":`,
				err,
			);
			return null;
		});

	pendingChromeSlotLoads.set(familyId, promise);
	return promise;
}

export function getCachedThemeSkin(id: ThemeId): ThemeSkinModule | null {
	return loadedSkinCache.get(id) ?? null;
}

/** 按需加载并缓存目标主题皮肤模块（纯静态 public-skins 皮肤零网络开销直接命中缓存） */
export async function loadThemeSkin(
	id: ThemeId,
): Promise<ThemeSkinModule | null> {
	const meta = getHomeThemeMeta(id);
	const cached = loadedSkinCache.get(meta.id);
	if (cached) return cached;
	if (!meta.skinLoader) return null;

	const inflight = pendingSkinLoads.get(meta.id);
	if (inflight) return inflight;

	const promise = meta
		.skinLoader()
		.then((mod) => {
			pendingSkinLoads.delete(meta.id);
			if (!mod) return null;
			loadedSkinCache.set(meta.id, mod);
			if (typeof window !== "undefined") {
				window.dispatchEvent(
					new CustomEvent("lengxi:theme-skin-loaded", {
						detail: { themeId: meta.id, skinId: mod.skinId },
					}),
				);
			}
			return mod;
		})
		.catch((err) => {
			pendingSkinLoads.delete(meta.id);
			console.error(`[HomeThemes] Failed to load skin "${meta.id}":`, err);
			return null;
		});

	pendingSkinLoads.set(meta.id, promise);
	return promise;
}

/** 按需加载并缓存指定家族主题主体与皮肤（同族共享主体缓存，并发去重；皮肤加载失败返回 null 保证原子提交） */
export async function loadThemeComponent(
	id: ThemeId,
): Promise<HomeThemeComponent | null> {
	const meta = getHomeThemeMeta(id);
	if (!meta.hasCustomHomeFeed || !meta.loader) return null;

	const requiresSkin = Boolean(meta.skinLoader);
	const skinPromise = requiresSkin
		? loadThemeSkin(meta.id)
		: Promise.resolve(null);

	const cached = familyComponentCache.get(meta.family);
	if (cached) {
		const skinMod = await skinPromise;
		if (requiresSkin && !skinMod) return null;
		return cached;
	}

	const inflight = pendingFamilyLoads.get(meta.family);
	if (inflight) {
		const [comp, skinMod] = await Promise.all([inflight, skinPromise]);
		if (requiresSkin && !skinMod) return null;
		return comp;
	}

	const promise = meta
		.loader()
		.then((mod) => {
			pendingFamilyLoads.delete(meta.family);
			if (!mod?.default) return null;
			familyComponentCache.set(meta.family, mod.default);
			return mod.default;
		})
		.catch((err) => {
			pendingFamilyLoads.delete(meta.family);
			console.error(`[HomeThemes] Failed to load theme "${meta.id}":`, err);
			return null;
		});

	pendingFamilyLoads.set(meta.family, promise);
	const [comp, skinMod] = await Promise.all([promise, skinPromise]);
	if (requiresSkin && !skinMod) return null;
	return comp;
}

/** 悬停/聚焦切换控件时静默预加载目标主题主体、常驻槽位适配器与皮肤 chunk */
export function preloadThemeComponent(id: ThemeId): void {
	const meta = getHomeThemeMeta(id);
	if (
		meta.skinLoader &&
		!loadedSkinCache.has(meta.id) &&
		!pendingSkinLoads.has(meta.id)
	) {
		void loadThemeSkin(meta.id);
	}
	if (
		meta.chromeSlotLoader &&
		!familyChromeSlotCache.has(meta.family) &&
		!pendingChromeSlotLoads.has(meta.family)
	) {
		void loadFamilyChromeSlot(meta.family);
	}
	if (
		meta.hasCustomHomeFeed &&
		meta.loader &&
		!familyComponentCache.has(meta.family) &&
		!pendingFamilyLoads.has(meta.family)
	) {
		void loadThemeComponent(meta.id);
	}
}
