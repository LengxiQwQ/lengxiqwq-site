import type { HomeThemeComponent } from "./contract";
import { MACARON_VARIANT_CATALOG } from "./macaron-variants/catalog";

export type HomeThemeId = "macaron-journal" | "macaron-v01" | "classic-firefly";

export interface HomeThemeOption {
	id: HomeThemeId;
	name: string;
	shortName: string;
	description: string;
	swatches: [string, string, string, string];
	badge?: string;
	/** native-ssr 表示复用原版 Firefly 首页；custom-svelte 表示由 HomeThemeHost 动态挂载的独立主题 */
	mode: "native-ssr" | "custom-svelte";
	/** 按需动态拆包加载器（仅在用户切换到该主题时下载独立 chunk） */
	loader?: () => Promise<{ default: HomeThemeComponent }>;
}

export const DEFAULT_HOME_THEME: HomeThemeId = "macaron-journal";
export const HOME_THEME_STORAGE_KEY = "lengxi-home-theme";
export const HOME_THEME_CHANGE_EVENT = "lengxi:home-theme-change";

const VARIANT_LOADERS: Record<
	Exclude<HomeThemeId, "macaron-journal" | "classic-firefly">,
	() => Promise<{ default: HomeThemeComponent }>
> = {
	"macaron-v01": () => import("./macaron-variants/v01/index.svelte"),
};

/**
 * 可扩展的主页主题注册表
 * 当前保留旗舰手账基线、草莓蕾丝糖纸手账（按需拆包懒加载）与原版流萤三套主题。
 */
export const HOME_THEMES: readonly HomeThemeOption[] = [
	{
		id: "macaron-journal",
		name: "马卡龙手账杂货铺",
		shortName: "手账",
		description: "燕麦点阵手账纸、手工毛边卡片、复古黑胶唱机与桌沿探头店员",
		swatches: ["#F6EFE4", "#DF7B97", "#63B496", "#E7C055"],
		badge: "默认",
		mode: "custom-svelte",
		loader: () => import("./macaron/MacaronJournalHome.svelte"),
	},
	...MACARON_VARIANT_CATALOG.map((item) => ({
		id: item.id,
		name: item.name,
		shortName: item.shortName,
		description: item.description,
		swatches: item.swatches,
		badge: item.num,
		mode: "custom-svelte" as const,
		loader: VARIANT_LOADERS[item.id],
	})),
	{
		id: "classic-firefly",
		name: "原版流萤",
		shortName: "原版",
		description: "经典动漫壁纸横幅、通透卡片与原有双侧栏布局",
		swatches: ["#F4F6FA", "#E86E8A", "#7C9BE8", "#2B303A"],
		mode: "native-ssr",
	},
] as const;

const componentCache = new Map<HomeThemeId, HomeThemeComponent>();
const pendingLoads = new Map<HomeThemeId, Promise<HomeThemeComponent | null>>();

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
	return componentCache.get(id) ?? null;
}

export function registerPreloadedThemeComponent(
	id: HomeThemeId,
	comp: HomeThemeComponent,
): void {
	componentCache.set(id, comp);
}

/** 按需加载并缓存指定自定义主题组件（带并发去重） */
export async function loadThemeComponent(
	id: HomeThemeId,
): Promise<HomeThemeComponent | null> {
	const meta = getHomeThemeMeta(id);
	if (meta.mode !== "custom-svelte" || !meta.loader) return null;

	const cached = componentCache.get(id);
	if (cached) return cached;

	const inflight = pendingLoads.get(id);
	if (inflight) return inflight;

	const promise = meta
		.loader()
		.then((mod) => {
			componentCache.set(id, mod.default);
			pendingLoads.delete(id);
			return mod.default;
		})
		.catch((err) => {
			pendingLoads.delete(id);
			console.error(`[HomeThemes] Failed to load theme "${id}":`, err);
			return null;
		});

	pendingLoads.set(id, promise);
	return promise;
}

/** 悬停/聚焦切换控件时静默预加载目标主题 chunk，确保点击秒切零等待 */
export function preloadThemeComponent(id: HomeThemeId): void {
	const meta = getHomeThemeMeta(id);
	if (meta.mode !== "custom-svelte" || !meta.loader) return;
	if (componentCache.has(id) || pendingLoads.has(id)) return;
	void loadThemeComponent(id);
}
