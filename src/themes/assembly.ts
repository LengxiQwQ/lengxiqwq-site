import type { Component } from "svelte";
import type {
	FamilyChromeSlotProps,
	SiteHomeComponent,
	ThemeDeclaration,
	ThemeFamilyDefinition,
	ThemeFamilyId,
	ThemeId,
	ThemeSkinModule,
} from "./contracts";
import { FIREFLY_FAMILY } from "./families/firefly/family";
import { MACARON_FAMILY } from "./families/macaron/family";
import { PUBLIC_THEME_DECLARATIONS } from "./registry";

export interface FamilyPack {
	definition: ThemeFamilyDefinition;
	homeFeedLoader?: () => Promise<{ default: SiteHomeComponent }>;
	chromeSlotLoader?: () => Promise<{
		default: Component<FamilyChromeSlotProps>;
	}>;
}

export interface ThemePack {
	declaration: ThemeDeclaration;
	preloadedSkin?: ThemeSkinModule;
	skinLoader?: () => Promise<ThemeSkinModule>;
}

/**
 * 生产家族单一静态组装表（100% 生产纯净，零开发样例静态导入）：
 * - 家族声明与首页主体加载器均由此同源派生；
 * - 流萤（astro-static）与手账（persistent-slots）平级登记。
 */
export const PUBLIC_FAMILY_PACKS: readonly FamilyPack[] = [
	{
		definition: FIREFLY_FAMILY,
	},
	{
		definition: MACARON_FAMILY,
		homeFeedLoader: () =>
			import("@/components/home-themes/macaron/MacaronJournalHome.svelte"),
	},
] as const;

export const PUBLIC_FAMILY_DEFINITIONS: readonly ThemeFamilyDefinition[] =
	PUBLIC_FAMILY_PACKS.map((pack) => pack.definition);

/**
 * 生产公开主题单一静态组装表：
 * - 纯配色皮肤直接由 ThemeDeclaration + public-skins.css 驱动，无需额外 `skins/<id>/index.ts` 样板文件或冗余 `skinLoader`。
 */
export const PUBLIC_THEME_PACKS: readonly ThemePack[] =
	PUBLIC_THEME_DECLARATIONS.map((declaration) => ({
		declaration,
		preloadedSkin: declaration.skin
			? {
					skinId: declaration.skin,
					legacyVariantAttr: declaration.legacyVariantAttr,
				}
			: undefined,
	}));

export function getPublicFamilyPacks(): readonly FamilyPack[] {
	return PUBLIC_FAMILY_PACKS;
}

export function getPublicFamilyDefinitions(): readonly ThemeFamilyDefinition[] {
	return PUBLIC_FAMILY_DEFINITIONS;
}

export function getPublicFamilyPackById(
	familyId: ThemeFamilyId,
): FamilyPack | undefined {
	return PUBLIC_FAMILY_PACKS.find((pack) => pack.definition.id === familyId);
}

export function getPublicThemePacks(): readonly ThemePack[] {
	return PUBLIC_THEME_PACKS;
}

export function getPublicPreloadedSkinsMap(): Partial<
	Record<ThemeId, ThemeSkinModule>
> {
	const map: Partial<Record<ThemeId, ThemeSkinModule>> = {};
	for (const pack of PUBLIC_THEME_PACKS) {
		if (pack.preloadedSkin) {
			map[pack.declaration.id] = pack.preloadedSkin;
		}
	}
	return map;
}
