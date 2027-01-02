import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	extractDeclaredPageHint,
	getSerializableRouteDescriptorConfig,
	resolvePageDescriptor,
} from "../../src/core/pageDescriptor";
import {
	buildFamilyPresentationTable,
	buildThemeCatalogCss,
	buildThemeDocumentAttributes,
	resolveFamilyPresentation,
	resolveInitialThemeSelection,
	resolveThemeId,
} from "../../src/core/themeResolver";
import type {
	SiteWallpaperAsset,
	ThemeDeclaration,
	ThemeFamilyDefinition,
} from "../../src/themes/contracts";
import { DEV_EXTENSION_THEME_DECLARATIONS } from "../../src/themes/dev/declarations";
import { FIREFLY_FAMILY } from "../../src/themes/families/firefly/family";
import { MACARON_FAMILY } from "../../src/themes/families/macaron/family";
import {
	DEFAULT_PUBLIC_THEME_ID,
	getThemeCatalog,
	PUBLIC_THEME_DECLARATIONS,
	SITE_WALLPAPER_ASSETS,
	THEME_COMPATIBILITY_ENTRIES,
} from "../../src/themes/registry";
import {
	buildWallpaperReverseLookupRecord,
	getWallpapersForTheme,
	LEGACY_HERO_WALLPAPER_DEFAULT_IDS,
	migrateLegacyWallpaperChoice,
	resolveThemesForWallpaper,
	resolveUniqueThemeByWallpaperId,
	resolveWallpaperForTheme,
	resolveWallpaperSelectionAction,
	validateWallpaperBindings,
} from "../../src/themes/wallpaperBinding";

describe("Theme Catalog & Alias Resolution", () => {
	it("preserves all 5 public theme IDs with macaron-journal as default and firefly/macaron as equal families", () => {
		const ids = PUBLIC_THEME_DECLARATIONS.map((t) => t.id);
		assert.deepEqual(ids, [
			"macaron-journal",
			"macaron-v01",
			"theme-ocean-soda",
			"theme-cyber-vapor",
			"classic-firefly",
		]);
		assert.equal(DEFAULT_PUBLIC_THEME_ID, "macaron-journal");
		const firefly = PUBLIC_THEME_DECLARATIONS.find(
			(t) => t.id === "classic-firefly",
		);
		assert.equal(firefly?.family, "firefly");
		assert.equal(firefly?.skin, "firefly");
		assert.ok(firefly?.legacyIds?.includes("native"));
	});

	it("resolves direct IDs, legacy native alias, and rejects unknown or empty values", () => {
		for (const item of PUBLIC_THEME_DECLARATIONS) {
			const hit = resolveThemeId(item.id, PUBLIC_THEME_DECLARATIONS);
			assert.equal(hit?.theme.id, item.id);
			assert.equal(hit?.matchedLegacyAlias, false);
		}
		const nativeHit = resolveThemeId("native", PUBLIC_THEME_DECLARATIONS);
		assert.equal(nativeHit?.theme.id, "classic-firefly");
		assert.equal(nativeHit?.matchedLegacyAlias, true);

		const nativeUpper = resolveThemeId(" NATIVE ", PUBLIC_THEME_DECLARATIONS);
		assert.equal(nativeUpper?.theme.id, "classic-firefly");

		assert.equal(
			resolveThemeId("non-existent", PUBLIC_THEME_DECLARATIONS),
			null,
		);
		assert.equal(resolveThemeId("", PUBLIC_THEME_DECLARATIONS), null);
		assert.equal(resolveThemeId(null, PUBLIC_THEME_DECLARATIONS), null);
	});

	it("follows strict priority: query > storage > migratable legacy wallpaper > default without overwriting invalid storage", () => {
		const fromQuery = resolveInitialThemeSelection({
			queryTheme: "theme-ocean-soda",
			storedTheme: "macaron-v01",
			defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
			catalog: PUBLIC_THEME_DECLARATIONS,
		});
		assert.equal(fromQuery.themeId, "theme-ocean-soda");
		assert.equal(fromQuery.source, "query");
		assert.equal(fromQuery.shouldPersistQuery, true);

		const fromLegacyQuery = resolveInitialThemeSelection({
			queryTheme: "native",
			storedTheme: "macaron-v01",
			defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
			catalog: PUBLIC_THEME_DECLARATIONS,
		});
		assert.equal(fromLegacyQuery.themeId, "classic-firefly");
		assert.equal(fromLegacyQuery.matchedLegacyAlias, true);
		assert.equal(fromLegacyQuery.shouldPersistQuery, true);

		const fromStorage = resolveInitialThemeSelection({
			queryTheme: "invalid-param",
			storedTheme: "native",
			defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
			catalog: PUBLIC_THEME_DECLARATIONS,
		});
		assert.equal(fromStorage.themeId, "classic-firefly");
		assert.equal(fromStorage.source, "storage");
		assert.equal(fromStorage.shouldPersistQuery, false);

		const fromDefault = resolveInitialThemeSelection({
			queryTheme: null,
			storedTheme: "corrupted-value",
			defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
			catalog: PUBLIC_THEME_DECLARATIONS,
		});
		assert.equal(fromDefault.themeId, "macaron-journal");
		assert.equal(fromDefault.source, "default");
		assert.equal(fromDefault.shouldPersistQuery, false);
	});

	it("produces deterministic document attributes for both first-frame and runtime across routes", () => {
		const homePage = resolvePageDescriptor("/");
		const page2 = resolvePageDescriptor("/2/");
		const pageZero = resolvePageDescriptor("/0/");
		const notFound = resolvePageDescriptor("/404/");
		const notFoundHtml = resolvePageDescriptor("/404.html");
		const missingUrlAs404 = resolvePageDescriptor("/non-existent-route-r01/", {
			kind: "not-found",
			layout: "single",
		});
		const numericMissingAs404 = resolvePageDescriptor("/99999/", {
			kind: "not-found",
			layout: "single",
		});
		const chatPage = resolvePageDescriptor("/chat/");
		const postPage = resolvePageDescriptor("/posts/demo-article/");
		const exemptConsole = resolvePageDescriptor("/console/");
		const exemptAdmin = resolvePageDescriptor("/admin/wallpaper-theme/");
		const exemptEmbed = resolvePageDescriptor("/dynamic/comments/");

		assert.equal(homePage.isHome, true);
		assert.equal(homePage.pageNumber, 1);
		assert.equal(page2.isHome, true);
		assert.equal(page2.pageNumber, 2);
		assert.equal(pageZero.isHome, false);
		assert.equal(pageZero.pageNumber, null);
		assert.equal(notFound.isHome, false);
		assert.equal(notFound.layout, "single");
		assert.equal(notFound.kind, "not-found");
		assert.equal(notFoundHtml.isHome, false);
		assert.equal(notFoundHtml.layout, "single");
		assert.equal(notFoundHtml.kind, "not-found");
		assert.equal(missingUrlAs404.kind, "not-found");
		assert.equal(missingUrlAs404.layout, "single");
		assert.equal(missingUrlAs404.isHome, false);
		assert.equal(numericMissingAs404.kind, "not-found");
		assert.equal(numericMissingAs404.layout, "single");
		assert.equal(numericMissingAs404.isHome, false);
		assert.equal(chatPage.layout, "workspace");
		assert.equal(chatPage.scrollOwner, "workspace");
		assert.equal(postPage.kind, "post");
		assert.equal(postPage.isHome, false);
		assert.equal(exemptConsole.isExempt, true);
		assert.equal(exemptConsole.isAdapted, false);
		assert.equal(exemptAdmin.isExempt, true);
		assert.equal(exemptEmbed.isExempt, true);

		const publicFamilies: readonly ThemeFamilyDefinition[] = [
			FIREFLY_FAMILY,
			MACARON_FAMILY,
		];
		const macaron = PUBLIC_THEME_DECLARATIONS[0];
		const firefly = PUBLIC_THEME_DECLARATIONS[4];

		const macaronChatAttrs = buildThemeDocumentAttributes(
			macaron,
			chatPage,
			publicFamilies,
		);
		assert.equal(macaronChatAttrs.set["data-home-theme-active"], "true");
		assert.equal(macaronChatAttrs.set["data-theme-layout"], "workspace");
		assert.equal(macaronChatAttrs.set["data-scroll-owner"], "workspace");
		assert.equal(macaronChatAttrs.set["data-mj-is-home"], "false");
		assert.equal(macaronChatAttrs.set["data-region-hero"], "off");
		assert.equal(macaronChatAttrs.set["data-region-left"], "off");
		assert.equal(macaronChatAttrs.set["data-region-right"], "off");
		assert.equal(macaronChatAttrs.set["data-region-footer"], "off");
		assert.equal(macaronChatAttrs.set["data-region-topbar"], "on");

		const macaronExemptAttrs = buildThemeDocumentAttributes(
			macaron,
			exemptConsole,
			publicFamilies,
		);
		assert.equal(macaronExemptAttrs.persistentChromeActive, false);
		assert.ok(macaronExemptAttrs.remove.includes("data-home-theme-active"));

		const fireflyHomeAttrs = buildThemeDocumentAttributes(
			firefly,
			homePage,
			publicFamilies,
		);
		assert.equal(fireflyHomeAttrs.set["data-theme-family"], "firefly");
		assert.equal(fireflyHomeAttrs.set["data-theme-skin"], "firefly");
		assert.equal(fireflyHomeAttrs.set["data-theme-home-feed"], "native");
		assert.equal(fireflyHomeAttrs.persistentChromeActive, false);

		// First-frame serialized presentation table matches runtime resolveFamilyPresentation 100%
		const firstFrameTable = buildFamilyPresentationTable(publicFamilies);
		const macaronHomePres = resolveFamilyPresentation(
			macaron,
			homePage,
			publicFamilies,
		);
		assert.deepEqual(
			firstFrameTable.macaron["home:three-col"].regions,
			macaronHomePres.regions,
		);
		assert.equal(
			firstFrameTable.macaron["home:three-col"].effectiveLayout,
			macaronHomePres.effectiveLayout,
		);
		assert.equal(
			firstFrameTable.firefly["home:three-col"].chromeHost,
			"astro-static",
		);
		assert.equal(
			firstFrameTable.firefly["home:three-col"].hasCustomHomeFeed,
			false,
		);

		const routeCfg = getSerializableRouteDescriptorConfig();
		assert.equal(routeCfg.enableAllSubpages, true);
		assert.ok(routeCfg.exemptRoutes.length >= 4);

		// Regression guard (R02b P0): leaving 404 via Swup replaces #swup-container (no declared attrs)
		// while <html> still carries stale data-page-kind-declared="not-found"; container must win.
		const hintAfterSwupToHome = extractDeclaredPageHint(
			{ kind: null, layout: null },
			{ kind: "not-found", layout: "single" },
		);
		assert.equal(hintAfterSwupToHome, undefined);
		const recoveredHome = resolvePageDescriptor("/", hintAfterSwupToHome);
		assert.equal(recoveredHome.kind, "home");
		assert.equal(recoveredHome.layout, "three-col");
		assert.equal(recoveredHome.isHome, true);

		// Standalone page without #swup-container still reads root declared hint
		const standalone404Hint = extractDeclaredPageHint(null, {
			kind: "not-found",
			layout: "single",
		});
		assert.deepEqual(standalone404Hint, {
			kind: "not-found",
			layout: "single",
		});
	});

	it("keeps dev extensions isolated from production catalog and records compatibility removal conditions", () => {
		assert.equal(getThemeCatalog().length, 5);
		assert.equal(
			getThemeCatalog().some((item) => item.devOnly),
			false,
		);
		assert.equal(getThemeCatalog(DEV_EXTENSION_THEME_DECLARATIONS).length, 8);

		assert.ok(THEME_COMPATIBILITY_ENTRIES.length >= 4);
		for (const entry of THEME_COMPATIBILITY_ENTRIES) {
			assert.ok(entry.removalCondition.trim().length > 0);
		}
	});

	it("derives visibility and surface CSS from the single theme declaration source and family chromeHost", () => {
		const css = buildThemeCatalogCss(
			PUBLIC_THEME_DECLARATIONS,
			DEFAULT_PUBLIC_THEME_ID,
			[FIREFLY_FAMILY, MACARON_FAMILY],
		);
		assert.ok(css.includes('[data-skin-only="zakka-paper"]'));
		assert.ok(css.includes('[data-skin-only="cyber-vapor"]'));
		assert.ok(css.includes('[data-theme-id-only="classic-firefly"]'));
		assert.ok(
			css.includes(
				'html[data-home-theme="theme-ocean-soda"][data-theme-chrome="persistent"]:not([data-chat-page])',
			),
		);
		assert.equal(
			css.includes(
				'html[data-home-theme="classic-firefly"][data-theme-chrome="persistent"]',
			),
			false,
		);
	});
});

describe("Flexible Many-to-Many Site Wallpaper Engine", () => {
	it("validates the 5 public themes initial 1-per-theme color-matched wallpaper assignments", () => {
		const result = validateWallpaperBindings(
			PUBLIC_THEME_DECLARATIONS,
			SITE_WALLPAPER_ASSETS,
		);
		assert.equal(result.valid, true);
		assert.equal(result.issues.length, 0);
		assert.equal(result.themeToDefaultWallpaper.size, 5);

		// Each of the 5 public themes resolves both desktop and mobile crops
		for (const theme of PUBLIC_THEME_DECLARATIONS) {
			const desktop = resolveWallpaperForTheme(
				theme.id,
				"desktop",
				PUBLIC_THEME_DECLARATIONS,
				SITE_WALLPAPER_ASSETS,
			);
			const mobile = resolveWallpaperForTheme(
				theme.id,
				"mobile",
				PUBLIC_THEME_DECLARATIONS,
				SITE_WALLPAPER_ASSETS,
			);
			assert.equal(desktop.status, "resolved");
			assert.ok(desktop.src?.startsWith("/wallpapers/"));
			assert.equal(mobile.status, "resolved");
			assert.ok(mobile.src?.startsWith("/wallpapers/"));
		}

		// Unique reverse lookup works for current 1-to-1 initial assignment
		assert.equal(
			resolveUniqueThemeByWallpaperId(
				"ocean-sky",
				PUBLIC_THEME_DECLARATIONS,
				SITE_WALLPAPER_ASSETS,
			),
			"theme-ocean-soda",
		);
		// None of the 5 legacy macaron Hero wallpaper keys silently force cross-theme migration on reload
		for (const legacyHeroKey of LEGACY_HERO_WALLPAPER_DEFAULT_IDS) {
			assert.equal(
				migrateLegacyWallpaperChoice(
					legacyHeroKey,
					PUBLIC_THEME_DECLARATIONS,
					SITE_WALLPAPER_ASSETS,
				),
				null,
				`Legacy Hero key "${legacyHeroKey}" must not silently migrate theme on reload`,
			);
		}
		// Non-Hero explicit unique wallpaper choice still migrates cleanly when uniquely owned
		assert.equal(
			migrateLegacyWallpaperChoice(
				"ocean-sky",
				PUBLIC_THEME_DECLARATIONS,
				SITE_WALLPAPER_ASSETS,
			),
			"theme-ocean-soda",
		);
	});

	it("supports 1-to-many (multiple wallpapers per theme) and many-to-many (shared wallpaper across themes)", () => {
		const m2nAssets: readonly SiteWallpaperAsset[] = [
			{
				id: "wp-zakka-1",
				label: "手账图 1",
				desktopSrc: "/wallpapers/desktop/z1.webp",
				mobileSrc: "/wallpapers/mobile/z1m.webp",
				fallbackColor: "#F6EFE4",
				darkFallbackColor: "#1A1620",
			},
			{
				id: "wp-shared",
				label: "共用壁纸",
				desktopSrc: "/wallpapers/desktop/shared.webp",
				fallbackColor: "#EFF7FC",
				darkFallbackColor: "#111B26",
			},
			{
				id: "wp-soda-only",
				label: "汽水专属",
				desktopSrc: "/wallpapers/desktop/soda.webp",
				fallbackColor: "#EFF7FC",
				darkFallbackColor: "#111B26",
				legacyIds: ["old-soda"],
			},
		];

		const m2nThemes: readonly ThemeDeclaration[] = [
			{
				...PUBLIC_THEME_DECLARATIONS[0],
				wallpapers: {
					defaultWallpaperId: "wp-zakka-1",
					wallpaperIds: ["wp-zakka-1", "wp-shared"],
				},
			},
			{
				...PUBLIC_THEME_DECLARATIONS[2],
				wallpapers: {
					defaultWallpaperId: "wp-soda-only",
					wallpaperIds: ["wp-soda-only", "wp-shared"],
				},
			},
		];

		const validation = validateWallpaperBindings(m2nThemes, m2nAssets);
		assert.equal(validation.valid, true);
		assert.equal(
			getWallpapersForTheme("macaron-journal", m2nThemes, m2nAssets).length,
			2,
		);
		assert.deepEqual(
			resolveThemesForWallpaper("wp-shared", m2nThemes, m2nAssets),
			["macaron-journal", "theme-ocean-soda"],
		);
		// Shared wallpaper is not uniquely owned by one theme
		assert.equal(
			resolveUniqueThemeByWallpaperId("wp-shared", m2nThemes, m2nAssets),
			null,
		);
		// Clicking shared wallpaper while on macaron-journal switches wallpaper in-place without switching theme
		const inThemeAction = resolveWallpaperSelectionAction({
			currentThemeId: "macaron-journal",
			clickedWallpaperId: "wp-shared",
			themes: m2nThemes,
			assets: m2nAssets,
		});
		assert.deepEqual(inThemeAction, {
			action: "switch-wallpaper-in-theme",
			themeId: "macaron-journal",
			wallpaperId: "wp-shared",
		});

		// Clicking soda-only wallpaper while on macaron-journal switches theme and wallpaper
		const crossThemeAction = resolveWallpaperSelectionAction({
			currentThemeId: "macaron-journal",
			clickedWallpaperId: "wp-soda-only",
			themes: m2nThemes,
			assets: m2nAssets,
		});
		assert.deepEqual(crossThemeAction, {
			action: "switch-theme-and-wallpaper",
			themeId: "theme-ocean-soda",
			wallpaperId: "wp-soda-only",
		});

		// Resolving preferred wallpaper inside theme uses mobile fallback when mobileSrc absent
		const preferredSharedMobile = resolveWallpaperForTheme(
			"macaron-journal",
			"mobile",
			m2nThemes,
			m2nAssets,
			"wp-shared",
		);
		assert.equal(preferredSharedMobile.status, "resolved");
		assert.equal(preferredSharedMobile.src, "/wallpapers/desktop/shared.webp");
		assert.equal(preferredSharedMobile.usedDeviceFallback, true);

		// Failed asset falls back to same-theme stable surface color
		const failed = resolveWallpaperForTheme(
			"macaron-journal",
			"desktop",
			m2nThemes,
			m2nAssets,
			"wp-shared",
			new Set(["wp-shared"]),
		);
		assert.equal(failed.status, "fallback-color");
		assert.equal(failed.src, null);
		assert.equal(failed.fallbackColor, "#EFF7FC");

		// First-frame reverse lookup omits shared wallpapers and keeps unique ones
		const firstFrame = buildWallpaperReverseLookupRecord(m2nThemes, m2nAssets);
		assert.equal(firstFrame["wp-shared"], undefined);
		assert.equal(firstFrame["wp-soda-only"], "theme-ocean-soda");
		assert.equal(firstFrame["old-soda"], "theme-ocean-soda");
	});

	it("rejects invalid desktopSrc, duplicate asset IDs, missing assets, and enforces formal ID priority over legacyIds", () => {
		assert.ok(LEGACY_HERO_WALLPAPER_DEFAULT_IDS.includes("sakura-slope"));

		const badAssets: readonly SiteWallpaperAsset[] = [
			{
				id: "wp-invalid-src",
				label: "非法路径",
				desktopSrc: "relative/not-allowed.webp",
				fallbackColor: "#ffffff",
				legacyIds: ["old-invalid"],
			},
			{
				id: "wp-dup-asset",
				label: "重复资产 1",
				desktopSrc: "/wallpapers/desktop/a.webp",
				fallbackColor: "#ffffff",
			},
			{
				id: "wp-dup-asset",
				label: "重复资产 2",
				desktopSrc: "/wallpapers/desktop/b.webp",
				fallbackColor: "#ffffff",
			},
		];
		const badThemes: readonly ThemeDeclaration[] = [
			{
				...PUBLIC_THEME_DECLARATIONS[0],
				wallpapers: {
					defaultWallpaperId: "wp-invalid-src",
					wallpaperIds: ["wp-invalid-src"],
				},
			},
			{
				...PUBLIC_THEME_DECLARATIONS[1],
				wallpapers: {
					defaultWallpaperId: "wp-dup-asset",
					wallpaperIds: ["wp-dup-asset"],
				},
			},
			{
				...PUBLIC_THEME_DECLARATIONS[3],
				wallpapers: {
					defaultWallpaperId: "wp-missing",
					wallpaperIds: ["wp-missing"],
				},
			},
		];
		const badRes = validateWallpaperBindings(badThemes, badAssets);
		assert.equal(badRes.valid, false);
		assert.ok(badRes.issues.some((i) => i.code === "invalid-wallpaper-src"));
		assert.ok(badRes.issues.some((i) => i.code === "duplicate-wallpaper-id"));
		assert.ok(badRes.issues.some((i) => i.code === "missing-wallpaper-asset"));
		assert.equal(
			resolveUniqueThemeByWallpaperId("wp-invalid-src", badThemes, badAssets),
			null,
		);
		assert.equal(
			resolveUniqueThemeByWallpaperId("old-invalid", badThemes, badAssets),
			null,
		);
		assert.equal(
			resolveUniqueThemeByWallpaperId("wp-dup-asset", badThemes, badAssets),
			null,
		);

		// Formal asset ID takes precedence over another asset's legacyId in both runtime and first-frame lookup
		const collidingAssets: readonly SiteWallpaperAsset[] = [
			{
				id: "wp-shared-key",
				label: "正式 ID 资产",
				desktopSrc: "/wallpapers/desktop/formal.webp",
				fallbackColor: "#ffffff",
			},
			{
				id: "wp-other",
				label: "旧别名碰撞资产",
				desktopSrc: "/wallpapers/desktop/other.webp",
				fallbackColor: "#ffffff",
				legacyIds: ["wp-shared-key"],
			},
		];
		const collidingThemes: readonly ThemeDeclaration[] = [
			{
				...PUBLIC_THEME_DECLARATIONS[0],
				wallpapers: {
					defaultWallpaperId: "wp-shared-key",
					wallpaperIds: ["wp-shared-key"],
				},
			},
			{
				...PUBLIC_THEME_DECLARATIONS[2],
				wallpapers: {
					defaultWallpaperId: "wp-other",
					wallpaperIds: ["wp-other"],
				},
			},
		];
		assert.equal(
			resolveUniqueThemeByWallpaperId(
				"wp-shared-key",
				collidingThemes,
				collidingAssets,
			),
			"macaron-journal",
		);
		const firstFrameLookup = buildWallpaperReverseLookupRecord(
			collidingThemes,
			collidingAssets,
		);
		assert.equal(firstFrameLookup["wp-shared-key"], "macaron-journal");
	});

	it("enables compact hero on non-home regular macaron pages while keeping workspace, single, exempt, and firefly untouched", () => {
		const publicFamilies: readonly ThemeFamilyDefinition[] = [
			FIREFLY_FAMILY,
			MACARON_FAMILY,
		];
		const macaron = PUBLIC_THEME_DECLARATIONS[0];
		const firefly = PUBLIC_THEME_DECLARATIONS[4];
		const firstFrameTable = buildFamilyPresentationTable(publicFamilies);

		for (const route of ["/archive/", "/friends/", "/posts/demo-article/"]) {
			const page = resolvePageDescriptor(route);
			const attrs = buildThemeDocumentAttributes(macaron, page, publicFamilies);
			assert.equal(attrs.set["data-mj-is-home"], "false");
			assert.equal(attrs.set["data-region-hero"], "on");
			assert.equal(
				firstFrameTable.macaron[`${page.kind}:${page.layout}`]?.regions.hero,
				true,
			);

			const fireflyAttrs = buildThemeDocumentAttributes(
				firefly,
				page,
				publicFamilies,
			);
			assert.equal(fireflyAttrs.set["data-region-hero"], "off");
		}

		const notFoundAttrs = buildThemeDocumentAttributes(
			macaron,
			resolvePageDescriptor("/404/"),
			publicFamilies,
		);
		assert.equal(notFoundAttrs.set["data-region-hero"], "off");

		const chatAttrs = buildThemeDocumentAttributes(
			macaron,
			resolvePageDescriptor("/chat/"),
			publicFamilies,
		);
		assert.equal(chatAttrs.set["data-region-hero"], "off");

		const exemptAttrs = buildThemeDocumentAttributes(
			macaron,
			resolvePageDescriptor("/console/"),
			publicFamilies,
		);
		assert.equal(exemptAttrs.set["data-region-hero"], "off");
	});
});
