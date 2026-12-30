import type { HomeThemeComponent } from "./contract";
import { MACARON_VARIANT_CATALOG } from "./macaron-variants/catalog";
import { PRELOADED_RETAINED_SKINS } from "./skins/registerAllRetainedSkins";

export type HomeThemeId =
	| "macaron-journal"
	| "macaron-v01"
	| "theme-ocean-soda"
	| "theme-cyber-vapor"
	| "classic-firefly";
export type ThemeFamilyId = "native" | "macaron" | (string & {});
export type ThemeSkinId =
	| "zakka-paper"
	| "strawberry-lace"
	| "ocean-soda"
	| "cyber-vapor"
	| (string & {});

export interface ThemeSkinModule {
	skinId: ThemeSkinId;
	/** 兼容历史 data-macaron-variant 属性值（逐步由 data-theme-skin 接管） */
	legacyVariantAttr?: string;
}

export interface HomeThemeOption {
	id: HomeThemeId;
	/** 所属壳层家族：同家族主题共用外壳组件，切换时无需卸载 DOM */
	family: ThemeFamilyId;
	/** 皮肤变体标识，注入至 html[data-theme-skin] */
	skin?: ThemeSkinId;
	/** 兼容历史 data-macaron-variant 值 */
	legacyVariantAttr?: string;
	name: string;
	shortName: string;
	description: string;
	swatches: [string, string, string, string];
	badge?: string;
	/** native-ssr 复用原版 Firefly；custom-svelte 由主题宿主接管 */
	mode: "native-ssr" | "custom-svelte";
	/** 首页主体加载器（同族共享，仅异构家族需要另写） */
	loader?: () => Promise<{ default: HomeThemeComponent }>;
	/** 轻量皮肤包按需加载器（CSS Token + 局部插槽） */
	skinLoader?: () => Promise<ThemeSkinModule>;
}

export const DEFAULT_HOME_THEME: HomeThemeId = "macaron-journal";
export const HOME_THEME_STORAGE_KEY = "lengxi-home-theme";
export const HOME_THEME_CHANGE_EVENT = "lengxi:home-theme-change";

const MACARON_HOME_LOADER = () => import("./macaron/MacaronJournalHome.svelte");

const VARIANT_SKIN_LOADERS: Partial<
	Record<HomeThemeId, () => Promise<ThemeSkinModule>>
> = {
	"macaron-journal": () => import("./skins/zakka-paper/index"),
	"macaron-v01": () => import("./skins/strawberry-lace/index"),
	"theme-ocean-soda": () => import("./skins/ocean-soda/index"),
	"theme-cyber-vapor": () => import("./skins/cyber-vapor/index"),
};

/**
 * 可扩展的多主题注册表（支持 family 家族复用 + skin 轻量皮肤 + 异构主题扩展）
 * - 同族新增主题只需注册 family: "macaron" + skin + skinLoader（~250 行皮肤即可支持全站）；
 * - 异构新增主题注册新 family（如 "magazine"）并提供独立 loader 即可。
 */
export const HOME_THEMES: readonly HomeThemeOption[] = [
	{
		id: "macaron-journal",
		family: "macaron",
		skin: "zakka-paper",
		legacyVariantAttr: "v01",
		name: "马卡龙手账杂货铺",
		shortName: "手账",
		description: "燕麦点阵手账纸、手工毛边卡片、复古黑胶唱机与桌沿探头店员",
		swatches: ["#F6EFE4", "#DF7B97", "#63B496", "#E7C055"],
		badge: "默认",
		mode: "custom-svelte",
		loader: MACARON_HOME_LOADER,
		skinLoader: VARIANT_SKIN_LOADERS["macaron-journal"],
	},
	...MACARON_VARIANT_CATALOG.map((item) => ({
		id: item.id,
		family: "macaron" as const,
		skin: item.skin,
		legacyVariantAttr: item.variantAttr,
		name: item.name,
		shortName: item.shortName,
		description: item.description,
		swatches: item.swatches,
		badge: item.num,
		mode: "custom-svelte" as const,
		loader: MACARON_HOME_LOADER,
		skinLoader: VARIANT_SKIN_LOADERS[item.id],
	})),
	{
		id: "classic-firefly",
		family: "native",
		name: "原版流萤",
		shortName: "原版",
		description: "经典动漫壁纸横幅、通透卡片与原有双侧栏布局",
		swatches: ["#F4F6FA", "#E86E8A", "#7C9BE8", "#2B303A"],
		mode: "native-ssr",
	},
] as const;

const familyComponentCache = new Map<ThemeFamilyId, HomeThemeComponent>();
const pendingFamilyLoads = new Map<
	ThemeFamilyId,
	Promise<HomeThemeComponent | null>
>();
const loadedSkinCache = new Map<HomeThemeId, ThemeSkinModule>(
	Object.entries(PRELOADED_RETAINED_SKINS) as Array<
		[HomeThemeId, ThemeSkinModule]
	>,
);
const pendingSkinLoads = new Map<
	HomeThemeId,
	Promise<ThemeSkinModule | null>
>();

export function isValidHomeTheme(value: unknown): value is HomeThemeId {
	return (
		typeof value === "string" && HOME_THEMES.some((theme) => theme.id === value)
	);
}

export function getHomeThemeMeta(id: HomeThemeId): HomeThemeOption {
	return HOME_THEMES.find((theme) => theme.id === id) ?? HOME_THEMES[0];
}

export function getCachedThemeComponent(
	id: HomeThemeId,
): HomeThemeComponent | null {
	const meta = getHomeThemeMeta(id);
	return familyComponentCache.get(meta.family) ?? null;
}

export function registerPreloadedThemeComponent(
	id: HomeThemeId,
	comp: HomeThemeComponent,
): void {
	const meta = getHomeThemeMeta(id);
	familyComponentCache.set(meta.family, comp);
}

export function getCachedThemeSkin(id: HomeThemeId): ThemeSkinModule | null {
	return loadedSkinCache.get(id) ?? null;
}

/** 按需加载并缓存目标主题皮肤模块（带并发去重） */
export async function loadThemeSkin(
	id: HomeThemeId,
): Promise<ThemeSkinModule | null> {
	const meta = getHomeThemeMeta(id);
	if (!meta.skinLoader) return null;

	const cached = loadedSkinCache.get(id);
	if (cached) return cached;

	const inflight = pendingSkinLoads.get(id);
	if (inflight) return inflight;

	const promise = meta
		.skinLoader()
		.then((mod) => {
			loadedSkinCache.set(id, mod);
			pendingSkinLoads.delete(id);
			return mod;
		})
		.catch((err) => {
			pendingSkinLoads.delete(id);
			console.error(`[HomeThemes] Failed to load skin "${id}":`, err);
			return null;
		});

	pendingSkinLoads.set(id, promise);
	return promise;
}

/** 按需加载并缓存指定自定义主题主体与皮肤（同族共享主体缓存，并发去重） */
export async function loadThemeComponent(
	id: HomeThemeId,
): Promise<HomeThemeComponent | null> {
	const meta = getHomeThemeMeta(id);
	if (meta.mode !== "custom-svelte" || !meta.loader) return null;

	const skinPromise = meta.skinLoader
		? loadThemeSkin(id)
		: Promise.resolve(null);

	const cached = familyComponentCache.get(meta.family);
	if (cached) {
		await skinPromise;
		return cached;
	}

	const inflight = pendingFamilyLoads.get(meta.family);
	if (inflight) {
		const [comp] = await Promise.all([inflight, skinPromise]);
		return comp;
	}

	const promise = meta
		.loader()
		.then((mod) => {
			familyComponentCache.set(meta.family, mod.default);
			pendingFamilyLoads.delete(meta.family);
			return mod.default;
		})
		.catch((err) => {
			pendingFamilyLoads.delete(meta.family);
			console.error(`[HomeThemes] Failed to load theme "${id}":`, err);
			return null;
		});

	pendingFamilyLoads.set(meta.family, promise);
	const [comp] = await Promise.all([promise, skinPromise]);
	return comp;
}

/** 悬停/聚焦切换控件时静默预加载目标主题主体与皮肤 chunk，确保点击秒切零等待 */
export function preloadThemeComponent(id: HomeThemeId): void {
	const meta = getHomeThemeMeta(id);
	if (meta.mode !== "custom-svelte") return;
	if (
		meta.skinLoader &&
		!loadedSkinCache.has(id) &&
		!pendingSkinLoads.has(id)
	) {
		void loadThemeSkin(id);
	}
	if (
		meta.loader &&
		!familyComponentCache.has(meta.family) &&
		!pendingFamilyLoads.has(meta.family)
	) {
		void loadThemeComponent(id);
	}
}
