import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
	createSelectionCoordinator,
	getSelectionCoordinator,
} from "../../src/core/selectionStore";
import {
	getPreferredWallpaperIdForTheme,
	readThemeWallpaperPreferenceMap,
	saveThemeWallpaperPreference,
} from "../../src/core/siteActions";
import {
	buildSerializableWallpaperRuntimeConfig,
	resolveEffectiveSiteWallpaper,
} from "../../src/core/wallpaperSelector";
import type { SiteWallpaperAsset } from "../../src/themes/contracts";
import { DEV_EXTENSION_THEME_DECLARATIONS } from "../../src/themes/dev/declarations";
import {
	getThemeCatalog,
	PUBLIC_THEME_DECLARATIONS,
	SITE_THEME_WALLPAPER_MAP_KEY,
	SITE_WALLPAPER_ASSETS,
} from "../../src/themes/registry";
import { validateWallpaperBindings } from "../../src/themes/wallpaperBinding";
import {
	getRuntimeSiteWallpaperAssets,
	resolveSiteWallpaperCatalog,
	type SiteWallpaperAssetOverride,
} from "../../src/themes/wallpaperCatalog";

describe("B2: Unified Site Wallpaper Decision, Content-Repo Override & Atomic Shared Intent", () => {
	it("resolves single-wallpaper and multi-wallpaper themes deterministically with exact allowedSrcs bounds", () => {
		const fullCatalog = getThemeCatalog(DEV_EXTENSION_THEME_DECLARATIONS);

		// 1. Provisional 1-wallpaper public theme constrains carousel allowedSrcs to 1 item
		const fireflyDesktop = resolveEffectiveSiteWallpaper({
			themeId: "classic-firefly",
			device: "desktop",
			catalog: PUBLIC_THEME_DECLARATIONS,
			assets: SITE_WALLPAPER_ASSETS,
		});
		assert.equal(fireflyDesktop.status, "resolved");
		assert.equal(fireflyDesktop.wallpaperId, "firefly-breeze");
		assert.equal(
			fireflyDesktop.src,
			"/wallpapers/desktop/wallhaven-7jx92e.webp",
		);
		assert.deepEqual(fireflyDesktop.allowedWallpaperIds, ["firefly-breeze"]);
		assert.deepEqual(fireflyDesktop.allowedSrcs, [
			"/wallpapers/desktop/wallhaven-7jx92e.webp",
		]);

		// 2. Multi-wallpaper theme honors stored preference within allowed set and exposes both allowedSrcs
		const duskWithPref = resolveEffectiveSiteWallpaper({
			themeId: "dev-firefly-dusk",
			device: "desktop",
			catalog: fullCatalog,
			assets: SITE_WALLPAPER_ASSETS,
			preferredMap: { "dev-firefly-dusk": "qiqi-klee-warm" },
		});
		assert.equal(duskWithPref.wallpaperId, "qiqi-klee-warm");
		assert.equal(
			duskWithPref.src,
			"/wallpapers/desktop/genshin-qiqi-klee.webp",
		);
		assert.equal(duskWithPref.allowedSrcs.length, 2);

		// 3. Invalid preference outside theme's allowed set safely falls back to defaultWallpaperId
		const duskInvalidPref = resolveEffectiveSiteWallpaper({
			themeId: "dev-firefly-dusk",
			device: "desktop",
			catalog: fullCatalog,
			assets: SITE_WALLPAPER_ASSETS,
			preferredMap: { "dev-firefly-dusk": "ocean-sky" },
		});
		assert.equal(duskInvalidPref.wallpaperId, "miku-love-letter");

		// 4. Failed asset falls back cleanly to same-theme stable color without mutating selection
		const failedDesktop = resolveEffectiveSiteWallpaper({
			themeId: "macaron-journal",
			device: "desktop",
			catalog: PUBLIC_THEME_DECLARATIONS,
			assets: SITE_WALLPAPER_ASSETS,
			failedAssetIds: new Set(["sakura-slope"]),
		});
		assert.equal(failedDesktop.status, "fallback-color");
		assert.equal(failedDesktop.src, null);
		assert.equal(failedDesktop.fallbackColor, "#F6EFE4");
	});

	it("applies content-repo hue/asset overrides cleanly without mutating base constants and builds serializable runtime config", () => {
		const overridden = resolveSiteWallpaperCatalog({
			wallpaperHuePresets: {
				"wallhaven-7jx92e": 215,
			},
			assetOverrides: {
				"sakura-slope": {
					label: "自定义樱花坡道",
				},
			},
		});
		const fireflyAsset = overridden.find((a) => a.id === "firefly-breeze");
		const sakuraAsset = overridden.find((a) => a.id === "sakura-slope");
		assert.equal(fireflyAsset?.defaultHue, 215);
		assert.equal(sakuraAsset?.label, "自定义樱花坡道");
		// Base catalog remains unmodified
		assert.equal(
			SITE_WALLPAPER_ASSETS.find((a) => a.id === "firefly-breeze")?.defaultHue,
			125,
		);

		const runtimeCfg = buildSerializableWallpaperRuntimeConfig(
			PUBLIC_THEME_DECLARATIONS,
			overridden,
			SITE_THEME_WALLPAPER_MAP_KEY,
		);
		assert.equal(runtimeCfg.mapKey, SITE_THEME_WALLPAPER_MAP_KEY);
		assert.equal(runtimeCfg.assets["firefly-breeze"]?.defaultHue, 215);
		assert.equal(
			runtimeCfg.themes["macaron-journal"]?.defaultWallpaperId,
			"sakura-slope",
		);
	});

	it("shares monotonic intentSeq so a later same-theme wallpaper selection cancels an earlier in-flight cross-theme switch", () => {
		const coord = createSelectionCoordinator();
		const crossThemeIntent = coord.beginSelectionIntent();
		// While cross-theme resources are loading, user clicks a wallpaper inside current theme
		const sameThemeIntent = coord.beginSelectionIntent();
		assert.equal(
			coord.isLatestSelectionIntent(crossThemeIntent.intentSeq),
			false,
		);
		assert.equal(
			coord.isLatestSelectionIntent(sameThemeIntent.intentSeq),
			true,
		);
	});

	it("reconciles Layout runtime wallpaper overrides (assetOverrides + extraAssets + hue) consistently in browser runtime", () => {
		const prevWin = (globalThis as { window?: unknown }).window;
		try {
			const overridden = resolveSiteWallpaperCatalog({
				wallpaperHuePresets: { "wallhaven-7jx92e": 188 },
				assetOverrides: {
					"sakura-slope": {
						desktopSrc: "/wallpapers/custom/sakura-v2.webp",
						label: "自定义樱花",
					},
				},
				extraAssets: [
					{
						id: "custom-night-sky",
						label: "定制夜空",
						desktopSrc: "/wallpapers/custom/night-sky.webp",
						mobileSrc: "/wallpapers/custom/night-sky-mobile.webp",
						position: "center",
						dot: "#3B5998",
						fallbackColor: "#0E1525",
						darkFallbackColor: "#0E1525",
						defaultHue: 225,
					},
				],
			});
			const runtimeCfg = buildSerializableWallpaperRuntimeConfig(
				PUBLIC_THEME_DECLARATIONS,
				overridden,
				SITE_THEME_WALLPAPER_MAP_KEY,
			);
			(globalThis as { window?: unknown }).window = {
				__lengxiWallpaperRuntimeConfig: runtimeCfg,
			};

			const runtimeAssets = getRuntimeSiteWallpaperAssets();
			const sakura = runtimeAssets.find((a) => a.id === "sakura-slope");
			const firefly = runtimeAssets.find((a) => a.id === "firefly-breeze");
			const customExtra = runtimeAssets.find(
				(a) => a.id === "custom-night-sky",
			);

			assert.equal(sakura?.desktopSrc, "/wallpapers/custom/sakura-v2.webp");
			assert.equal(sakura?.label, "自定义樱花");
			assert.equal(firefly?.defaultHue, 188);
			assert.equal(
				customExtra?.desktopSrc,
				"/wallpapers/custom/night-sky.webp",
			);
			assert.equal(customExtra?.defaultHue, 225);
			// Second call hits cache with identical array reference
			assert.equal(getRuntimeSiteWallpaperAssets(), runtimeAssets);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
		}
	});

	it("R03 F14: locks asset id at runtime, deduplicates/trims extraAssets & runtime config keys, handles missing default, dual-ID shared mobileSrc, and official/carousel/previewOnly isolation", () => {
		// 1. Runtime cast attempting to overwrite asset.id must NOT mutate id or corrupt wallpaper bindings
		const tamperedOverride = {
			id: "hijacked-id",
			label: "安全改名樱花",
		} as unknown as SiteWallpaperAssetOverride;

		const resolved = resolveSiteWallpaperCatalog({
			assetOverrides: {
				"sakura-slope": tamperedOverride,
				" custom-moon ": {
					id: "hijacked-extra",
					label: "修剪键覆写月夜",
				} as unknown as SiteWallpaperAssetOverride,
			},
			extraAssets: [
				{
					id: "   ",
					label: "空白应跳过",
					desktopSrc: "/wallpapers/custom/blank.webp",
					position: "center",
					dot: "#000000",
					fallbackColor: "#FFFFFF",
					darkFallbackColor: "#000000",
				},
				{
					id: " sakura-slope ",
					label: "与预设碰撞应跳过",
					desktopSrc: "/wallpapers/custom/collide.webp",
					position: "center",
					dot: "#111111",
					fallbackColor: "#FFFFFF",
					darkFallbackColor: "#000000",
				},
				{
					id: " custom-moon ",
					label: "初版月夜",
					desktopSrc: "/wallpapers/custom/moon-1.webp",
					position: "center",
					dot: "#4455AA",
					fallbackColor: "#111622",
					darkFallbackColor: "#0B0E17",
				},
				{
					id: "custom-moon",
					label: "重复月夜应跳过",
					desktopSrc: "/wallpapers/custom/moon-2.webp",
					position: "center",
					dot: "#999999",
					fallbackColor: "#222222",
					darkFallbackColor: "#111111",
				},
			],
		});

		assert.equal(
			resolved.some((a) => a.id === "hijacked-id" || a.id === "hijacked-extra"),
			false,
			"runtime cast override must never mutate asset.id",
		);
		const sakura = resolved.find((a) => a.id === "sakura-slope");
		assert.equal(sakura?.label, "安全改名樱花");
		assert.equal(
			resolved.filter((a) => a.id.trim() === "sakura-slope").length,
			1,
		);
		const customMoons = resolved.filter((a) => a.id === "custom-moon");
		assert.equal(customMoons.length, 1);
		assert.equal(customMoons[0]?.label, "修剪键覆写月夜");
		assert.equal(customMoons[0]?.desktopSrc, "/wallpapers/custom/moon-1.webp");
		assert.equal(
			resolved.some((a) => a.id.trim() === ""),
			false,
		);

		const bindingCheck = validateWallpaperBindings(
			PUBLIC_THEME_DECLARATIONS,
			resolved,
		);
		assert.equal(bindingCheck.valid, true);

		// 2. getRuntimeSiteWallpaperAssets trims and deduplicates keys from __lengxiWallpaperRuntimeConfig
		const prevWin = (globalThis as { window?: unknown }).window;
		try {
			(globalThis as { window?: unknown }).window = {
				__lengxiWallpaperRuntimeConfig: {
					assets: {
						"   ": { desktopSrc: "/wallpapers/custom/empty-key.webp" },
						" sakura-slope ": {
							label: "运行态修剪樱花",
							desktopSrc: "/wallpapers/custom/sakura-trim.webp",
						},
						" extra-sky ": {
							label: "运行态天空一",
							desktopSrc: "/wallpapers/custom/sky-1.webp",
						},
						"extra-sky": {
							label: "运行态天空二应去重",
							desktopSrc: "/wallpapers/custom/sky-2.webp",
						},
					},
				},
			};
			const runtimeAssets = getRuntimeSiteWallpaperAssets();
			assert.equal(
				runtimeAssets.find((a) => a.id === "sakura-slope")?.label,
				"运行态修剪樱花",
			);
			const extraSkies = runtimeAssets.filter((a) => a.id === "extra-sky");
			assert.equal(extraSkies.length, 1);
			assert.equal(extraSkies[0]?.desktopSrc, "/wallpapers/custom/sky-1.webp");
			assert.equal(
				runtimeAssets.some((a) => a.id.trim() === ""),
				false,
			);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
		}

		// 2b. P2-1/P2-3 resilience: array patch ignored, non-string desktopSrc safely tolerated, whitespace runtime desktopSrc trimmed
		const resilient = resolveSiteWallpaperCatalog({
			assetOverrides: {
				"sakura-slope": ["bad-array"] as unknown as SiteWallpaperAssetOverride,
				"ocean-sky": {
					desktopSrc: 123 as unknown as string,
				},
			},
		});
		assert.equal(
			resilient.find((a) => a.id === "sakura-slope")?.desktopSrc,
			SITE_WALLPAPER_ASSETS.find((a) => a.id === "sakura-slope")?.desktopSrc,
		);
		assert.equal(
			resilient.find((a) => a.id === "ocean-sky")?.desktopSrc,
			SITE_WALLPAPER_ASSETS.find((a) => a.id === "ocean-sky")?.desktopSrc,
		);

		// 3. Missing defaultWallpaperId asset falls back to remaining valid allowed asset or fallback-color;
		//    mobile falls back to desktopSrc when mobileSrc is absent/empty
		const fullCatalog = getThemeCatalog(DEV_EXTENSION_THEME_DECLARATIONS);
		const assetsWithoutDuskDefault = resolved.filter(
			(a) => a.id !== "miku-love-letter",
		);
		const duskRecovered = resolveEffectiveSiteWallpaper({
			themeId: "dev-firefly-dusk",
			device: "desktop",
			catalog: fullCatalog,
			assets: assetsWithoutDuskDefault,
		});
		assert.equal(duskRecovered.status, "resolved");
		assert.equal(duskRecovered.wallpaperId, "qiqi-klee-warm");

		const assetsWithoutAllFirefly = resolved.filter(
			(a) => a.id !== "firefly-breeze",
		);
		const fireflyFallback = resolveEffectiveSiteWallpaper({
			themeId: "classic-firefly",
			device: "desktop",
			catalog: PUBLIC_THEME_DECLARATIONS,
			assets: assetsWithoutAllFirefly,
		});
		assert.equal(fireflyFallback.status, "fallback-color");
		assert.equal(fireflyFallback.src, null);

		const desktopOnlyTheme = {
			...PUBLIC_THEME_DECLARATIONS[0],
			id: "test-mobile-fallback-theme",
			wallpapers: {
				defaultWallpaperId: "custom-moon",
				wallpaperIds: ["custom-moon"],
			},
		};
		const mobileFallback = resolveEffectiveSiteWallpaper({
			themeId: "test-mobile-fallback-theme",
			device: "mobile",
			catalog: [desktopOnlyTheme],
			assets: resolved,
		});
		assert.equal(mobileFallback.status, "resolved");
		assert.equal(mobileFallback.src, "/wallpapers/custom/moon-1.webp");
		assert.deepEqual(mobileFallback.allowedSrcs, [
			"/wallpapers/custom/moon-1.webp",
		]);

		// 4. Two distinct wallpaper IDs sharing the same mobileSrc keep distinct allowedWallpaperIds (2)
		//    while deduplicating allowedSrcs (1) and honoring each ID's independent preferredMap selection
		const sharedMobileTheme = {
			...PUBLIC_THEME_DECLARATIONS[0],
			id: "test-shared-mobile-theme",
			wallpapers: {
				defaultWallpaperId: "miku-love-letter",
				wallpaperIds: ["miku-love-letter", "klee-nahida-dining"],
			},
		};
		const sharedMobileDefault = resolveEffectiveSiteWallpaper({
			themeId: "test-shared-mobile-theme",
			device: "mobile",
			catalog: [sharedMobileTheme],
			assets: resolved,
		});
		assert.deepEqual(sharedMobileDefault.allowedWallpaperIds, [
			"miku-love-letter",
			"klee-nahida-dining",
		]);
		assert.deepEqual(sharedMobileDefault.allowedSrcs, [
			"/wallpapers/mobile/yanno-chan.webp",
		]);
		assert.equal(sharedMobileDefault.wallpaperId, "miku-love-letter");

		const sharedMobileSecond = resolveEffectiveSiteWallpaper({
			themeId: "test-shared-mobile-theme",
			device: "mobile",
			catalog: [sharedMobileTheme],
			assets: resolved,
			preferredMap: { "test-shared-mobile-theme": "klee-nahida-dining" },
		});
		assert.equal(sharedMobileSecond.wallpaperId, "klee-nahida-dining");
		assert.equal(sharedMobileSecond.src, "/wallpapers/mobile/yanno-chan.webp");

		// 5. Three-state memory separation (official preference vs carousel vs previewOnly):
		//    official saveThemeWallpaperPreference persists under SITE_THEME_WALLPAPER_MAP_KEY,
		//    while previewOnly & carousel frames in WallpaperSection / DisplaySettingsIntegrated never write SITE_THEME_WALLPAPER_MAP_KEY
		const prevWin2 = (globalThis as { window?: unknown }).window;
		const prevDoc2 = (globalThis as { document?: unknown }).document;
		try {
			const storage = new Map<string, string>();
			(globalThis as { window?: unknown }).window = {
				addEventListener: () => {},
				localStorage: {
					getItem: (k: string) => storage.get(k) ?? null,
					setItem: (k: string, v: string) => {
						storage.set(k, v);
					},
					removeItem: (k: string) => {
						storage.delete(k);
					},
				},
			};
			(globalThis as { document?: unknown }).document = {};

			saveThemeWallpaperPreference("dev-firefly-dusk", "qiqi-klee-warm");
			assert.deepEqual(readThemeWallpaperPreferenceMap(), {
				"dev-firefly-dusk": "qiqi-klee-warm",
			});
			assert.equal(
				getPreferredWallpaperIdForTheme("dev-firefly-dusk"),
				"qiqi-klee-warm",
			);

			const wallpaperSectionSrc = fs
				.readFileSync(
					path.join(
						process.cwd(),
						"src/components/layout/WallpaperSection.astro",
					),
					"utf8",
				)
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			assert.equal(
				wallpaperSectionSrc.includes("if (e.detail.previewOnly)"),
				true,
				"WallpaperSection must track previewOnly separately from official theme wallpaper selection",
			);
			assert.equal(
				wallpaperSectionSrc.includes("localStorage.setItem") ||
					wallpaperSectionSrc.includes("saveThemeWallpaperPreference") ||
					wallpaperSectionSrc.includes("selectSiteWallpaper"),
				false,
				"WallpaperSection carousel/preview must never write localStorage or call official wallpaper persistence (R-C03-B4A-R2 P2-1)",
			);

			const displaySettingsSrc = fs
				.readFileSync(
					path.join(
						process.cwd(),
						"src/components/controls/DisplaySettingsIntegrated.svelte",
					),
					"utf8",
				)
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			assert.equal(
				displaySettingsSrc.includes(
					"if (customEvent.detail?.previewOnly) return;",
				),
				true,
				"DisplaySettingsIntegrated must ignore previewOnly events when updating persistent hue/wallpaper state",
			);
		} finally {
			getSelectionCoordinator().resetForTests();
			if (prevWin2 === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin2;
			}
			if (prevDoc2 === undefined) {
				delete (globalThis as { document?: unknown }).document;
			} else {
				(globalThis as { document?: unknown }).document = prevDoc2;
			}
		}
	});

	it("P2-B + P1-8: buildSerializableWallpaperRuntimeConfig <-> getRuntimeSiteWallpaperAssets preserves extraAssets & override legacyIds, and rejects Array/whitespace edge inputs", () => {
		const extraWithLegacy: SiteWallpaperAsset = {
			id: "custom-starlight",
			label: "Starlight",
			desktopSrc: "/wallpapers/desktop/starlight.webp",
			mobileSrc: "/wallpapers/mobile/starlight.webp",
			position: "center",
			dot: "#6699ff",
			fallbackColor: "#EEF2FF",
			darkFallbackColor: "#141824",
			legacyIds: ["  legacy-starlight  ", "legacy-starlight", ""],
		};
		const merged = resolveSiteWallpaperCatalog({
			assetOverrides: {
				// Array patch must be ignored (no numeric keys copied onto base asset)
				"sakura-slope": ["bad"] as unknown as SiteWallpaperAssetOverride,
				"firefly-breeze": {
					desktopSrc: "  /wallpapers/desktop/firefly-trimmed.webp  ",
					legacyIds: ["  firefly-old-alias  "],
				},
				// Explicit empty array override must stay [] through SSR -> client round-trip (P2-3 / R2 P2-1):
				// "miku-garden-porch" genuinely carries default legacyIds: ["miku-porch"] in PROVISIONAL_SITE_WALLPAPER_ASSETS
				"miku-garden-porch": {
					legacyIds: [],
				},
				"ocean-sky": {
					legacyIds: [],
				},
			},
			extraAssets: [extraWithLegacy],
		});
		const sakura = merged.find((a) => a.id === "sakura-slope");
		assert.ok(sakura);
		assert.equal(
			"0" in sakura,
			false,
			"Array override patch must not leak numeric keys",
		);
		const starlightMerged = merged.find((a) => a.id === "custom-starlight");
		assert.deepEqual(
			starlightMerged?.legacyIds,
			["legacy-starlight"],
			"resolveSiteWallpaperCatalog must trim/dedupe extraAssets.legacyIds directly (P2-3)",
		);
		const firefly = merged.find((a) => a.id === "firefly-breeze");
		assert.equal(
			firefly?.desktopSrc,
			"/wallpapers/desktop/firefly-trimmed.webp",
		);
		assert.deepEqual(firefly?.legacyIds, ["firefly-old-alias"]);
		const oceanMerged = merged.find((a) => a.id === "ocean-sky");
		assert.deepEqual(oceanMerged?.legacyIds, []);
		const porchMerged = merged.find((a) => a.id === "miku-garden-porch");
		assert.deepEqual(
			porchMerged?.legacyIds,
			[],
			"explicit legacyIds: [] must clear default miku-porch alias on miku-garden-porch (R2 P2-1)",
		);

		const runtimeCfg = buildSerializableWallpaperRuntimeConfig(
			getThemeCatalog(),
			merged,
			"lengxi-theme-wallpapers-v1",
		);
		assert.deepEqual(runtimeCfg.assets["custom-starlight"]?.legacyIds, [
			"legacy-starlight",
		]);
		assert.deepEqual(runtimeCfg.assets["firefly-breeze"]?.legacyIds, [
			"firefly-old-alias",
		]);
		assert.deepEqual(runtimeCfg.assets["ocean-sky"]?.legacyIds, []);
		assert.deepEqual(runtimeCfg.assets["miku-garden-porch"]?.legacyIds, []);

		// Round-trip through window.__lengxiWallpaperRuntimeConfig -> getRuntimeSiteWallpaperAssets()
		const prevWin = (globalThis as { window?: unknown }).window;
		try {
			(globalThis as { window?: unknown }).window = {
				__lengxiWallpaperRuntimeConfig: {
					...runtimeCfg,
					assets: {
						...runtimeCfg.assets,
						"  custom-trimmed-extra  ": {
							desktopSrc: "  /wallpapers/desktop/trimmed.webp  ",
							mobileSrc: "  /wallpapers/mobile/trimmed.webp  ",
							legacyIds: ["  trimmed-legacy  "],
						},
					},
				},
			};
			const runtimeAssets = getRuntimeSiteWallpaperAssets();
			const rtStarlight = runtimeAssets.find(
				(a) => a.id === "custom-starlight",
			);
			assert.deepEqual(
				rtStarlight?.legacyIds,
				["legacy-starlight"],
				"extraAssets.legacyIds must survive SSR -> client runtime config round-trip (P1-8)",
			);
			const rtOcean = runtimeAssets.find((a) => a.id === "ocean-sky");
			assert.deepEqual(
				rtOcean?.legacyIds,
				[],
				"explicit legacyIds: [] override must not resurrect preset default aliases on round-trip (P2-3)",
			);
			const rtPorch = runtimeAssets.find((a) => a.id === "miku-garden-porch");
			assert.deepEqual(
				rtPorch?.legacyIds,
				[],
				"explicit legacyIds: [] override on miku-garden-porch must NOT resurrect default miku-porch alias on round-trip (R2 P2-1)",
			);
			const rtTrimmed = runtimeAssets.find(
				(a) => a.id === "custom-trimmed-extra",
			);
			assert.equal(rtTrimmed?.desktopSrc, "/wallpapers/desktop/trimmed.webp");
			assert.deepEqual(rtTrimmed?.legacyIds, ["trimmed-legacy"]);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
		}
	});
});
