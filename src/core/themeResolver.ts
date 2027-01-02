import type {
	FamilyChromeHost,
	FamilyPresentation,
	PageDescriptor,
	PageKind,
	PageRegionVisibility,
	SiteLayoutMode,
	SiteWallpaperAsset,
	ThemeDeclaration,
	ThemeFamilyDefinition,
	ThemeFamilyId,
	ThemeId,
} from "@/themes/contracts";
import { migrateLegacyWallpaperChoice } from "@/themes/wallpaperBinding";

export interface ThemeResolutionInput {
	queryTheme?: string | null;
	storedTheme?: string | null;
	legacyWallpaperId?: string | null;
	defaultThemeId: ThemeId;
	catalog: readonly ThemeDeclaration[];
	wallpapers?: readonly SiteWallpaperAsset[];
	legacyWallpaperDefaultIds?: ReadonlySet<string>;
}

export type ThemeResolutionSource =
	| "query"
	| "storage"
	| "legacy-wallpaper"
	| "default";

export interface ThemeResolutionResult {
	themeId: ThemeId;
	theme: ThemeDeclaration;
	source: ThemeResolutionSource;
	matchedLegacyAlias: boolean;
	shouldPersistQuery: boolean;
}

/**
 * 将原始主题字符串解析为目录中的规范主题 ID（支持旧别名，例如 "native" -> "classic-firefly"）。
 * 无效、空串或不在目录中的值一律返回 null。
 */
export function resolveThemeId(
	raw: unknown,
	catalog: readonly ThemeDeclaration[],
): { theme: ThemeDeclaration; matchedLegacyAlias: boolean } | null {
	if (typeof raw !== "string") return null;
	const candidate = raw.trim();
	if (!candidate) return null;

	const direct = catalog.find((item) => item.id === candidate);
	if (direct) {
		return { theme: direct, matchedLegacyAlias: false };
	}

	const lower = candidate.toLowerCase();
	const legacy = catalog.find((item) =>
		item.legacyIds?.some((alias) => alias.toLowerCase() === lower),
	);
	if (legacy) {
		return { theme: legacy, matchedLegacyAlias: true };
	}

	return null;
}

/**
 * 同源首帧与运行时主题解析纯函数：
 * 严格遵循 docs/site-architecture.md 第 4 节解析顺序：
 * 1. 有效 `?theme=`（含旧别名如 `native`）-> 记忆该偏好；
 * 2. 有效 `lengxi-home-theme` 存储值（含旧别名如 `native`）-> 不覆盖旧键；
 * 3. 可唯一迁移且非历史默认值的旧主壁纸选择 -> 仅当存在正式唯一绑定时迁移；
 * 4. 默认主题（`defaultThemeId`）-> 不擅自覆盖受限或损坏的存储。
 */
export function resolveInitialThemeSelection(
	input: ThemeResolutionInput,
): ThemeResolutionResult {
	const {
		queryTheme,
		storedTheme,
		legacyWallpaperId,
		defaultThemeId,
		catalog,
		wallpapers = [],
		legacyWallpaperDefaultIds,
	} = input;

	const fallbackTheme =
		catalog.find((item) => item.id === defaultThemeId) ?? catalog[0];

	const fromQuery = resolveThemeId(queryTheme, catalog);
	if (fromQuery) {
		return {
			themeId: fromQuery.theme.id,
			theme: fromQuery.theme,
			source: "query",
			matchedLegacyAlias: fromQuery.matchedLegacyAlias,
			shouldPersistQuery: true,
		};
	}

	const fromStorage = resolveThemeId(storedTheme, catalog);
	if (fromStorage) {
		return {
			themeId: fromStorage.theme.id,
			theme: fromStorage.theme,
			source: "storage",
			matchedLegacyAlias: fromStorage.matchedLegacyAlias,
			shouldPersistQuery: false,
		};
	}

	if (legacyWallpaperId && wallpapers.length > 0) {
		const migratedId = migrateLegacyWallpaperChoice(
			legacyWallpaperId,
			catalog,
			wallpapers,
			legacyWallpaperDefaultIds,
		);
		if (migratedId) {
			const migratedTheme = catalog.find((item) => item.id === migratedId);
			if (migratedTheme) {
				return {
					themeId: migratedTheme.id,
					theme: migratedTheme,
					source: "legacy-wallpaper",
					matchedLegacyAlias: false,
					shouldPersistQuery: false,
				};
			}
		}
	}

	return {
		themeId: fallbackTheme.id,
		theme: fallbackTheme,
		source: "default",
		matchedLegacyAlias: false,
		shouldPersistQuery: false,
	};
}

/**
 * 生产家族呈现唯一裁决入口：
 * 将页面原始描述交由对应家族的 `resolvePresentation(page)` 算出最终有效布局、滚动归属与区域可见性；
 * 若遇到未注册家族，安全回退为通用常驻槽位策略（不含任何具体家族名特判）。
 */
export function resolveFamilyPresentation(
	theme: Pick<ThemeDeclaration, "family">,
	page: PageDescriptor,
	families: readonly ThemeFamilyDefinition[],
): FamilyPresentation {
	const familyDef = families.find((item) => item.id === theme.family);
	if (familyDef) {
		return familyDef.resolvePresentation(page);
	}
	const fallbackChromeHost: FamilyChromeHost = "persistent-slots";
	return {
		family: theme.family,
		chromeHost: fallbackChromeHost,
		hasCustomHomeFeed: false,
		effectiveLayout: page.layout,
		scrollOwner: page.scrollOwner,
		regions: { ...page.regions },
	};
}

/** 首帧预计算表键格式：`${PageKind}:${SiteLayoutMode}`，完整保留页面语义种类与布局需求 */
export type FamilyPresentationTableKey = `${PageKind}:${SiteLayoutMode}`;

export interface SerializableFamilyPresentation {
	family: ThemeFamilyId;
	chromeHost: FamilyChromeHost;
	hasCustomHomeFeed: boolean;
	effectiveLayout: SiteLayoutMode;
	scrollOwner: "document" | "workspace";
	regions: PageRegionVisibility;
}

const ALL_PAGE_KINDS: readonly PageKind[] = [
	"home",
	"post",
	"archive",
	"subpage",
	"not-found",
	"chat",
	"exempt",
] as const;

const ALL_SITE_LAYOUTS: readonly SiteLayoutMode[] = [
	"three-col",
	"two-col-left",
	"two-col-right",
	"single",
	"workspace",
] as const;

function buildSyntheticDescriptor(
	kind: PageKind,
	layout: SiteLayoutMode,
): PageDescriptor {
	const isExempt = kind === "exempt";
	const isHome = kind === "home";
	const isWorkspace = layout === "workspace" || kind === "chat";
	const effectiveRequestedLayout: SiteLayoutMode = isWorkspace
		? "workspace"
		: layout;
	const pathname =
		kind === "home"
			? "/"
			: kind === "post"
				? "/posts/sample"
				: kind === "archive"
					? "/archive"
					: kind === "chat"
						? "/chat"
						: kind === "not-found"
							? "/404"
							: kind === "exempt"
								? "/console"
								: "/subpage";

	return {
		pathname,
		kind,
		isHome,
		pageNumber: isHome ? 1 : null,
		isExempt,
		isAdapted: !isExempt,
		layout: effectiveRequestedLayout,
		scrollOwner: isWorkspace ? "workspace" : "document",
		regions: {
			hero:
				isHome &&
				!isExempt &&
				!isWorkspace &&
				effectiveRequestedLayout !== "single",
			topbar: !isExempt,
			leftRail:
				!isExempt &&
				(effectiveRequestedLayout === "three-col" ||
					effectiveRequestedLayout === "two-col-left"),
			rightRail:
				!isExempt &&
				(effectiveRequestedLayout === "three-col" ||
					effectiveRequestedLayout === "two-col-right"),
			footer: !isExempt && !isWorkspace,
			floatingControls: !isExempt && !isWorkspace,
		},
	};
}

/**
 * 在构建/SSR 期直接按 `(PageKind × SiteLayoutMode)` 全矩阵执行各家族的 `resolvePresentation`：
 * - 完整保留 `home` / `post` / `archive` / `subpage` / `not-found` / `chat` / `exempt` 语义维度；
 * - 任意家族按 `page.kind` 定制布局或区域，首帧脚本与运行时均 100% 同源一致，零具体家族名特判。
 */
export function buildFamilyPresentationTable(
	families: readonly ThemeFamilyDefinition[],
): Record<
	ThemeFamilyId,
	Record<FamilyPresentationTableKey, SerializableFamilyPresentation>
> {
	const table: Record<
		string,
		Record<FamilyPresentationTableKey, SerializableFamilyPresentation>
	> = {};

	for (const family of families) {
		const perPair = {} as Record<
			FamilyPresentationTableKey,
			SerializableFamilyPresentation
		>;
		for (const kind of ALL_PAGE_KINDS) {
			for (const layout of ALL_SITE_LAYOUTS) {
				const key: FamilyPresentationTableKey = `${kind}:${layout}`;
				const pres = family.resolvePresentation(
					buildSyntheticDescriptor(kind, layout),
				);
				perPair[key] = {
					family: pres.family,
					chromeHost: pres.chromeHost,
					hasCustomHomeFeed: pres.hasCustomHomeFeed,
					effectiveLayout: pres.effectiveLayout,
					scrollOwner: pres.scrollOwner,
					regions: { ...pres.regions },
				};
			}
		}
		table[family.id] = perPair;
	}

	return table as Record<
		ThemeFamilyId,
		Record<FamilyPresentationTableKey, SerializableFamilyPresentation>
	>;
}

export interface ThemeDocumentAttributeSnapshot {
	set: Record<string, string>;
	remove: string[];
	persistentChromeActive: boolean;
	presentation: FamilyPresentation;
}

/**
 * 计算应用到 `<html>` 根节点的同源属性快照：
 * - 完全由 `resolveFamilyPresentation(theme, page, families)` 驱动，零硬编码具体家族名；
 * - 同时输出有效布局 `data-theme-layout`、首页内容流归属 `data-theme-home-feed` 与五大区域开关 `data-region-*`。
 */
export function buildThemeDocumentAttributes(
	theme: ThemeDeclaration,
	page: PageDescriptor,
	families: readonly ThemeFamilyDefinition[] = [],
): ThemeDocumentAttributeSnapshot {
	const presentation = resolveFamilyPresentation(theme, page, families);
	const persistentChromeActive =
		presentation.chromeHost === "persistent-slots" && page.isAdapted;

	const set: Record<string, string> = {
		"data-home-theme": theme.id,
		"data-site-theme": theme.id,
		"data-theme-family": presentation.family,
		"data-page-kind": page.kind,
		"data-theme-layout": presentation.effectiveLayout,
		"data-scroll-owner": presentation.scrollOwner,
		"data-mj-is-home": page.isHome ? "true" : "false",
		"data-theme-home-feed":
			presentation.hasCustomHomeFeed && page.isHome && page.isAdapted
				? "custom"
				: "native",
		"data-region-hero": presentation.regions.hero ? "on" : "off",
		"data-region-topbar": presentation.regions.topbar ? "on" : "off",
		"data-region-left": presentation.regions.leftRail ? "on" : "off",
		"data-region-right": presentation.regions.rightRail ? "on" : "off",
		"data-region-footer": presentation.regions.footer ? "on" : "off",
	};
	const remove: string[] = [];

	const effectiveSkin =
		presentation.family === theme.family ? theme.skin : undefined;
	if (effectiveSkin) {
		set["data-theme-skin"] = effectiveSkin;
	} else {
		remove.push("data-theme-skin");
	}

	if (persistentChromeActive) {
		set["data-home-theme-active"] = "true";
		set["data-theme-chrome"] = "persistent";
		if (theme.legacyVariantAttr) {
			set["data-macaron-variant"] = theme.legacyVariantAttr;
		} else {
			remove.push("data-macaron-variant");
		}
	} else {
		remove.push(
			"data-home-theme-active",
			"data-theme-chrome",
			"data-macaron-variant",
		);
	}

	return { set, remove, persistentChromeActive, presentation };
}

/**
 * 从同源主题目录与家族定义派生首帧显隐与底色样式，彻底避免在 CSS 中手抄枚举皮肤与主题 ID。
 */
export function buildThemeCatalogCss(
	themes: readonly ThemeDeclaration[],
	defaultThemeId: ThemeId,
	families: readonly ThemeFamilyDefinition[] = [],
): string {
	const defaultTheme = themes.find((t) => t.id === defaultThemeId) ?? themes[0];
	const defaultSkin = defaultTheme?.skin ?? "";
	const persistentFamilies = new Set(
		families
			.filter((f) => f.chromeHost === "persistent-slots")
			.map((f) => f.id),
	);

	const uniqueSkins = Array.from(
		new Set(themes.filter((t) => t.skin).map((t) => t.skin)),
	);

	const skinRules = [
		...(defaultSkin
			? [
					`html:not([data-theme-skin]) [data-skin-only]:not([data-skin-only="${defaultSkin}"])`,
				]
			: []),
		...uniqueSkins.map(
			(skin) =>
				`html[data-theme-skin="${skin}"] [data-skin-only]:not([data-skin-only="${skin}"])`,
		),
	];

	const themeIdRules = [
		`html:not([data-home-theme]) [data-theme-id-only]:not([data-theme-id-only="${defaultThemeId}"])`,
		...themes.map(
			(theme) =>
				`html[data-home-theme="${theme.id}"] [data-theme-id-only]:not([data-theme-id-only="${theme.id}"])`,
		),
	];

	// 按部件槽位独立派生显隐规则（A3）：每款皮肤只需声明被覆盖的部件，省略槽位自动独立回退至 "default"
	const partSlots = Array.from(
		new Set(
			themes.flatMap((theme) =>
				theme.visualParts ? Object.keys(theme.visualParts) : [],
			),
		),
	);
	const skinPartsMap = new Map<string, Readonly<Record<string, string>>>();
	for (const theme of themes) {
		if (theme.skin && !skinPartsMap.has(theme.skin)) {
			skinPartsMap.set(theme.skin, theme.visualParts ?? {});
		}
	}
	const partSlotRules: string[] = [];
	for (const slot of partSlots) {
		const defaultVariant =
			(defaultSkin ? skinPartsMap.get(defaultSkin)?.[slot] : undefined) ??
			"default";
		partSlotRules.push(
			`html:not([data-theme-skin]) [data-part-slot="${slot}"]:not([data-part-variant="${defaultVariant}"])`,
		);
		for (const skin of uniqueSkins) {
			const variant = skinPartsMap.get(skin)?.[slot] ?? "default";
			partSlotRules.push(
				`html[data-theme-skin="${skin}"] [data-part-slot="${slot}"]:not([data-part-variant="${variant}"])`,
			);
		}
	}

	const surfaceRules = themes
		.filter((t) => {
			if (t.id === defaultThemeId) return false;
			if (families.length === 0) return true;
			return persistentFamilies.has(t.family);
		})
		.map(
			(t) =>
				`html[data-home-theme="${t.id}"][data-theme-chrome="persistent"]:not([data-chat-page]),html[data-home-theme="${t.id}"][data-theme-chrome="persistent"]:not([data-chat-page]) body{background-color:${t.surfaceLight}!important;}` +
				`html.dark[data-home-theme="${t.id}"][data-theme-chrome="persistent"]:not([data-chat-page]),html.dark[data-home-theme="${t.id}"][data-theme-chrome="persistent"]:not([data-chat-page]) body{background-color:${t.surfaceDark}!important;}`,
		);

	return [
		`${skinRules.join(",")}{display:none!important;}`,
		`${themeIdRules.join(",")}{display:none!important;}`,
		...(partSlotRules.length > 0
			? [`${partSlotRules.join(",")}{display:none!important;}`]
			: []),
		...surfaceRules,
	].join("\n");
}
