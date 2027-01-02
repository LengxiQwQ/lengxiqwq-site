import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { PUBLIC_THEME_DECLARATIONS } from "../../src/themes/registry";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

function collectFiles(dir: string, exts: readonly string[]): string[] {
	if (!fs.existsSync(dir)) return [];
	const out: string[] = [];
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collectFiles(full, exts));
		} else if (exts.some((ext) => entry.name.endsWith(ext))) {
			out.push(full);
		}
	}
	return out;
}

describe("Static Architecture Guards", () => {
	it("has no duplicate theme IDs or legacy aliases in PUBLIC_THEME_DECLARATIONS", () => {
		const seenIds = new Set<string>();
		for (const item of PUBLIC_THEME_DECLARATIONS) {
			assert.equal(
				seenIds.has(item.id),
				false,
				`Duplicate public theme id: ${item.id}`,
			);
			seenIds.add(item.id);
		}
		const seenAliases = new Set<string>();
		for (const item of PUBLIC_THEME_DECLARATIONS) {
			for (const alias of item.legacyIds ?? []) {
				const key = alias.toLowerCase();
				assert.equal(
					seenAliases.has(key),
					false,
					`Duplicate legacy theme alias: ${alias}`,
				);
				seenAliases.add(key);
			}
		}
	});

	it("forbids contract.ts from directly aliasing Macaron-specific data types", () => {
		const contractSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/home-themes/contract.ts"),
			"utf8",
		);
		assert.equal(
			/MacaronHomeData|MacaronShellData|MacaronBaseShellData/.test(contractSrc),
			false,
			"contract.ts must consume neutral src/themes/contracts types instead of aliasing Macaron* types.",
		);
	});

	it("forbids hardcoded concrete skin IDs inside core runtime modules (src/core/)", () => {
		const coreFiles = collectFiles(path.join(ROOT_DIR, "src/core"), [".ts"]);
		const forbiddenSkinIds = [
			"zakka-paper",
			"macaron-journal",
			"classic-firefly",
			"strawberry-lace",
			"ocean-soda",
			"cyber-vapor",
			"macaron-v01",
			"theme-ocean-soda",
			"theme-cyber-vapor",
		];
		for (const file of coreFiles) {
			const rawSrc = fs.readFileSync(file, "utf8");
			const src = rawSrc
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			const rel = path.relative(ROOT_DIR, file);
			for (const skinId of forbiddenSkinIds) {
				assert.equal(
					src.includes(skinId),
					false,
					`Core module ${rel} must not hardcode concrete theme/skin id "${skinId}".`,
				);
			}
			assert.equal(
				/native-ssr|custom-svelte/.test(src),
				false,
				`Core module ${rel} must not branch on legacy render mode (native-ssr/custom-svelte).`,
			);
		}
	});

	it("forbids high-risk CSS selectors ([class*='...'] and html.is-theme-switching *) across src/styles and theme skins", () => {
		const cssFiles = [
			...collectFiles(path.join(ROOT_DIR, "src/styles"), [".css"]),
			...collectFiles(path.join(ROOT_DIR, "src/components/home-themes"), [
				".css",
			]),
			...collectFiles(path.join(ROOT_DIR, "src/themes"), [".css"]),
		];
		for (const file of cssFiles) {
			const rawSrc = fs.readFileSync(file, "utf8");
			const src = rawSrc.replace(/\/\*[\s\S]*?\*\//g, "");
			const rel = path.relative(ROOT_DIR, file);
			assert.equal(
				/\[class\*=/.test(src),
				false,
				`High-risk substring class selector [class*=...] found in ${rel}`,
			);
			assert.equal(
				/html\.is-theme-switching\s+\*/.test(src),
				false,
				`High-risk universal theme-switching selector found in ${rel}`,
			);
		}
	});

	it("ensures Phase 8 removed dead legacy wrappers stay deleted and registry has no legacy render modes", () => {
		const removedPaths = [
			"src/components/home-themes/ThemePageHost.svelte",
			"src/components/home-themes/macaron/MacaronPageShell.svelte",
			"src/components/home-themes/macaron-variants/catalog.ts",
			"src/components/pages/chat/shells/FocusChatShell.svelte",
		];
		for (const rel of removedPaths) {
			assert.equal(
				fs.existsSync(path.join(ROOT_DIR, rel)),
				false,
				`Dead legacy file should remain removed: ${rel}`,
			);
		}
		const registrySrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/home-themes/registry.ts"),
			"utf8",
		);
		assert.equal(
			/native-ssr|custom-svelte/.test(registrySrc),
			false,
			"registry.ts must not reintroduce legacy render mode branches.",
		);
		assert.equal(
			/registerFamilyHomeLoader|registerThemeSkinLoader/.test(registrySrc),
			false,
			"registry.ts must not keep dead unwired dynamic loader registration APIs.",
		);
	});

	it("enforces A1 & A2: zero concrete dev family/sample hardcoding in core, first-frame, generic slots, or public layout", () => {
		const neutralProductionHostFiles = [
			"src/core/themeResolver.ts",
			"src/components/home-themes/HomeThemeInit.astro",
			"src/components/home-themes/ThemeChromeSlot.svelte",
			"src/components/home-themes/HomeThemeHost.svelte",
			"src/components/home-themes/registry.ts",
			"src/layouts/Layout.astro",
		];
		const forbiddenDevIdentifiers = [
			"cinema",
			"CinemaTopbar",
			"CinemaFooter",
			"CinemaHomeFeed",
			"dev-firefly-dusk",
			"dev-macaron-matcha",
			"dev-cinema-noir",
			"firefly-dusk",
			"matcha-cream",
			"cinema-noir",
		];
		for (const rel of neutralProductionHostFiles) {
			const raw = fs.readFileSync(path.join(ROOT_DIR, rel), "utf8");
			const stripped = raw
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			for (const forbidden of forbiddenDevIdentifiers) {
				assert.equal(
					stripped.includes(forbidden),
					false,
					`Production host/core file ${rel} must not hardcode dev family/sample identifier "${forbidden}".`,
				);
			}
		}

		// Production theme registry and assembly must NEVER statically import src/themes/dev/* (R16b P1-3)
		for (const prodThemeFile of [
			"src/themes/registry.ts",
			"src/themes/assembly.ts",
		]) {
			const raw = fs.readFileSync(path.join(ROOT_DIR, prodThemeFile), "utf8");
			assert.equal(
				/from\s+["'][^"']*dev\//.test(raw),
				false,
				`Production module ${prodThemeFile} must not statically import from dev/.`,
			);
		}

		// Empty dead skin registration shell must stay deleted (R16b P2-1)
		assert.equal(
			fs.existsSync(
				path.join(
					ROOT_DIR,
					"src/components/home-themes/skins/registerAllRetainedSkins.ts",
				),
			),
			false,
			"registerAllRetainedSkins.ts should remain removed.",
		);

		// Peer families must import ThemeFamilyDefinition from neutral contracts, never from firefly/family
		const familyFiles = collectFiles(
			path.join(ROOT_DIR, "src/themes/families"),
			[".ts"],
		);
		for (const file of familyFiles) {
			const rel = path.relative(ROOT_DIR, file);
			const raw = fs.readFileSync(file, "utf8");
			assert.equal(
				/from\s+["']\.\.\/firefly\/family["']/.test(raw),
				false,
				`Family module ${rel} must import ThemeFamilyDefinition from @/themes/contracts, not ../firefly/family.`,
			);
		}
	});

	it("enforces A3 & B3: zero hardcoded skin part lists in isolation.css, zero --mj-* in chat/cinema, and single chat preference owner", () => {
		const isolationCss = fs
			.readFileSync(
				path.join(ROOT_DIR, "src/styles/home-themes/isolation.css"),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "");
		for (const skin of ["strawberry-lace", "ocean-soda", "cyber-vapor"]) {
			assert.equal(
				isolationCss.includes(skin),
				false,
				`isolation.css must not hardcode Macaron skin ID "${skin}".`,
			);
		}
		assert.equal(
			isolationCss.includes("data-macaron-part"),
			false,
			"isolation.css must not retain legacy data-macaron-part rules.",
		);

		const flagshipCss = fs
			.readFileSync(
				path.join(ROOT_DIR, "src/styles/home-themes/flagship.css"),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "");
		assert.equal(
			flagshipCss.includes("data-macaron-variant"),
			false,
			"flagship.css must consume canonical data-theme-family/data-theme-skin instead of legacy data-macaron-variant.",
		);

		const chatCssFiles = collectFiles(
			path.join(ROOT_DIR, "src/styles/pages/chat"),
			[".css"],
		);
		for (const file of chatCssFiles) {
			const rel = path.relative(ROOT_DIR, file);
			const stripped = fs
				.readFileSync(file, "utf8")
				.replace(/\/\*[\s\S]*?\*\//g, "");
			assert.equal(
				/--mj-|--ui-panel-bg/.test(stripped),
				false,
				`Chat stylesheet ${rel} must consume neutral --site-* tokens instead of Macaron --mj-* / --ui-panel-bg.`,
			);
		}

		const chatLayoutCss = fs
			.readFileSync(
				path.join(ROOT_DIR, "src/styles/pages/chat/layout.css"),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "");
		for (const hostId of [
			"#content-panel",
			"#main-grid",
			"#swup-container",
			"#top-row",
			"#left-sidebar",
			"#right-sidebar",
			"#wallpaper-wrapper",
		]) {
			assert.equal(
				chatLayoutCss.includes(hostId),
				false,
				`src/styles/pages/chat/layout.css must not take over outer host element "${hostId}" (owned by host-workspace.css).`,
			);
		}

		const cinemaFiles = collectFiles(
			path.join(ROOT_DIR, "src/themes/families/cinema"),
			[".css", ".svelte"],
		);
		for (const file of cinemaFiles) {
			const rel = path.relative(ROOT_DIR, file);
			const stripped = fs
				.readFileSync(file, "utf8")
				.replace(/\/\*[\s\S]*?\*\//g, "");
			assert.equal(
				stripped.includes("--mj-"),
				false,
				`Heterogeneous family file ${rel} must use neutral --site-* tokens instead of simulating --mj-*.`,
			);
		}

		const displaySettingsSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/controls/DisplaySettingsIntegrated.svelte",
			),
			"utf8",
		);
		assert.ok(
			displaySettingsSrc.includes("chatPreferences"),
			"DisplaySettingsIntegrated.svelte must consume single chatPreferences module.",
		);
		assert.equal(
			displaySettingsSrc.includes("readStoredChatPreset("),
			false,
			"DisplaySettingsIntegrated.svelte must not duplicate readStoredChatPreset.",
		);
	});

	it("enforces A4: zero core-to-UI reverse imports, zero DOM panel IDs in siteActions, and host-owned #display-setting", () => {
		const coreFiles = collectFiles(path.join(ROOT_DIR, "src/core"), [
			".ts",
			".svelte.ts",
		]);
		for (const file of coreFiles) {
			const rel = path.relative(ROOT_DIR, file);
			const raw = fs.readFileSync(file, "utf8");
			const stripped = raw
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			assert.equal(
				/(?:from\s+|import\s*\(\s*)["'](?:@\/components\/|@components\/|\.\.\/components\/|@\/utils\/floating-panel-utils|@utils\/floating-panel-utils|@\/themes\/families\/|@\/themes\/dev\/)/.test(
					stripped,
				),
				false,
				`Core module ${rel} must never reverse-import UI components, floating-panel-utils, concrete families, or dev modules.`,
			);
		}

		const siteActionsSrc = fs
			.readFileSync(path.join(ROOT_DIR, "src/core/siteActions.ts"), "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		for (const forbiddenDomOrEvent of [
			"display-setting",
			"search-panel",
			"theme-mode-panel",
			"nav-menu-panel",
			"music-nav-panel",
			"top-row",
			"mj:",
		]) {
			assert.equal(
				siteActionsSrc.includes(forbiddenDomOrEvent),
				false,
				`Pure core src/core/siteActions.ts must not hardcode DOM panel ID or family event "${forbiddenDomOrEvent}".`,
			);
		}

		// R05 2C / E-7: src/core/overlayCoordinator.ts must never hardcode chat/fancybox DOM selectors
		const overlayCoordSrc = fs
			.readFileSync(
				path.join(ROOT_DIR, "src/core/overlayCoordinator.ts"),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		for (const forbiddenSelector of [
			"#chat-modal-layer",
			"data-chat-modal-open",
			"data-chat-modal-active",
			"fancybox__container",
		]) {
			assert.equal(
				overlayCoordSrc.includes(forbiddenSelector),
				false,
				`Pure core src/core/overlayCoordinator.ts must not hardcode host/chat DOM selector "${forbiddenSelector}" (must stay in siteHostAdapter.ts).`,
			);
		}

		const navbarSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/layout/Navbar.astro"),
			"utf8",
		);
		assert.equal(
			navbarSrc.includes("DisplaySettingsIntegrated"),
			false,
			"Navbar.astro must not create/own #display-setting (mounted once in MainGridLayout.astro #site-overlay-layer).",
		);
		assert.ok(
			navbarSrc.includes("siteActions.openSettings") &&
				navbarSrc.includes("siteActions.openNavigationDrawer") &&
				navbarSrc.includes("siteActions.openColorModePanel"),
			"Navbar.astro must delegate topbar overlay buttons through unified siteActions.",
		);

		const mainGridSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/layouts/MainGridLayout.astro"),
			"utf8",
		);
		assert.ok(
			mainGridSrc.includes("DisplaySettingsIntegrated"),
			"MainGridLayout.astro must mount DisplaySettingsIntegrated once inside #site-overlay-layer.",
		);

		const displaySettingsSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/controls/DisplaySettingsIntegrated.svelte",
			),
			"utf8",
		);
		assert.equal(
			displaySettingsSrc.includes("portalToSiteOverlay"),
			false,
			"DisplaySettingsIntegrated.svelte should no longer need portalToSiteOverlay now that MainGridLayout mounts it directly in #site-overlay-layer.",
		);

		const switcherSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/home-themes/SiteStyleSwitcher.svelte",
			),
			"utf8",
		);
		assert.ok(
			switcherSrc.includes("siteActions.selectTheme"),
			"SiteStyleSwitcher.svelte must dispatch theme switches via siteActions.selectTheme.",
		);
		assert.equal(
			switcherSrc.includes("switchHomeThemeWithStatus"),
			false,
			"SiteStyleSwitcher.svelte must not bypass siteActions to call switchHomeThemeWithStatus directly.",
		);
	});

	it("enforces B1 & B2: pure-read getStoredHomeTheme and unified wallpaper catalog consumption", () => {
		const stateSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/home-themes/state.ts"),
			"utf8",
		);
		const getterMatch = stateSrc.match(
			/export function getStoredHomeTheme\(\):[\s\S]*?\n\}/,
		);
		assert.ok(getterMatch, "getStoredHomeTheme must exist in state.ts");
		assert.equal(
			getterMatch[0].includes("localStorage.setItem"),
			false,
			"getStoredHomeTheme must be a pure read with zero localStorage.setItem side effects.",
		);

		const registrySrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/themes/registry.ts"),
			"utf8",
		);
		assert.ok(
			registrySrc.includes("./wallpaperCatalog"),
			"src/themes/registry.ts must import provisional wallpaper assets from ./wallpaperCatalog.",
		);
		assert.equal(
			registrySrc.includes("/wallpapers/"),
			false,
			"src/themes/registry.ts must not inline personal /wallpapers/* paths.",
		);

		for (const ssrConsumer of [
			"src/layouts/Layout.astro",
			"src/components/home-themes/HomeThemeInit.astro",
		]) {
			const src = fs.readFileSync(path.join(ROOT_DIR, ssrConsumer), "utf8");
			assert.ok(
				src.includes("getConfiguredSiteWallpaperAssets"),
				`${ssrConsumer} must consume unified getConfiguredSiteWallpaperAssets().`,
			);
		}

		const heroSrc = fs.readFileSync(
			path.join(
				ROOT_DIR,
				"src/components/home-themes/macaron/ZakkaGrandHero.svelte",
			),
			"utf8",
		);
		assert.ok(
			heroSrc.includes("getRuntimeSiteWallpaperAssets") &&
				heroSrc.includes("resolveEffectiveSiteWallpaper"),
			"ZakkaGrandHero.svelte must consume getRuntimeSiteWallpaperAssets() and resolveEffectiveSiteWallpaper().",
		);

		const wallpaperSectionSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/components/layout/WallpaperSection.astro"),
			"utf8",
		);
		assert.ok(
			wallpaperSectionSrc.includes("__lengxiResolveEffectiveWallpaper") &&
				(wallpaperSectionSrc.match(/wallpaperModeChange/g)?.length ?? 0) >= 3,
			"WallpaperSection.astro multi-image and single-image branches must consume __lengxiResolveEffectiveWallpaper and handle wallpaperModeChange symmetrically.",
		);
	});

	it("enforces B4 & B5: real shared audioService callers, host document lifecycle, neutral siteData, and cross-family post anchors", () => {
		const musicStoreSrc = fs
			.readFileSync(
				path.join(
					ROOT_DIR,
					"src/components/home-themes/macaron/musicStore.svelte.ts",
				),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.ok(
			musicStoreSrc.includes("@/services/audioService"),
			"macaron/musicStore.svelte.ts must consume shared @/services/audioService.",
		);
		assert.equal(
			musicStoreSrc.includes("__fireflyMusic"),
			false,
			"macaron/musicStore.svelte.ts must not access window.__fireflyMusic directly.",
		);
		assert.equal(
			/addEventListener\(\s*["']fm:/.test(musicStoreSrc),
			false,
			"macaron/musicStore.svelte.ts must subscribe via siteAudioService.subscribe() rather than raw fm:* window listeners.",
		);

		const themeChromeSlotSrc = fs
			.readFileSync(
				path.join(
					ROOT_DIR,
					"src/components/home-themes/ThemeChromeSlot.svelte",
				),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.ok(
			themeChromeSlotSrc.includes("@/services/audioService"),
			"ThemeChromeSlot.svelte must read audio initialization state through @/services/audioService.",
		);
		assert.equal(
			themeChromeSlotSrc.includes("__fireflyMusic"),
			false,
			"ThemeChromeSlot.svelte must not access window.__fireflyMusic directly.",
		);

		const layoutInitSrc = fs.readFileSync(
			path.join(ROOT_DIR, "src/utils/layout-init.ts"),
			"utf8",
		);
		assert.ok(
			layoutInitSrc.includes("installSiteAudioServiceGlobal") &&
				layoutInitSrc.includes("ensureSiteHostAdapterRegistered"),
			"layout-init.ts must register host adapter and shared site audio service global.",
		);

		const themeRuntimeSrc = fs
			.readFileSync(
				path.join(
					ROOT_DIR,
					"src/components/home-themes/services/themeRuntime.svelte.ts",
				),
				"utf8",
			)
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.equal(
			/addEventListener\(\s*["']keydown["']/.test(themeRuntimeSrc),
			false,
			"themeRuntime.svelte.ts must not own global Ctrl+K keydown listener (owned by siteHostAdapter.ts).",
		);
		assert.equal(
			/\bsearchOpen\b|\btoastMessage\b/.test(themeRuntimeSrc),
			false,
			"themeRuntime.svelte.ts must not hold global searchOpen/toastMessage state (owned by siteOverlayState.svelte.ts).",
		);

		for (const neutralRouteFile of [
			"src/layouts/MainGridLayout.astro",
			"src/pages/[...page].astro",
			"src/pages/api/theme-shell.json.ts",
		]) {
			const src = fs.readFileSync(
				path.join(ROOT_DIR, neutralRouteFile),
				"utf8",
			);
			assert.ok(
				src.includes("@/services/siteData"),
				`${neutralRouteFile} must import neutral data builders from @/services/siteData.`,
			);
			assert.equal(
				/components\/home-themes\/macaron\//.test(src),
				false,
				`${neutralRouteFile} must not import directly from components/home-themes/macaron/.`,
			);
		}

		for (const feedCardFile of [
			"src/components/layout/PostCard.astro",
			"src/components/home-themes/macaron/MacaronCenterFeed.svelte",
			"src/themes/families/cinema/CinemaHomeFeed.svelte",
		]) {
			const src = fs.readFileSync(path.join(ROOT_DIR, feedCardFile), "utf8");
			assert.ok(
				src.includes("data-post-id"),
				`${feedCardFile} must expose data-post-id for neutral cross-family home anchor handoff.`,
			);
		}

		// 防止首页 SSR 组件在顶层同步读取客户端 homeFeedState 导致 Svelte 5 水合失配与封面图错位
		for (const ssrHomeFeedFile of [
			"src/components/home-themes/macaron/MacaronJournalHome.svelte",
			"src/components/home-themes/macaron/MacaronCenterFeed.svelte",
		]) {
			const src = fs
				.readFileSync(path.join(ROOT_DIR, ssrHomeFeedFile), "utf8")
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/[^\n]*/g, "");
			assert.equal(
				/(?:const|let)\s+\w+\s*=\s*getHomeFeedState\(/.test(
					src.split("onMount(")[0] ?? src,
				),
				false,
				`${ssrHomeFeedFile} must not synchronously read getHomeFeedState() before onMount (causes SSR/hydration mismatch).`,
			);
		}
	});
});
