import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvePageDescriptor } from "../../src/core/pageDescriptor";
import {
	buildFamilyPresentationTable,
	buildThemeCatalogCss,
	buildThemeDocumentAttributes,
	resolveFamilyPresentation,
	resolveInitialThemeSelection,
} from "../../src/core/themeResolver";
import type {
	ThemeDeclaration,
	ThemeFamilyDefinition,
} from "../../src/themes/contracts";
import {
	DEV_EXTENSION_THEME_DECLARATIONS,
	DEV_FAMILY_DEFINITIONS,
} from "../../src/themes/dev/declarations";
import { CINEMA_FAMILY } from "../../src/themes/families/cinema/family";
import { FIREFLY_FAMILY } from "../../src/themes/families/firefly/family";
import { MACARON_FAMILY } from "../../src/themes/families/macaron/family";
import {
	DEFAULT_PUBLIC_THEME_ID,
	getThemeCatalog,
	PUBLIC_THEME_DECLARATIONS,
	SITE_WALLPAPER_ASSETS,
} from "../../src/themes/registry";
import {
	buildWallpaperReverseLookupRecord,
	resolveWallpaperForTheme,
	resolveWallpaperSelectionAction,
	validateWallpaperBindings,
} from "../../src/themes/wallpaperBinding";

const ALL_DEV_FAMILIES: readonly ThemeFamilyDefinition[] = [
	FIREFLY_FAMILY,
	MACARON_FAMILY,
	CINEMA_FAMILY,
];

describe("A1 & A2: Production Family Definitions, Static Assembly & Unknown 4th Family", () => {
	it("defines firefly, macaron, and cinema families cleanly with zero production catalog leakage", () => {
		assert.equal(FIREFLY_FAMILY.id, "firefly");
		assert.equal(FIREFLY_FAMILY.chromeHost, "astro-static");
		assert.equal(FIREFLY_FAMILY.hasCustomHomeFeed, false);
		assert.equal(MACARON_FAMILY.id, "macaron");
		assert.equal(MACARON_FAMILY.chromeHost, "persistent-slots");
		assert.equal(MACARON_FAMILY.hasCustomHomeFeed, true);
		assert.equal(CINEMA_FAMILY.id, "cinema");
		assert.equal(CINEMA_FAMILY.chromeHost, "persistent-slots");
		assert.equal(CINEMA_FAMILY.hasCustomHomeFeed, true);

		// Production catalog stays strictly 5 public themes and default stays macaron-journal
		const prodCatalog = getThemeCatalog();
		assert.equal(prodCatalog.length, 5);
		assert.equal(
			prodCatalog.some((t) => t.devOnly),
			false,
		);
		assert.equal(DEFAULT_PUBLIC_THEME_ID, "macaron-journal");

		// Dev catalog explicitly merges pure dev declarations
		assert.equal(DEV_FAMILY_DEFINITIONS.length, 1);
		const devCatalog = getThemeCatalog(DEV_EXTENSION_THEME_DECLARATIONS);
		assert.equal(devCatalog.length, 8);
		assert.deepEqual(
			DEV_EXTENSION_THEME_DECLARATIONS.map((t) => [t.id, t.family, t.devOnly]),
			[
				["dev-firefly-dusk", "firefly", true],
				["dev-macaron-matcha", "macaron", true],
				["dev-cinema-noir", "cinema", true],
			],
		);
	});

	it("drives layout and regions from family definitions without hardcoding family names (including a 4th unknown family and per-PageKind rules)", () => {
		const devCatalog = getThemeCatalog(DEV_EXTENSION_THEME_DECLARATIONS);
		const validation = validateWallpaperBindings(
			devCatalog,
			SITE_WALLPAPER_ASSETS,
		);
		assert.equal(validation.valid, true);

		const homePage = resolvePageDescriptor("/");
		const postPage = resolvePageDescriptor("/posts/demo/");
		const chatPage = resolvePageDescriptor("/chat/");

		// 1. Firefly branch shares family "firefly" with classic-firefly
		const fireflyDusk = devCatalog.find((t) => t.id === "dev-firefly-dusk");
		const classicFirefly = devCatalog.find((t) => t.id === "classic-firefly");
		assert.ok(fireflyDusk && classicFirefly);
		assert.equal(fireflyDusk.family, classicFirefly.family);
		const duskHome = buildThemeDocumentAttributes(
			fireflyDusk,
			homePage,
			ALL_DEV_FAMILIES,
		);
		assert.equal(duskHome.set["data-theme-family"], "firefly");
		assert.equal(duskHome.set["data-theme-skin"], "firefly-dusk");
		assert.equal(duskHome.set["data-theme-home-feed"], "native");
		assert.equal(duskHome.persistentChromeActive, false);

		// 2. New Macaron skin shares family "macaron" and resolves wallpaper + fallback color on missing asset
		const matcha = devCatalog.find((t) => t.id === "dev-macaron-matcha");
		assert.ok(matcha);
		assert.equal(matcha.family, "macaron");
		const matchaPost = buildThemeDocumentAttributes(
			matcha,
			postPage,
			ALL_DEV_FAMILIES,
		);
		assert.equal(matchaPost.set["data-theme-family"], "macaron");
		assert.equal(matchaPost.set["data-theme-skin"], "matcha-cream");
		assert.equal(matchaPost.set["data-region-left"], "on");
		assert.equal(matchaPost.set["data-region-right"], "on");
		assert.equal(matchaPost.persistentChromeActive, true);

		const matchaFailedWp = resolveWallpaperForTheme(
			"dev-macaron-matcha",
			"desktop",
			devCatalog,
			SITE_WALLPAPER_ASSETS,
			"miku-garden-porch",
			new Set(["miku-garden-porch"]),
		);
		assert.equal(matchaFailedWp.status, "fallback-color");
		assert.equal(matchaFailedWp.src, null);

		// 3. Cinema heterogeneous family drives single layout + hidden rails solely through CINEMA_FAMILY.resolvePresentation
		const cinema = devCatalog.find((t) => t.id === "dev-cinema-noir");
		assert.ok(cinema);
		const cinemaHome = buildThemeDocumentAttributes(
			cinema,
			homePage,
			ALL_DEV_FAMILIES,
		);
		assert.equal(cinemaHome.set["data-theme-family"], "cinema");
		assert.equal(cinemaHome.set["data-theme-layout"], "single");
		assert.equal(cinemaHome.set["data-region-hero"], "off");
		assert.equal(cinemaHome.set["data-region-left"], "off");
		assert.equal(cinemaHome.set["data-region-right"], "off");
		assert.equal(cinemaHome.set["data-region-topbar"], "on");
		assert.equal(cinemaHome.set["data-theme-home-feed"], "custom");
		assert.equal(cinemaHome.persistentChromeActive, true);

		const cinemaChat = buildThemeDocumentAttributes(
			cinema,
			chatPage,
			ALL_DEV_FAMILIES,
		);
		assert.equal(cinemaChat.set["data-theme-layout"], "workspace");
		assert.equal(cinemaChat.set["data-scroll-owner"], "workspace");
		assert.equal(cinemaChat.set["data-region-footer"], "off");

		// 4. Editing a family's region definition (including per-PageKind post vs archive!) directly changes BOTH first-frame table and runtime attributes
		const zenFourthFamily: ThemeFamilyDefinition = {
			id: "zen-reader",
			name: "极简阅读第四家族",
			description: "验证未知第四家族无需在核心/首帧/槽位新增任何家族名分支",
			chromeHost: "persistent-slots",
			hasCustomHomeFeed: false,
			resolvePresentation(page) {
				const isWorkspace = page.layout === "workspace";
				const isPost = page.kind === "post";
				const isArchive = page.kind === "archive";
				return {
					family: "zen-reader",
					chromeHost: "persistent-slots",
					hasCustomHomeFeed: false,
					effectiveLayout: isWorkspace
						? "workspace"
						: isArchive
							? "single"
							: "two-col-left",
					scrollOwner: isWorkspace ? "workspace" : "document",
					regions: {
						hero: false,
						topbar: !page.isExempt,
						leftRail: !page.isExempt && !isWorkspace && !isArchive,
						rightRail: false,
						footer: !page.isExempt && !isWorkspace && !isPost,
						floatingControls: !page.isExempt && !isWorkspace,
					},
				};
			},
		};
		const zenTheme: ThemeDeclaration = {
			id: "dev-zen-reader",
			family: "zen-reader",
			skin: "zen-paper",
			name: "极简阅读",
			shortName: "极简",
			description: "第四家族验证主题",
			swatches: ["#ffffff", "#333333", "#666666", "#111111"],
			surfaceLight: "#ffffff",
			surfaceDark: "#121212",
			wallpapers: {
				defaultWallpaperId: "klee-nahida-dining",
				wallpaperIds: ["klee-nahida-dining"],
			},
			devOnly: true,
		};
		const extendedFamilies = [...ALL_DEV_FAMILIES, zenFourthFamily];
		const archivePage = resolvePageDescriptor("/archive/");
		const zenHomePres = resolveFamilyPresentation(
			zenTheme,
			homePage,
			extendedFamilies,
		);
		const zenPostPres = resolveFamilyPresentation(
			zenTheme,
			postPage,
			extendedFamilies,
		);
		const zenArchivePres = resolveFamilyPresentation(
			zenTheme,
			archivePage,
			extendedFamilies,
		);
		const zenHomeAttrs = buildThemeDocumentAttributes(
			zenTheme,
			homePage,
			extendedFamilies,
		);
		const firstFrameTable = buildFamilyPresentationTable(extendedFamilies);
		assert.equal(zenHomePres.effectiveLayout, "two-col-left");
		assert.equal(zenHomeAttrs.set["data-theme-layout"], "two-col-left");
		assert.equal(zenHomeAttrs.set["data-theme-home-feed"], "native");
		assert.equal(zenHomeAttrs.set["data-region-hero"], "off");
		assert.equal(zenHomeAttrs.set["data-region-left"], "on");
		assert.equal(zenHomeAttrs.set["data-region-right"], "off");
		assert.deepEqual(
			firstFrameTable["zen-reader"]["home:three-col"].regions,
			zenHomePres.regions,
		);
		// R16b P1-1 regression guard: post:three-col and archive:three-col preserve distinct PageKind rules in first-frame table
		assert.deepEqual(
			firstFrameTable["zen-reader"]["post:three-col"].regions,
			zenPostPres.regions,
		);
		assert.equal(
			firstFrameTable["zen-reader"]["post:three-col"].regions.footer,
			false,
		);
		assert.equal(
			firstFrameTable["zen-reader"]["archive:three-col"].effectiveLayout,
			"single",
		);
		assert.deepEqual(
			firstFrameTable["zen-reader"]["archive:three-col"].regions,
			zenArchivePres.regions,
		);
		assert.equal(
			firstFrameTable["zen-reader"]["chat:workspace"].effectiveLayout,
			"workspace",
		);

		// Formal 5 themes' wallpapers never collide with dev extension samples
		const devReverse = buildWallpaperReverseLookupRecord(
			devCatalog,
			SITE_WALLPAPER_ASSETS,
		);
		assert.equal(devReverse["sakura-slope"], "macaron-journal");
		assert.equal(devReverse["firefly-breeze"], "classic-firefly");

		const fromStrawberryToJournal = resolveWallpaperSelectionAction({
			currentThemeId: "macaron-v01",
			clickedWallpaperId: "sakura-slope",
			themes: devCatalog,
			assets: SITE_WALLPAPER_ASSETS,
		});
		assert.equal(fromStrawberryToJournal.action, "switch-theme-and-wallpaper");

		const matchaWp1 = resolveWallpaperForTheme(
			"dev-macaron-matcha",
			"desktop",
			devCatalog,
			SITE_WALLPAPER_ASSETS,
		);
		assert.equal(matchaWp1.status, "resolved");
		assert.equal(matchaWp1.src, "/wallpapers/backup/miku-garden-porch.webp");

		const matchaSwitchWp2 = resolveWallpaperSelectionAction({
			currentThemeId: "dev-macaron-matcha",
			clickedWallpaperId: "bocchi-cream-studio",
			themes: devCatalog,
			assets: SITE_WALLPAPER_ASSETS,
		});
		assert.equal(matchaSwitchWp2.action, "switch-wallpaper-in-theme");

		// Production resolution rejects dev sample IDs and falls back safely to default
		const prodResolveDevId = resolveInitialThemeSelection({
			queryTheme: "dev-cinema-noir",
			storedTheme: null,
			defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
			catalog: PUBLIC_THEME_DECLARATIONS,
		});
		assert.equal(prodResolveDevId.themeId, "macaron-journal");
		assert.equal(prodResolveDevId.source, "default");

		// Catalog CSS automatically covers all dev skins without hand-coding isolation.css
		const devCss = buildThemeCatalogCss(
			devCatalog,
			DEFAULT_PUBLIC_THEME_ID,
			ALL_DEV_FAMILIES,
		);
		assert.ok(devCss.includes('[data-theme-id-only="dev-firefly-dusk"]'));
		assert.ok(devCss.includes('[data-theme-id-only="dev-macaron-matcha"]'));
		assert.ok(devCss.includes('[data-theme-id-only="dev-cinema-noir"]'));
		assert.ok(devCss.includes('[data-skin-only="matcha-cream"]'));

		// A3 proof: a new Macaron skin overriding ONLY playerStage gets custom playerStage while every other slot independently falls back to "default"
		const turntableOnlySkin: ThemeDeclaration = {
			id: "dev-macaron-turntable",
			family: "macaron",
			skin: "turntable-gold",
			name: "仅换唱机样例",
			shortName: "唱机",
			description:
				"验证仅覆写 playerStage，头像/铃铛/店员/文案全部独立回退默认",
			swatches: ["#f6efe4", "#c89238", "#63b496", "#382e2b"],
			surfaceLight: "#f6efe4",
			surfaceDark: "#1a1620",
			wallpapers: {
				defaultWallpaperId: "miku-garden-porch",
				wallpaperIds: ["miku-garden-porch"],
			},
			visualParts: {
				playerStage: "turntable-gold",
			},
			devOnly: true,
		};
		const perPartCss = buildThemeCatalogCss(
			[...devCatalog, turntableOnlySkin],
			DEFAULT_PUBLIC_THEME_ID,
			ALL_DEV_FAMILIES,
		);
		assert.ok(
			perPartCss.includes(
				'html[data-theme-skin="turntable-gold"] [data-part-slot="playerStage"]:not([data-part-variant="turntable-gold"])',
			),
		);
		for (const fallbackSlot of [
			"profileBoard",
			"footerBell",
			"footerMascots",
			"skinCopy",
		]) {
			assert.ok(
				perPartCss.includes(
					`html[data-theme-skin="turntable-gold"] [data-part-slot="${fallbackSlot}"]:not([data-part-variant="default"])`,
				),
				`Slot "${fallbackSlot}" must independently fall back to default for turntable-only skin`,
			);
		}
		assert.equal(perPartCss.includes('data-part-slot="heroDoilies"'), false);
	});
});
