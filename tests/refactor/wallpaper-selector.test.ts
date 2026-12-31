import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSelectionCoordinator } from "../../src/core/selectionStore";
import {
	buildSerializableWallpaperRuntimeConfig,
	resolveEffectiveSiteWallpaper,
} from "../../src/core/wallpaperSelector";
import { DEV_EXTENSION_THEME_DECLARATIONS } from "../../src/themes/dev/declarations";
import {
	getThemeCatalog,
	PUBLIC_THEME_DECLARATIONS,
	SITE_THEME_WALLPAPER_MAP_KEY,
	SITE_WALLPAPER_ASSETS,
} from "../../src/themes/registry";
import {
	getRuntimeSiteWallpaperAssets,
	resolveSiteWallpaperCatalog,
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
});
