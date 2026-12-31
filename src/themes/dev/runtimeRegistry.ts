import {
	DEV_EXTENSION_THEME_DECLARATIONS,
	DEV_FAMILIES_WITH_CUSTOM_CHROME,
	DEV_FAMILY_DEFINITIONS,
	DEV_THEMES_STORAGE_KEY as VIRTUAL_DEV_THEMES_STORAGE_KEY,
	isDevThemesEnabledInBrowser as virtualIsDevThemesEnabledInBrowser,
} from "virtual:lengxi-dev-themes";
import type { Component } from "svelte";
import type {
	FamilyChromeSlotProps,
	SiteHomeComponent,
	ThemeDeclaration,
	ThemeFamilyDefinition,
	ThemeFamilyId,
	ThemeSkinId,
	ThemeSkinModule,
} from "@/themes/contracts";

interface DevLoadersModule {
	getDevFamilyLoaders: (familyId: ThemeFamilyId) =>
		| {
				homeFeedLoader?: () => Promise<{ default: SiteHomeComponent }>;
				chromeSlotLoader?: () => Promise<{
					default: Component<FamilyChromeSlotProps>;
				}>;
		  }
		| undefined;
	getDevSkinLoader: (
		skinId: ThemeSkinId,
	) => (() => Promise<ThemeSkinModule>) | undefined;
}

export const DEV_THEMES_STORAGE_KEY: string = VIRTUAL_DEV_THEMES_STORAGE_KEY;

export function getDevExtensionDeclarations(): readonly ThemeDeclaration[] {
	if (!import.meta.env.DEV) return [];
	return DEV_EXTENSION_THEME_DECLARATIONS;
}

export function getDevFamilyDefinitions(): readonly ThemeFamilyDefinition[] {
	if (!import.meta.env.DEV) return [];
	return DEV_FAMILY_DEFINITIONS;
}

export function hasDevCustomChromeSlot(familyId: ThemeFamilyId): boolean {
	if (!import.meta.env.DEV) return false;
	return DEV_FAMILIES_WITH_CUSTOM_CHROME.includes(familyId);
}

export function isDevThemesEnabledInBrowser(): boolean {
	if (!import.meta.env.DEV) return false;
	return virtualIsDevThemesEnabledInBrowser();
}

let loadersPromise: Promise<DevLoadersModule | null> | null = null;

/**
 * 仅在 DEV 浏览器运行期按需拉取开发样例组件/样式加载器：
 * - 使用精确 `import.meta.env.DEV`（非可选链），保证生产构建编译期整段死代码剪枝；
 * - 使用运行期拼接路径 + `@vite-ignore`，彻底阻止 Astro SSR crawlGraph 在干净页面穿透采集 Cinema*.svelte 样式。
 */
async function ensureDevLoaders(): Promise<DevLoadersModule | null> {
	if (!import.meta.env.DEV || typeof window === "undefined") return null;
	if (!loadersPromise) {
		const devLoadersUrl = ["", "src", "themes", "dev", "loaders.ts"].join("/");
		loadersPromise = (
			import(/* @vite-ignore */ devLoadersUrl) as Promise<DevLoadersModule>
		).catch((err) => {
			loadersPromise = null;
			console.error("[Themes:DEV] Failed to load dev loaders:", err);
			return null;
		});
	}
	return loadersPromise;
}

export async function loadDevFamilyHomeFeed(
	familyId: ThemeFamilyId,
): Promise<{ default: SiteHomeComponent } | null> {
	if (!import.meta.env.DEV) return null;
	const mod = await ensureDevLoaders();
	const loader = mod?.getDevFamilyLoaders(familyId)?.homeFeedLoader;
	return loader ? loader() : null;
}

export async function loadDevFamilyChromeSlotModule(
	familyId: ThemeFamilyId,
): Promise<{ default: Component<FamilyChromeSlotProps> } | null> {
	if (!import.meta.env.DEV) return null;
	const mod = await ensureDevLoaders();
	const loader = mod?.getDevFamilyLoaders(familyId)?.chromeSlotLoader;
	return loader ? loader() : null;
}

export async function loadDevSkinModule(
	skinId: ThemeSkinId,
): Promise<ThemeSkinModule | null> {
	if (!import.meta.env.DEV) return null;
	const mod = await ensureDevLoaders();
	const loader = mod?.getDevSkinLoader(skinId);
	return loader ? loader() : null;
}
