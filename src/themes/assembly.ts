import type { Component } from "svelte";
import type {
	FamilyChromeSlotProps,
	FamilyPresentation,
	PageDescriptor,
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

export interface ThemeAssemblyIntegrityResult {
	valid: boolean;
	errors: string[];
}

const HOME_THREE_COL_PROBE: PageDescriptor = {
	pathname: "/",
	kind: "home",
	isHome: true,
	pageNumber: 1,
	isExempt: false,
	isAdapted: true,
	layout: "three-col",
	scrollOwner: "document",
	regions: {
		hero: true,
		topbar: true,
		leftRail: true,
		rightRail: true,
		footer: true,
		floatingControls: true,
	},
};

/**
 * 静态组装表可达性校验（纯函数，允许跨主题共享皮肤、继承及无独立皮肤声明的家族，不做机械行数相等校验）：
 * 1. 校验家族与主题 ID 无重复；
 * 2. 校验每个家族 `resolvePresentation` 返回的 `family` 与自身 `definition.id` 一致；
 * 3. 校验每个 ThemePack 的 family 均在 familyPacks 中可解析；
 * 4. 校验任意需要自定义首页主体（hasCustomHomeFeed === true）的家族具备 homeFeedLoader（不限定 chromeHost）；
 * 5. 校验每个声明了 skin 的 ThemePack 具备可达皮肤源（匹配 preloadedSkin 或提供 skinLoader）；
 * 6. 校验 preloadedSkin.legacyVariantAttr 若存在则与 declaration.legacyVariantAttr 一致。
 */
export function validateThemeAssemblyIntegrity(
	familyPacks: readonly FamilyPack[],
	themePacks: readonly ThemePack[],
): ThemeAssemblyIntegrityResult {
	const errors: string[] = [];
	const familyMap = new Map<string, FamilyPack>();

	for (const pack of familyPacks) {
		const familyId = pack.definition?.id;
		if (!familyId) {
			errors.push("FamilyPack is missing definition.id");
			continue;
		}
		if (familyMap.has(familyId)) {
			errors.push(`Duplicate family id: "${familyId}"`);
			continue;
		}
		familyMap.set(familyId, pack);

		let resolved: FamilyPresentation | null = null;
		if (typeof pack.definition.resolvePresentation === "function") {
			try {
				resolved = pack.definition.resolvePresentation(HOME_THREE_COL_PROBE);
			} catch (err) {
				errors.push(
					`Family "${familyId}" resolvePresentation threw on home:three-col probe: ${String(err)}`,
				);
			}
		}

		if (resolved && resolved.family !== familyId) {
			errors.push(
				`Family "${familyId}" resolvePresentation returned mismatched family "${resolved.family}"`,
			);
		}

		const needsCustomHomeFeed =
			pack.definition.hasCustomHomeFeed === true ||
			resolved?.hasCustomHomeFeed === true;

		if (needsCustomHomeFeed && typeof pack.homeFeedLoader !== "function") {
			errors.push(
				`Family "${familyId}" requires custom home feed but is missing homeFeedLoader`,
			);
		}
	}

	const seenThemeIds = new Set<string>();

	for (const pack of themePacks) {
		const decl = pack.declaration;
		const themeId = decl?.id;
		if (!themeId) {
			errors.push("ThemePack is missing declaration.id");
			continue;
		}
		if (seenThemeIds.has(themeId)) {
			errors.push(`Duplicate theme id: "${themeId}"`);
			continue;
		}
		seenThemeIds.add(themeId);

		if (!familyMap.has(decl.family)) {
			errors.push(
				`Theme "${themeId}" references unknown family "${decl.family}"`,
			);
		}

		const declaredSkin = decl.skin;
		if (declaredSkin !== undefined) {
			const hasMatchingPreloadedSkin =
				Boolean(pack.preloadedSkin) &&
				pack.preloadedSkin?.skinId === declaredSkin;
			const hasSkinLoader = typeof pack.skinLoader === "function";

			if (pack.preloadedSkin && pack.preloadedSkin.skinId !== declaredSkin) {
				errors.push(
					`Theme "${themeId}" preloadedSkin.skinId ("${pack.preloadedSkin.skinId}") does not match declaration.skin ("${declaredSkin}")`,
				);
			} else if (!hasMatchingPreloadedSkin && !hasSkinLoader) {
				errors.push(
					`Theme "${themeId}" declares skin "${declaredSkin}" but provides neither matching preloadedSkin nor skinLoader`,
				);
			}
		}

		if (
			pack.preloadedSkin?.legacyVariantAttr !== undefined &&
			pack.preloadedSkin.legacyVariantAttr !== decl.legacyVariantAttr
		) {
			errors.push(
				`Theme "${themeId}" preloadedSkin.legacyVariantAttr ("${pack.preloadedSkin.legacyVariantAttr}") does not match declaration.legacyVariantAttr ("${String(decl.legacyVariantAttr)}")`,
			);
		}
	}

	return {
		valid: errors.length === 0,
		errors,
	};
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
