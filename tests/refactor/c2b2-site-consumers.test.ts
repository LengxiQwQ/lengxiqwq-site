import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { compile } from "svelte/compiler";
import ts from "typescript";
import {
	getConfiguredSiteWallpaperAssets,
	resolveConfiguredSiteWallpaperAssets,
} from "../../src/services/siteWallpaperCatalog";
import { PROVISIONAL_SITE_WALLPAPER_ASSETS } from "../../src/themes/wallpaperCatalog";
import { TOCManager } from "../../src/utils/toc-utils";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

function readRepoFile(relPath: string): string {
	return fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
}

function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

describe("Batch C2B-2: Site Non-Chat Consumers", () => {
	it("forwards assetOverrides, extraAssets, and wallpaperHuePresets in siteWallpaperCatalog", () => {
		const baselineFirst = PROVISIONAL_SITE_WALLPAPER_ASSETS[0];
		const baseLen = PROVISIONAL_SITE_WALLPAPER_ASSETS.length;

		const resolved = resolveConfiguredSiteWallpaperAssets({
			wallpaperHuePresets: {
				"/wallpapers/custom/patched-hero.webp": 288,
				"extra-night.webp": 196,
			},
			assetOverrides: {
				[baselineFirst.id]: {
					label: "覆写樱花坡道",
					desktopSrc: "/wallpapers/custom/patched-hero.webp",
				},
			},
			extraAssets: [
				{
					id: "custom-extra-night",
					label: "内容仓扩展夜空",
					desktopSrc: "/wallpapers/custom/extra-night.webp",
					mobileSrc: "/wallpapers/custom/extra-night-mobile.webp",
					position: "center 20%",
					dot: "#7AA2F7",
					fallbackColor: "#141824",
					darkFallbackColor: "#0E111B",
				},
				// 重复 ID 不得覆盖已有条目或追加重复项
				{
					id: baselineFirst.id,
					label: "重复ID应忽略",
					desktopSrc: "/wallpapers/custom/dup.webp",
					mobileSrc: "/wallpapers/custom/dup.webp",
					position: "center",
					dot: "#000000",
					fallbackColor: "#ffffff",
					darkFallbackColor: "#000000",
				},
			],
		});

		assert.equal(resolved.length, baseLen + 1);
		const patched = resolved.find((item) => item.id === baselineFirst.id);
		assert.ok(patched);
		assert.equal(patched.label, "覆写樱花坡道");
		assert.equal(patched.desktopSrc, "/wallpapers/custom/patched-hero.webp");
		assert.equal(patched.defaultHue, 288);

		const extra = resolved.find((item) => item.id === "custom-extra-night");
		assert.ok(extra);
		assert.equal(extra.label, "内容仓扩展夜空");
		assert.equal(extra.defaultHue, 196);

		// 原始只读基线不得被就地污染
		assert.notEqual(PROVISIONAL_SITE_WALLPAPER_ASSETS[0].label, "覆写樱花坡道");
		assert.ok(getConfiguredSiteWallpaperAssets().length >= baseLen);
	});

	it("binds a stable click handler in TOCManager and removes all listeners on rebind and cleanup", () => {
		const tocSrc = stripComments(readRepoFile("src/utils/toc-utils.ts"));
		assert.equal(
			tocSrc.includes("this.handleClick.bind(this)"),
			false,
			"TOCManager must not create anonymous bound functions on every bindClickEvents() call.",
		);

		type Listener = (event: Event) => void;
		interface MockAnchor {
			href: string;
			dataset: Record<string, string>;
			listeners: Map<string, Set<Listener>>;
			removedCount: number;
			classList: { add: () => void; remove: () => void };
			getAttribute: (name: string) => string | null;
			addEventListener: (type: string, fn: Listener) => void;
			removeEventListener: (type: string, fn: Listener) => void;
			getBoundingClientRect: () => { top: number; bottom: number };
		}

		const createMockAnchor = (headingId: string): MockAnchor => {
			const listeners = new Map<string, Set<Listener>>();
			const anchor: MockAnchor = {
				href: `#${headingId}`,
				dataset: { headingId },
				listeners,
				removedCount: 0,
				classList: {
					add() {},
					remove() {},
				},
				getAttribute(name: string) {
					return name === "href" ? anchor.href : null;
				},
				addEventListener(type: string, fn: Listener) {
					let set = listeners.get(type);
					if (!set) {
						set = new Set();
						listeners.set(type, set);
					}
					set.add(fn);
				},
				removeEventListener(type: string, fn: Listener) {
					const set = listeners.get(type);
					if (set?.delete(fn)) {
						anchor.removedCount += 1;
					}
				},
				getBoundingClientRect() {
					return { top: 0, bottom: 24 };
				},
			};
			return anchor;
		};

		const anchor1 = createMockAnchor("sec-1");
		const anchor2 = createMockAnchor("sec-2");
		const heading1 = {
			id: "sec-1",
			tagName: "H2",
			textContent: "Section 1",
			cloneNode() {
				return {
					textContent: "Section 1",
					querySelectorAll: () => [],
				};
			},
			getAttribute: () => null,
			getBoundingClientRect: () => ({ top: 300, bottom: 340 }),
		};
		const heading2 = {
			id: "sec-2",
			tagName: "H2",
			textContent: "Section 2",
			cloneNode() {
				return {
					textContent: "Section 2",
					querySelectorAll: () => [],
				};
			},
			getAttribute: () => null,
			getBoundingClientRect: () => ({ top: 600, bottom: 640 }),
		};

		const g = globalThis as unknown as Record<string, unknown>;
		const prevDoc = g.document;
		const prevWin = g.window;
		const prevIO = g.IntersectionObserver;
		let observerDisconnected = 0;
		const scrolledCalls: Array<{ top: number; behavior: string }> = [];

		try {
			class MockIntersectionObserver {
				observe() {}
				disconnect() {
					observerDisconnected += 1;
				}
			}
			g.IntersectionObserver = MockIntersectionObserver;
			g.window = {
				innerHeight: 900,
				pageYOffset: 100,
				scrollTo(opts: { top: number; behavior: string }) {
					scrolledCalls.push(opts);
				},
				setTimeout,
			};
			g.document = {
				getElementById(id: string) {
					if (id === "toc-content") {
						return {
							querySelectorAll: () => [anchor1, anchor2],
							getBoundingClientRect: () => ({ top: 0, bottom: 100 }),
						};
					}
					if (id === "sec-1") return heading1;
					if (id === "sec-2") return heading2;
					return null;
				},
				querySelector(selector: string) {
					if (selector === ".custom-md") {
						return {
							querySelectorAll: () => [heading1, heading2],
						};
					}
					return null;
				},
			};

			const manager = new TOCManager({
				contentId: "toc-content",
				indicatorId: "toc-indicator",
				maxLevel: 3,
				scrollOffset: 80,
			});

			manager.attach();
			assert.equal(anchor1.listeners.get("click")?.size, 1);
			assert.equal(anchor2.listeners.get("click")?.size, 1);

			// 模拟点击跳转
			const boundClick = Array.from(anchor1.listeners.get("click") ?? [])[0];
			let prevented = false;
			boundClick({
				currentTarget: anchor1,
				preventDefault() {
					prevented = true;
				},
			} as unknown as Event);
			assert.equal(prevented, true);
			assert.deepEqual(scrolledCalls, [{ top: 320, behavior: "smooth" }]);

			// 重复绑定先解绑旧引用，绝不产生重复监听
			manager.bindClickEvents();
			assert.equal(anchor1.listeners.get("click")?.size, 1);
			assert.equal(anchor1.removedCount, 1);
			assert.equal(anchor2.removedCount, 1);

			// cleanup() 精确解绑所有锚点点击事件并断开 observer
			manager.cleanup();
			assert.equal(anchor1.listeners.get("click")?.size, 0);
			assert.equal(anchor2.listeners.get("click")?.size, 0);
			assert.equal(anchor1.removedCount, 2);
			assert.equal(anchor2.removedCount, 2);
			assert.equal(observerDisconnected, 1);
		} finally {
			if (prevDoc === undefined) delete g.document;
			else g.document = prevDoc;
			if (prevWin === undefined) delete g.window;
			else g.window = prevWin;
			if (prevIO === undefined) delete g.IntersectionObserver;
			else g.IntersectionObserver = prevIO;
		}
	});

	it("includes tags array in allPostMeta.json.ts output", () => {
		const src = readRepoFile("src/pages/api/allPostMeta.json.ts");
		assert.match(
			src,
			/tags:\s*post\.data\.tags\s*\|\|\s*\[\]/,
			"allPostMeta.json.ts must emit tags: post.data.tags || [].",
		);
	});

	it("wires MacaronNavbar drawer registration, Escape preventDefault, non-self-locking inert, and /[1-9]\\d*/ pagination", () => {
		const src = stripComments(
			readRepoFile("src/components/home-themes/macaron/MacaronNavbar.svelte"),
		);

		assert.ok(
			src.includes("registerNavigationDrawerHandler"),
			"MacaronNavbar must register its navigation drawer handler via registerNavigationDrawerHandler.",
		);
		assert.match(
			src,
			/function\s+isElementVisible[\s\S]*?el\??\.isConnected[\s\S]*?el\.closest\("\[inert\]"\)[\s\S]*?style\.display\s*!==\s*"none"[\s\S]*?style\.visibility\s*!==\s*"hidden"[\s\S]*?el\.getClientRects\(\)\.length\s*>\s*0/,
			"MacaronNavbar isElementVisible must verify isConnected, !closest('[inert]'), display/visibility, and getClientRects().length > 0.",
		);
		assert.match(
			src,
			/registerNavigationDrawerHandler\([\s\S]*?!isElementVisible\(headerEl\)[\s\S]*?return\s+false;/,
			"MacaronNavbar drawer handler must reject ancestor-hidden header via isElementVisible(headerEl) so mobile /chat/ falls back to #nav-menu-panel.",
		);
		assert.equal(
			src.includes("acquireSiteChromeInertHandle"),
			false,
			"MacaronNavbar must NOT call acquireSiteChromeInertHandle() while drawer DOM lives inside #theme-chrome-top.",
		);
		assert.ok(
			src.includes('acquireDocumentScrollLock("macaron-nav-drawer")'),
			"MacaronNavbar must keep document scroll lock for mobile drawer.",
		);
		assert.match(
			src,
			/if\s*\(\s*e\.key\s*===\s*"Escape"\s*\)\s*\{[\s\S]*?e\.defaultPrevented[\s\S]*?e\.isComposing[\s\S]*?hasActiveBlockingModal\(document\)[\s\S]*?isSearchOverlayOpen\(\)[\s\S]*?e\.preventDefault\(\)/,
			"MacaronNavbar Escape handler must yield to active blocking modals/search overlay and preventDefault() when closing its own overlay.",
		);
		assert.match(
			src,
			/function\s+openMobileDrawer\([\s\S]*?siteActions\.closeAllOverlays\(\);[\s\S]*?mobileDrawerOpen\s*=\s*true;/,
			"MacaronNavbar unified openMobileDrawer must close other site overlays before opening drawer.",
		);
		assert.match(
			src,
			/registerNavigationDrawerHandler\([\s\S]*?dismissMobileDrawer\(\);[\s\S]*?openMobileDrawer\(/,
			"MacaronNavbar registerNavigationDrawerHandler must delegate to unified openMobileDrawer / dismissMobileDrawer.",
		);
		assert.match(
			src,
			/mj-mobile-trigger[\s\S]*?dismissMobileDrawer\(\);[\s\S]*?openMobileDrawer\(mobileTriggerEl\);/,
			"MacaronNavbar mobile trigger must delegate to unified openMobileDrawer / dismissMobileDrawer.",
		);
		assert.equal(
			/\/\^\\\/\\d\+\$\//.test(src),
			false,
			"MacaronNavbar must not use /^\\/\\d+$/ which falsely matches /0.",
		);
		assert.match(
			src,
			/\/\^\\\/\[1-9\]\\d\*\$\//,
			"MacaronNavbar home pagination regex must match only positive integers /^\\/[1-9]\\d*$/.",
		);

		const paginationRe = /^\/[1-9]\d*$/;
		assert.equal(paginationRe.test("/0"), false);
		assert.equal(paginationRe.test("/01"), false);
		assert.equal(paginationRe.test("/1"), true);
		assert.equal(paginationRe.test("/2"), true);
		assert.equal(paginationRe.test("/12"), true);
	});

	it("cleans up window drag listeners on disconnect, pointercancel, blur, swup:content:replace, and pagehide in MusicPlayerView", () => {
		const src = readRepoFile("src/components/features/MusicPlayerView.astro");

		assert.ok(src.includes("cleanupVolDrag"));
		assert.ok(
			src.includes("!widget.isConnected || !ui.volContainer.isConnected"),
		);
		assert.ok(src.includes('window.addEventListener("pointercancel"'));
		assert.ok(src.includes('window.addEventListener("blur"'));
		assert.ok(src.includes('window.removeEventListener("blur"'));
		assert.equal(
			src.includes('ui.volContainer.addEventListener("pointermove"'),
			false,
			"MusicPlayerView must avoid duplicate volContainer + window pointermove listeners double-calling mgr.setVolume().",
		);
		assert.ok(src.includes("swup:content:replace"));
		assert.ok(src.includes("pagehide"));
	});

	it("preserves modifier/middle-click navigation, removes double $: race, and defers panel close for Swup in Search.svelte", () => {
		const src = readRepoFile("src/components/controls/Search.svelte");

		assert.match(
			src,
			/event\.metaKey\s*\|\|\s*event\.ctrlKey\s*\|\|\s*event\.shiftKey\s*\|\|\s*event\.altKey\s*\|\|\s*event\.button\s*!==\s*0/,
			"Search.svelte must preserve modifier keys and middle-click open-in-new-tab.",
		);
		assert.equal(
			/\$:\s*if\s*\(initialized/.test(src),
			false,
			"Search.svelte must not retain competing double $: reactive search blocks.",
		);
		assert.match(
			src,
			/setTimeout\([\s\S]*?closeSearchPanel\(\)[\s\S]*?,\s*0\)/,
			"Search.svelte must defer closing the result panel via setTimeout(..., 0) to avoid interrupting Swup 4 click delegation.",
		);
		assert.ok(
			src.includes("swup:content:replace"),
			"Search.svelte must listen to swup:content:replace to clean up the search panel.",
		);
	});

	it("isolates dev wallpaper hue preview from persistent setHue() and auto-restores on exit in DisplaySettingsIntegrated", () => {
		const src = stripComments(
			readRepoFile("src/components/controls/DisplaySettingsIntegrated.svelte"),
		);

		assert.ok(src.includes("savedHueBeforePreview"));
		assert.ok(src.includes("applyPreviewHueToDocument"));
		assert.ok(
			src.includes('document.documentElement.style.setProperty("--hue"'),
		);
		assert.ok(src.includes("FLOATING_PANEL_CLOSE_EVENT"));
		assert.ok(src.includes("restoreHueFromPreview"));

		const beginPreviewMatch = src.match(
			/function beginDevHuePreview\(\)[\s\S]*?\n\}/,
		);
		assert.ok(beginPreviewMatch, "beginDevHuePreview must exist");
		assert.match(
			beginPreviewMatch[0],
			/rawStoredHue\s*&&\s*rawStoredHue\s*!==\s*"165"/,
			"beginDevHuePreview must filter legacy hue '165' and fall back to getHue().",
		);
		assert.ok(
			beginPreviewMatch[0].includes("getHue()"),
			"beginDevHuePreview must fall back to getHue() when stored hue is empty or legacy '165'.",
		);

		const selectWpMatch = src.match(/function selectWallpaper\([\s\S]*?\n\}/);
		assert.ok(selectWpMatch, "selectWallpaper must exist");
		assert.equal(
			selectWpMatch[0].includes("setHue("),
			false,
			"selectWallpaper(previewOnly: true) must NOT call persistent setHue().",
		);
		assert.ok(
			selectWpMatch[0].includes("applyPreviewHueToDocument"),
			"selectWallpaper must apply preview hue only to document style.",
		);

		assert.match(
			src,
			/if\s*\(\s*isDevHuePreviewActive\s*\|\|\s*\(isDev\s*&&\s*currentMode\s*===\s*"preset"\)\s*\)\s*\{\s*applyPreviewHueToDocument\(currentHue\);\s*return;\s*\}/,
			"Hue $effect must skip persistent setHue() during dev preset preview.",
		);

		const savePresetsMatch = src.match(
			/async function savePresetsToProject\(\)[\s\S]*?\n\}/,
		);
		assert.ok(savePresetsMatch, "savePresetsToProject must exist");
		assert.ok(
			savePresetsMatch[0].includes("setHue(targetHue)"),
			"Explicit savePresetsToProject must persist hue via setHue(targetHue).",
		);

		const restorePreviewMatch = src.match(
			/function restoreHueFromPreview\([\s\S]*?\n\}/,
		);
		assert.ok(restorePreviewMatch, "restoreHueFromPreview must exist");
		assert.match(
			restorePreviewMatch[0],
			/if\s*\(\s*isWorkspacePageActive\(\)\s*\)\s*\{\s*return;\s*\}/,
			"restoreHueFromPreview must only clear local preview flags and never rewrite --hue or dispatch switchWallpaper inside chat workspace.",
		);
		assert.ok(
			src.includes("window.addEventListener(\n\t\tHOME_THEME_CHANGE_EVENT") &&
				src.includes(
					"window.removeEventListener(\n\t\t\tHOME_THEME_CHANGE_EVENT",
				) &&
				src.includes(
					"window.addEventListener(\n\t\tSITE_WALLPAPER_CHANGE_EVENT",
				) &&
				src.includes(
					"window.removeEventListener(\n\t\t\tSITE_WALLPAPER_CHANGE_EVENT",
				),
			"DisplaySettingsIntegrated must subscribe and clean up HOME_THEME_CHANGE_EVENT and SITE_WALLPAPER_CHANGE_EVENT.",
		);
		assert.match(
			src,
			/const handleWpChange = \(event: Event\) => \{[\s\S]*?if\s*\(customEvent\.detail\?\.previewOnly\)\s*return;/,
			"handleWpChange must ignore previewOnly wallpaper events so formal activeWallpaperSrc is untouched.",
		);
	});

	it("recomputes #outdated-card idempotently on astro:page-load and swup:content:replace in posts/[...slug].astro", () => {
		const src = readRepoFile("src/pages/posts/[...slug].astro");

		assert.ok(src.includes("data-published="));
		assert.ok(src.includes("data-updated="));
		assert.ok(src.includes("__postOutdatedCardInit"));
		assert.ok(src.includes('document.addEventListener("astro:page-load"'));
		assert.ok(src.includes('document.addEventListener("swup:content:replace"'));
	});

	it("guards home page device-class resize listener once with __homeDeviceClassInit in [...page].astro", () => {
		const src = readRepoFile("src/pages/[...page].astro");

		assert.ok(src.includes("__homeDeviceClassInit"));
		assert.ok(src.includes("device-"));
		assert.ok(
			src.includes("mobile") &&
				src.includes("tablet") &&
				src.includes("desktop"),
		);
	});

	it("removes duplicate static Fancybox CSS imports from dynamic/index.astro so FancyboxManager loads on demand", () => {
		const src = readRepoFile("src/pages/dynamic/index.astro");

		assert.equal(
			src.includes("@fancyapps/ui/dist/fancybox/fancybox.css"),
			false,
			"dynamic/index.astro must not statically import fancybox.css.",
		);
		assert.equal(
			src.includes("@/styles/fancybox-custom.css"),
			false,
			"dynamic/index.astro must not statically import fancybox-custom.css.",
		);
		assert.ok(
			src.includes('data-fancybox="dynamic-gallery-probe"'),
			"dynamic/index.astro must expose hidden data-fancybox probe so FancyboxManager.astro injects CSS on demand.",
		);
	});

	it("pauses and resumes SakuraEffect across workspace pages without duplicating listeners", () => {
		const src = readRepoFile("src/components/features/SakuraEffect.astro");

		assert.ok(
			src.includes('getAttribute("data-scroll-owner") === "workspace"'),
		);
		assert.ok(src.includes("pausedForWorkspace"));
		assert.ok(src.includes("syncWorkspaceSakura"));
		assert.ok(src.includes("window.sakuraInitialized"));
	});

	it("scopes Live2DWidget MutationObserver to widget root and never observes document.body", () => {
		const src = stripComments(
			readRepoFile("src/components/features/Live2DWidget.astro"),
		);

		assert.equal(
			/tipObserver\.observe\(\s*document\.body/.test(src),
			false,
			"Live2DWidget.astro must never observe document.body.",
		);
		assert.ok(
			src.includes("tipObserver.disconnect()"),
			"Live2DWidget.astro must disconnect tipObserver on hide/destroy.",
		);
		assert.ok(
			src.includes(
				"root === document.body || root === document.documentElement",
			),
			"Live2DWidget.astro observeTipRoot must explicitly reject document.body and document.documentElement.",
		);
		assert.ok(
			src.includes("function setLive2DRootHidden(hidden: boolean)"),
			"Live2DWidget.astro must define setLive2DRootHidden(hidden) to sync container, #pio-container, and plugin root.",
		);
		assert.match(
			src,
			/function syncWorkspaceVisibility[\s\S]*?if\s*\(inWorkspace\)\s*\{\s*disconnectTipObserver\(\);\s*setLive2DRootHidden\(true\);\s*return;\s*\}/,
			"Live2DWidget.astro must hide Live2D roots and disconnect tipObserver when entering workspace.",
		);
		assert.match(
			src,
			/function syncWorkspaceVisibility[\s\S]*?setLive2DRootHidden\(false\);/,
			"Live2DWidget.astro must restore Live2D roots when leaving workspace on non-mobile viewports.",
		);
	});

	it("reads committed pathname in SiteStyleSwitcher and guards SiteOverlayHost Escape with hasActiveBlockingModal", () => {
		const switcherSrc = stripComments(
			readRepoFile("src/components/home-themes/SiteStyleSwitcher.svelte"),
		);
		assert.ok(
			switcherSrc.includes(
				'import { getCommittedPathname } from "@/core/selectionStore";',
			),
			"SiteStyleSwitcher must import getCommittedPathname from @/core/selectionStore.",
		);
		const syncStateMatch = switcherSrc.match(
			/function syncState\(\)[\s\S]*?\n\}/,
		);
		assert.ok(syncStateMatch, "syncState must exist in SiteStyleSwitcher");
		assert.ok(
			syncStateMatch[0].includes("isCustomThemeRoute(getCommittedPathname())"),
			"SiteStyleSwitcher.syncState must read getCommittedPathname() instead of window.location.pathname.",
		);
		assert.equal(
			syncStateMatch[0].includes("window.location.pathname"),
			false,
			"SiteStyleSwitcher.syncState must not read speculative window.location.pathname.",
		);

		const overlayHostSrc = stripComments(
			readRepoFile("src/components/layout/SiteOverlayHost.svelte"),
		);
		assert.ok(
			overlayHostSrc.includes(
				'import { hasActiveBlockingModal } from "@/core/overlayCoordinator";',
			),
			"SiteOverlayHost must import hasActiveBlockingModal from @/core/overlayCoordinator.",
		);
		assert.match(
			overlayHostSrc,
			/const onKeydown = \(event: KeyboardEvent\) => \{[\s\S]*?event\.defaultPrevented\s*\|\|\s*event\.isComposing\s*\|\|\s*hasActiveBlockingModal\(document\)/,
			"SiteOverlayHost Escape handler must guard with defaultPrevented, isComposing, and hasActiveBlockingModal(document).",
		);
	});

	it("re-checks data-chat-page after awaits and clears setInterval handle in SpineModel.astro", () => {
		const src = readRepoFile("src/components/features/SpineModel.astro");

		assert.match(
			src,
			/await loadSpineRuntime\(\);[\s\S]*?data-chat-page[\s\S]*?window\.__spineModelInitializing\s*=\s*false;\s*return;/,
			"SpineModel.astro must re-check data-chat-page after await loadSpineRuntime().",
		);
		assert.match(
			src,
			/await waitForSpine\(\);[\s\S]*?data-chat-page[\s\S]*?window\.__spineModelInitializing\s*=\s*false;\s*return;/,
			"SpineModel.astro must re-check data-chat-page after await waitForSpine().",
		);
		assert.ok(
			src.includes("window.__spineIdleIntervalId = setInterval("),
			"SpineModel.astro must store idle setInterval handle.",
		);
		assert.ok(
			src.includes("clearInterval(window.__spineIdleIntervalId)"),
			"SpineModel.astro must clearInterval on cleanup/chat workspace enter.",
		);
		assert.match(
			src,
			/const handlePostNavigation = \(\) => \{[\s\S]*?isWorkspaceDocument\(\)[\s\S]*?cleanupSpineModel\(\);/,
			"SpineModel.astro handlePostNavigation must call cleanupSpineModel() when entering any workspace document.",
		);
	});
});

function extractPagefindInlineScript(astroSource: string): string {
	const match = astroSource.match(
		/<script\b[^>]*is:inline[^>]*define:vars=\{\{\s*scriptUrl:\s*url\(['"]\/pagefind\/pagefind\.js['"]\)\s*\}\}[^>]*>([\s\S]*?)<\/script>/,
	);
	assert.ok(
		match?.[1],
		"Expected Pagefind <script is:inline define:vars={{ scriptUrl: url('/pagefind/pagefind.js') }}> block.",
	);
	return match[1];
}

describe("Batch R2-3 (D6 + P1-08): Overlay Focus Trap, Visible Focus Return & Retryable Pagefind Loader", () => {
	it("enforces MacaronNavbar unified drawer entry, C5 visibility/tick guards, Tab trap, and DOM-visibility resize dismissal without >= 1120 magic number", () => {
		const rawSrc = readRepoFile(
			"src/components/home-themes/macaron/MacaronNavbar.svelte",
		);
		const src = stripComments(rawSrc);
		const scriptMatch = src.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
		assert.ok(scriptMatch?.[1], "MacaronNavbar must contain a <script> block.");
		const scriptSrc = scriptMatch[1];

		assert.equal(
			/>=\s*1120/.test(scriptSrc),
			false,
			"MacaronNavbar <script> must not hardcode a >= 1120 viewport magic number.",
		);
		assert.ok(
			src.includes("bind:this={drawerEl}"),
			"MacaronNavbar must bind drawerEl to the .mj-drawer dialog element.",
		);
		assert.match(
			scriptSrc,
			/function\s+isSearchOverlayOpen\(\):\s*boolean\s*\{[\s\S]*?isElementVisible\(\s*document\.querySelector<HTMLElement>\("\.mj-search-overlay"\)/,
			"MacaronNavbar must detect active search overlay via isElementVisible(document.querySelector('.mj-search-overlay')).",
		);
		assert.match(
			scriptSrc,
			/function\s+getVisibleFocusables\(root:\s*HTMLElement\):\s*HTMLElement\[\]\s*\{[\s\S]*?querySelectorAll<HTMLElement>[\s\S]*?\.filter\(isElementVisible\)/,
			"MacaronNavbar getVisibleFocusables must filter focusables with isElementVisible.",
		);
		assert.match(
			scriptSrc,
			/function\s+openMobileDrawer\([\s\S]*?tick\(\)\.then\(\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*!mobileDrawerOpen\s*\|\|\s*!drawerEl\s*\)\s*return;[\s\S]*?getVisibleFocusables\(drawerEl\)\[0\]\s*\?\?\s*drawerEl[\s\S]*?focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar openMobileDrawer must re-check mobileDrawerOpen && drawerEl after tick() (C5) before focusing with preventScroll: true.",
		);
		assert.match(
			scriptSrc,
			/function\s+dismissMobileDrawer\(\)[\s\S]*?tick\(\)\.then\(\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*isElementVisible\(returnTarget\)\s*\)\s*\{\s*returnTarget\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}\s*else\s+if\s*\(\s*isElementVisible\(mobileTriggerEl\)\s*\)\s*\{\s*mobileTriggerEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}/,
			"MacaronNavbar dismissMobileDrawer must only restore focus to visible returnTarget or mobileTriggerEl with preventScroll: true.",
		);
		assert.match(
			scriptSrc,
			/if\s*\(\s*e\.key\s*===\s*"Tab"\s*&&\s*mobileDrawerOpen\s*&&\s*drawerEl\s*\)\s*\{[\s\S]*?e\.defaultPrevented[\s\S]*?hasActiveBlockingModal\(document\)[\s\S]*?isSearchOverlayOpen\(\)[\s\S]*?getVisibleFocusables\(drawerEl\)[\s\S]*?drawerEl\.focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar Tab trap must yield to defaultPrevented, blocking modals, and .mj-search-overlay (C5) and handle empty/outside focus safely.",
		);
		assert.match(
			scriptSrc,
			/const\s+onResize\s*=\s*\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*!mobileDrawerOpen\s*\)\s*return;[\s\S]*?!isElementVisible\(headerEl\)\s*\|\|\s*\(\s*!isElementVisible\(drawerReturnFocusEl\)\s*&&\s*!isElementVisible\(mobileTriggerEl\)\s*\)[\s\S]*?drawerEl\.contains\(document\.activeElement\)[\s\S]*?getVisibleFocusables\(headerEl\)\[0\][\s\S]*?focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar onResize must auto-dismiss based on DOM visibility and only fallback-focus headerEl when focus was inside drawerEl.",
		);
		assert.ok(
			scriptSrc.includes(
				'window.addEventListener("resize", onResize, { passive: true });',
			) &&
				scriptSrc.includes('window.removeEventListener("resize", onResize);'),
			"MacaronNavbar must symmetrically register and remove its onResize listener.",
		);
	});

	it("enforces unified Escape guards, visible focus return, and visible Tab trapping in SiteStyleSwitcher and MacaronSearchModal", () => {
		const switcherSrc = stripComments(
			readRepoFile("src/components/home-themes/SiteStyleSwitcher.svelte"),
		);
		assert.ok(
			switcherSrc.includes(
				'import { hasActiveBlockingModal } from "@/core/overlayCoordinator";',
			),
			"SiteStyleSwitcher must import hasActiveBlockingModal.",
		);
		assert.ok(
			switcherSrc.includes("bind:this={triggerBtnEl}"),
			"SiteStyleSwitcher must bind triggerBtnEl to its trigger button.",
		);
		assert.match(
			switcherSrc,
			/function\s+isElementVisible[\s\S]*?el\??\.isConnected[\s\S]*?el\.closest\("\[inert\]"\)[\s\S]*?style\.display\s*!==\s*"none"[\s\S]*?style\.visibility\s*!==\s*"hidden"[\s\S]*?el\.getClientRects\(\)\.length\s*>\s*0/,
			"SiteStyleSwitcher isElementVisible must satisfy C5 visibility checks.",
		);
		assert.match(
			switcherSrc,
			/function\s+isSearchOverlayOpen\(\):\s*boolean\s*\{[\s\S]*?\.mj-search-overlay/,
			"SiteStyleSwitcher must detect open .mj-search-overlay via isElementVisible.",
		);
		assert.match(
			switcherSrc,
			/const\s+handleKeydown\s*=\s*\(e:\s*KeyboardEvent\)\s*=>\s*\{[\s\S]*?e\.key\s*!==\s*"Escape"[\s\S]*?!isOpen[\s\S]*?e\.defaultPrevented[\s\S]*?e\.isComposing[\s\S]*?hasActiveBlockingModal\(document\)[\s\S]*?isSearchOverlayOpen\(\)[\s\S]*?e\.preventDefault\(\);[\s\S]*?isOpen\s*=\s*false;[\s\S]*?if\s*\(\s*isElementVisible\(triggerBtnEl\)\s*\)\s*\{\s*triggerBtnEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}/,
			"SiteStyleSwitcher handleKeydown must guard Escape uniformly, preventDefault, close, and restore focus only if triggerBtnEl is visible.",
		);

		const searchSrc = stripComments(
			readRepoFile(
				"src/components/home-themes/macaron/MacaronSearchModal.svelte",
			),
		);
		assert.ok(
			searchSrc.includes(
				'import { hasActiveBlockingModal } from "@/core/overlayCoordinator";',
			),
			"MacaronSearchModal must import hasActiveBlockingModal.",
		);
		assert.match(
			searchSrc,
			/function\s+isElementVisible[\s\S]*?el\??\.isConnected[\s\S]*?el\.closest\("\[inert\]"\)[\s\S]*?style\.display\s*!==\s*"none"[\s\S]*?style\.visibility\s*!==\s*"hidden"[\s\S]*?el\.getClientRects\(\)\.length\s*>\s*0/,
			"MacaronSearchModal isElementVisible must satisfy C5 visibility checks.",
		);
		assert.match(
			searchSrc,
			/if\s*\(\s*!skipFocusRestore\s*&&\s*isElementVisible\(previousActiveEl\)\s*\)\s*\{\s*previousActiveEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}/,
			"MacaronSearchModal must restore focus only when previousActiveEl is connected and visible.",
		);
		assert.match(
			searchSrc,
			/function\s+handleKeydown\(e:\s*KeyboardEvent\)\s*\{[\s\S]*?if\s*\(\s*!open\s*\|\|\s*e\.defaultPrevented\s*\|\|\s*e\.isComposing\s*\|\|\s*e\.keyCode\s*===\s*229\s*\)/,
			"MacaronSearchModal handleKeydown must guard open, defaultPrevented, isComposing, and keyCode === 229.",
		);
		assert.match(
			searchSrc,
			/if\s*\(\s*e\.key\s*===\s*"Escape"\s*\)\s*\{\s*if\s*\(\s*hasActiveBlockingModal\(document\)\s*\)\s*return;[\s\S]*?e\.preventDefault\(\);[\s\S]*?onClose\(\);/,
			"MacaronSearchModal Escape must yield to active blocking modals.",
		);
		assert.match(
			searchSrc,
			/else\s+if\s*\(\s*e\.key\s*===\s*"Tab"\s*&&\s*dialogEl\s*\)\s*\{\s*if\s*\(\s*hasActiveBlockingModal\(document\)\s*\)\s*return;[\s\S]*?getVisibleFocusables\(dialogEl\)[\s\S]*?dialogEl\.focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronSearchModal Tab trap must yield to active blocking modals, filter by isElementVisible, and handle empty/outside focus safely.",
		);
	});

	it("executes extracted Navbar.astro and search.astro Pagefind loaders in VM: clears failed state without mock, retries cleanly, and deduplicates reuse", async () => {
		const navbarScript = extractPagefindInlineScript(
			readRepoFile("src/components/layout/Navbar.astro"),
		);
		const searchAstroSource = readRepoFile("src/pages/search.astro");
		const layoutCloseIdx = searchAstroSource.lastIndexOf("</MainGridLayout>");
		const scriptStartIdx = searchAstroSource.indexOf("<script is:inline");
		assert.ok(
			scriptStartIdx >= 0 && layoutCloseIdx > scriptStartIdx,
			"search.astro Pagefind inline script must live inside <MainGridLayout> (#swup-container) so Swup unmounts it on leave and loads it on soft-nav",
		);
		const searchScript = extractPagefindInlineScript(searchAstroSource);

		const navbarSvelteSrc = stripComments(
			readRepoFile("src/components/home-themes/macaron/MacaronNavbar.svelte"),
		);
		assert.equal(
			navbarSvelteSrc.includes("document.activeElement !== document.body") &&
				navbarSvelteSrc.includes(
					"document.activeElement !== document.documentElement",
				),
			true,
			"MacaronNavbar openMobileDrawer must exclude document.body and document.documentElement so mobileTriggerEl fallback & resize dismissal remain reachable",
		);

		const createPagefindSandbox = (
			fetchImpl: (
				input: string,
				init?: { method?: string },
			) => Promise<{ ok: boolean; status: number }>,
		) => {
			const docEvents: string[] = [];
			const winEvents: string[] = [];
			const loggedErrors: unknown[][] = [];

			const mockModuleUrl =
				"data:text/javascript," +
				encodeURIComponent(
					`export let lastOptions = null;
					export async function options(opts) { lastOptions = opts; }
					export async function search(query) { return { results: [{ id: query }] }; }`,
				);

			const win: Record<string, unknown> = {
				dispatchEvent(evt: { type: string }) {
					winEvents.push(evt.type);
					return true;
				},
			};
			const doc = {
				dispatchEvent(evt: { type: string }) {
					docEvents.push(evt.type);
					return true;
				},
			};

			const context = vm.createContext({
				window: win,
				document: doc,
				scriptUrl: mockModuleUrl,
				fetch: fetchImpl,
				CustomEvent,
				Event,
				Promise,
				console: {
					log() {},
					warn() {},
					error(...args: unknown[]) {
						loggedErrors.push(args);
					},
				},
			});

			const runScript = (code: string, filename: string) => {
				const script = new vm.Script(code, {
					filename,
					importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
				});
				return script.runInContext(context);
			};

			return {
				win,
				docEvents,
				winEvents,
				loggedErrors,
				runScript,
			};
		};

		// 场景 1 & 2: Navbar.astro 首次 500 失败不写假对象、清空共享槽、双派发 1 次 pagefindloaderror，
		// 随后重试 200 成功挂载真 pagefind 并双派发 1 次 pagefindready
		let nextStatus = 500;
		const headCalls: Array<{ url: string; method?: string }> = [];
		const sb1 = createPagefindSandbox(async (input, init) => {
			headCalls.push({ url: input, method: init?.method });
			return { ok: nextStatus >= 200 && nextStatus < 300, status: nextStatus };
		});

		sb1.runScript(navbarScript, "Navbar.astro#pagefind");
		assert.equal(typeof sb1.win.__loadPagefind, "function");

		const loadFn1 = sb1.win.__loadPagefind as () => Promise<void>;
		const p1 = loadFn1();
		const p2 = loadFn1();
		assert.strictEqual(p1, p2, "Concurrent calls must share the same promise.");
		assert.strictEqual(sb1.win.__pagefindLoadPromise, p1);
		assert.strictEqual(sb1.win.__pagefindLoading, p1);
		await p1;

		assert.equal(headCalls.length, 1);
		assert.equal(headCalls[0].method, "HEAD");
		assert.equal(
			sb1.win.pagefind,
			undefined,
			"Failed Pagefind load must NEVER write a fake mock window.pagefind.",
		);
		assert.equal(sb1.win.__pagefindLoadPromise, undefined);
		assert.equal(sb1.win.__pagefindLoading, undefined);
		assert.deepEqual(sb1.docEvents, ["pagefindloaderror"]);
		assert.deepEqual(sb1.winEvents, ["pagefindloaderror"]);

		// 真正重试并成功
		nextStatus = 200;
		await loadFn1();

		assert.equal(headCalls.length, 2, "Retry must perform a fresh HEAD fetch.");
		const loadedPagefind = sb1.win.pagefind as {
			search: (q: string) => Promise<{ results: Array<{ id: string }> }>;
			lastOptions?: { excerptLength?: number };
		};
		assert.equal(typeof loadedPagefind?.search, "function");
		assert.equal(loadedPagefind.lastOptions?.excerptLength, 20);
		assert.deepEqual(
			JSON.parse(JSON.stringify(await loadedPagefind.search("astro"))),
			{
				results: [{ id: "astro" }],
			},
		);
		assert.deepEqual(sb1.docEvents, ["pagefindloaderror", "pagefindready"]);
		assert.deepEqual(sb1.winEvents, ["pagefindloaderror", "pagefindready"]);

		// 就绪后再次调用短路返回，零重复请求/派发
		await loadFn1();
		assert.equal(headCalls.length, 2);
		assert.deepEqual(sb1.docEvents, ["pagefindloaderror", "pagefindready"]);
		assert.deepEqual(sb1.winEvents, ["pagefindloaderror", "pagefindready"]);

		// 场景 3: search.astro 命中既有 Navbar.astro 的 window.__loadPagefind，不重复 fetch 也不重复派发事件
		let reuseFetchCount = 0;
		let releaseFetch!: () => void;
		const fetchGate = new Promise<void>((resolve) => {
			releaseFetch = resolve;
		});
		const sb2 = createPagefindSandbox(async () => {
			reuseFetchCount += 1;
			await fetchGate;
			return { ok: true, status: 200 };
		});

		sb2.runScript(navbarScript, "Navbar.astro#pagefind-reuse");
		sb2.runScript(searchScript, "search.astro#pagefind-reuse");
		// 模拟 AdvancedSearch.svelte 在途并发再次触发 window.__loadPagefind()
		const inflightPromise = (sb2.win.__loadPagefind as () => Promise<void>)();
		assert.strictEqual(inflightPromise, sb2.win.__pagefindLoadPromise);
		assert.strictEqual(inflightPromise, sb2.win.__pagefindLoading);
		releaseFetch();
		await inflightPromise;

		assert.equal(reuseFetchCount, 1);
		assert.deepEqual(sb2.docEvents, ["pagefindready"]);
		assert.deepEqual(sb2.winEvents, ["pagefindready"]);

		// 再次切到 /search/ 时已就绪，零重复 fetch/事件
		sb2.runScript(searchScript, "search.astro#pagefind-already-ready");
		assert.equal(reuseFetchCount, 1);
		assert.deepEqual(sb2.docEvents, ["pagefindready"]);
		assert.deepEqual(sb2.winEvents, ["pagefindready"]);

		// 场景 4: 独立打开 search.astro（无 Navbar.astro 预挂载）走严格同协议兜底加载器并支持失败重试
		let standaloneStatus = 503;
		let standaloneFetchCount = 0;
		let releaseStandaloneFirst!: () => void;
		const standaloneGate = new Promise<void>((resolve) => {
			releaseStandaloneFirst = resolve;
		});
		const sb3 = createPagefindSandbox(async () => {
			standaloneFetchCount += 1;
			if (standaloneFetchCount === 1) {
				await standaloneGate;
			}
			return {
				ok: standaloneStatus >= 200 && standaloneStatus < 300,
				status: standaloneStatus,
			};
		});

		sb3.runScript(searchScript, "search.astro#standalone-fallback");
		assert.equal(typeof sb3.win.__loadPagefind, "function");
		const firstStandalonePromise = sb3.win
			.__pagefindLoadPromise as Promise<void>;
		assert.ok(firstStandalonePromise);
		assert.strictEqual(firstStandalonePromise, sb3.win.__pagefindLoading);
		releaseStandaloneFirst();
		await firstStandalonePromise;

		assert.equal(standaloneFetchCount, 1);
		assert.equal(sb3.win.pagefind, undefined);
		assert.equal(sb3.win.__pagefindLoadPromise, undefined);
		assert.equal(sb3.win.__pagefindLoading, undefined);
		assert.deepEqual(sb3.docEvents, ["pagefindloaderror"]);
		assert.deepEqual(sb3.winEvents, ["pagefindloaderror"]);

		standaloneStatus = 200;
		await (sb3.win.__loadPagefind as () => Promise<void>)();
		assert.equal(standaloneFetchCount, 2);
		assert.equal(
			typeof (sb3.win.pagefind as { search?: unknown } | undefined)?.search,
			"function",
		);
		assert.deepEqual(sb3.docEvents, ["pagefindloaderror", "pagefindready"]);
		assert.deepEqual(sb3.winEvents, ["pagefindloaderror", "pagefindready"]);
	});

	it("enforces D6 host Ctrl+K / floating-panel Escape & visible-only focus return and P1-07 BackgroundWallpaperConfig optional overrides", () => {
		const adapterSrc = stripComments(
			readRepoFile("src/layouts/siteHostAdapter.ts"),
		);
		assert.equal(
			adapterSrc.includes("if (hasActiveBlockingModal(document))"),
			true,
			"siteHostAdapter Ctrl+K must unconditionally yield on active blocking modal",
		);
		assert.equal(
			adapterSrc.includes(
				"!siteOverlayState.searchOpen && hasActiveBlockingModal(document)",
			),
			false,
		);

		const floatSrc = stripComments(
			readRepoFile("src/utils/floating-panel-utils.ts"),
		);
		assert.equal(
			floatSrc.includes(
				'if (!element.isConnected || element.closest("[inert]")) return false;',
			),
			true,
			"floating-panel isVisible must reject disconnected or inert elements",
		);
		assert.equal(
			floatSrc.includes("if (event.defaultPrevented || event.isComposing)"),
			true,
			"floating-panel handleKeydown must respect defaultPrevented and isComposing",
		);
		assert.equal(
			floatSrc.includes(
				"if (hasActiveBlockingModal(document) || isSiteSearchOverlayOpen())",
			),
			true,
			"floating-panel Escape must yield to active blocking modal and .mj-search-overlay",
		);
		assert.equal(
			floatSrc.includes("triggers.find(isVisible) ?? triggers[0]"),
			false,
			"floating-panel Escape must never fall back to focusing an invisible triggers[0]",
		);
		assert.equal(
			floatSrc.includes("const trigger = triggers.find(isVisible);"),
			true,
		);

		const wpTypeSrc = stripComments(
			readRepoFile("src/types/backgroundWallpaper.ts"),
		);
		assert.equal(
			wpTypeSrc.includes(
				"assetOverrides?: Readonly<Record<string, SiteWallpaperAssetOverride>>;",
			),
			true,
			"BackgroundWallpaperConfig must declare optional assetOverrides with SiteWallpaperAssetOverride (id omitted)",
		);
		assert.equal(
			wpTypeSrc.includes("extraAssets?: readonly SiteWallpaperAsset[];"),
			true,
			"BackgroundWallpaperConfig must declare optional extraAssets",
		);
	});

	it("R03 F11 & C-8b: enforces modal drawer initial focus, Tab/Shift+Tab trap, inert submenu skip, external Escape, resize auto-dismiss, unmount scroll-lock cleanup and switcher overlay exclusion", async () => {
		// 1. Structural & compile verification of NavMenuPanel.astro, SiteOverlayHost.svelte, SiteStyleSwitcher.svelte, siteHostAdapter.ts
		const navMenuSrc = readRepoFile("src/components/layout/NavMenuPanel.astro");
		assert.equal(
			navMenuSrc.includes("data-floating-panel-modal-drawer"),
			true,
			"NavMenuPanel must declare data-floating-panel-modal-drawer",
		);
		assert.equal(
			navMenuSrc.includes(
				'role="dialog" aria-modal="true" aria-label="导航菜单" tabindex="-1"',
			),
			true,
			"NavMenuPanel .mobile-menu-drawer must declare tabindex=-1 fallback (C-8b)",
		);

		const overlayHostSrc = readRepoFile(
			"src/components/layout/SiteOverlayHost.svelte",
		);
		const overlayCompiled = compile(overlayHostSrc, {
			filename: "SiteOverlayHost.svelte",
			generate: "client",
		});
		assert.ok(overlayCompiled.js.code.length > 0);
		assert.equal(
			overlayHostSrc.includes("siteOverlayState.searchOpen"),
			true,
			"SiteOverlayHost Escape must yield when siteOverlayState.searchOpen is active",
		);
		assert.equal(
			overlayHostSrc.includes("isElementVisible(trigger)"),
			true,
			"SiteOverlayHost must guard focus return with visibility check",
		);
		assert.equal(
			overlayHostSrc.includes('window.addEventListener("resize", onResize'),
			true,
			"SiteOverlayHost must close color-mode overlay when trigger hides on resize",
		);

		assert.equal(
			overlayHostSrc.includes(
				"if (!colorModeOpen || !colorModeTrigger) return;",
			),
			true,
			"SiteOverlayHost onResize must not close when opened without a triggerEl (R-C03-B4A P2-1)",
		);
		assert.equal(
			overlayHostSrc.includes(
				"!colorModeOpen ||\n\t\t\t\thasActiveBlockingModal(document) ||\n\t\t\t\tsiteOverlayState.searchOpen",
			),
			true,
			"SiteOverlayHost tick() focus must re-verify open/modal/search state (R-C03-B4A P2-1)",
		);
		assert.equal(
			overlayHostSrc.includes("data-floating-panel-no-expanded"),
			true,
			"SiteOverlayHost must respect data-floating-panel-no-expanded on composite triggers (R-C03-B4A-R2 P2-2)",
		);

		const switcherSrc = readRepoFile(
			"src/components/home-themes/SiteStyleSwitcher.svelte",
		);
		const switcherCompiled = compile(switcherSrc, {
			filename: "SiteStyleSwitcher.svelte",
			generate: "client",
		});
		assert.ok(switcherCompiled.js.code.length > 0);
		const selectBlock = switcherSrc.slice(
			switcherSrc.indexOf("async function selectTheme"),
			switcherSrc.indexOf("function toggleMenu()"),
		);
		assert.equal(
			selectBlock.includes("if (id === activeTheme)") &&
				selectBlock.includes("void siteActions.selectTheme(id);"),
			true,
			"SiteStyleSwitcher same-theme click must still call siteActions.selectTheme(id) so F08 unchanged local re-selection is reachable from UI (R-C03-B3A #1)",
		);
		const toggleBlock = switcherSrc.slice(
			switcherSrc.indexOf("function toggleMenu()"),
			switcherSrc.indexOf("onMount(() =>"),
		);
		assert.ok(
			toggleBlock.indexOf(
				'siteActions.closeAllOverlays("site-style-switcher")',
			) > -1 &&
				toggleBlock.indexOf(
					'siteActions.closeAllOverlays("site-style-switcher")',
				) < toggleBlock.indexOf("isOpen = next"),
			"SiteStyleSwitcher.toggleMenu must closeAllOverlays before opening (C-8b)",
		);
		assert.equal(
			toggleBlock.includes("mj:style-switcher-open"),
			true,
			"SiteStyleSwitcher must retain mj:style-switcher-open for ChatWindowHeader mutual exclusion (C-8b)",
		);

		const adapterSrc = stripComments(
			readRepoFile("src/layouts/siteHostAdapter.ts"),
		);
		assert.equal(
			adapterSrc.includes('if (exceptPanelId !== "site-style-switcher")'),
			true,
			"siteHostAdapter.closeAllHostOverlays must honor exceptPanelId for site-style-switcher",
		);
		assert.equal(
			adapterSrc.includes("closeFloatingPanel(el, { immediateUnlock: true })"),
			true,
			"siteHostAdapter.closeAllHostOverlays must call closeFloatingPanel with immediateUnlock: true (R-C03-B4A-R2 P1-A)",
		);

		// 2. Real DOM-harness behavioral execution of src/utils/floating-panel-utils.ts
		class FakeClassList {
			private set: Set<string>;
			private onChange?: () => void;
			constructor(initial: string[] = [], onChange?: () => void) {
				this.set = new Set(initial);
				this.onChange = onChange;
			}
			add(...names: string[]) {
				let changed = false;
				for (const n of names) {
					if (!this.set.has(n)) {
						this.set.add(n);
						changed = true;
					}
				}
				if (changed) this.onChange?.();
			}
			remove(...names: string[]) {
				let changed = false;
				for (const n of names) {
					if (this.set.delete(n)) changed = true;
				}
				if (changed) this.onChange?.();
			}
			toggle(name: string, force?: boolean): boolean {
				const next = force ?? !this.set.has(name);
				if (next) this.add(name);
				else this.remove(name);
				return next;
			}
			contains(name: string): boolean {
				return this.set.has(name);
			}
		}

		let currentActiveElement: FakeElement | null = null;
		const observerRegistry = new Map<FakeElement, Array<() => void>>();

		class FakeElement {
			tagName: string;
			id = "";
			parentElement: FakeElement | null = null;
			children: FakeElement[] = [];
			isConnected = true;
			inert = false;
			tabIndex = 0;
			visible = true;
			dataset: Record<string, string> = {};
			attrs = new Map<string, string>();
			classList: FakeClassList;
			styleProps = new Map<string, string>();
			style = {
				setProperty: (k: string, v: string) => this.styleProps.set(k, v),
				removeProperty: (k: string) => {
					this.styleProps.delete(k);
				},
			};
			listeners = new Map<string, Set<(ev: unknown) => void>>();
			dispatched: string[] = [];
			focusCalls = 0;
			blurCalls = 0;
			hadFocusReturnAttrOnFocus = false;

			constructor(tagName: string, classes: string[] = []) {
				this.tagName = tagName.toUpperCase();
				this.classList = new FakeClassList(classes, () => {
					const cbs = observerRegistry.get(this);
					if (cbs) {
						for (const cb of cbs) cb();
					}
				});
			}

			appendChild(child: FakeElement): FakeElement {
				child.parentElement = this;
				this.children.push(child);
				return child;
			}

			setAttribute(name: string, value: string): void {
				this.attrs.set(name, value);
				if (name === "id") this.id = value;
				if (name === "tabindex") this.tabIndex = Number(value);
				if (name === "inert") this.inert = true;
				if (name.startsWith("data-")) {
					const key = name
						.slice(5)
						.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
					this.dataset[key] = value;
				}
			}

			getAttribute(name: string): string | null {
				return this.attrs.get(name) ?? null;
			}

			hasAttribute(name: string): boolean {
				return this.attrs.has(name);
			}

			removeAttribute(name: string): void {
				this.attrs.delete(name);
				if (name === "inert") this.inert = false;
			}

			contains(node: unknown): boolean {
				let cur = node as FakeElement | null;
				while (cur) {
					if (cur === this) return true;
					cur = cur.parentElement;
				}
				return false;
			}

			closest(selector: string): FakeElement | null {
				let cur: FakeElement | null = this;
				while (cur) {
					if (
						selector === "[inert]" &&
						(cur.inert || cur.hasAttribute("inert"))
					) {
						return cur;
					}
					if (
						selector === '[aria-hidden="true"]' &&
						cur.getAttribute("aria-hidden") === "true"
					) {
						return cur;
					}
					cur = cur.parentElement;
				}
				return null;
			}

			matches(selector: string): boolean {
				if (selector === "[data-floating-panel]") {
					return this.hasAttribute("data-floating-panel");
				}
				if (
					selector ===
					"[data-floating-panel-scroll-lock]:not(.float-panel-closed)"
				) {
					return (
						this.hasAttribute("data-floating-panel-scroll-lock") &&
						!this.classList.contains("float-panel-closed")
					);
				}
				if (selector === ".mj-search-overlay") {
					return this.classList.contains("mj-search-overlay");
				}
				if (selector === '[role="dialog"][tabindex="-1"]') {
					return (
						this.getAttribute("role") === "dialog" &&
						this.getAttribute("tabindex") === "-1"
					);
				}
				return false;
			}

			private walk(out: FakeElement[]): void {
				for (const child of this.children) {
					if (!child.isConnected) continue;
					out.push(child);
					child.walk(out);
				}
			}

			querySelectorAll(selector: string): FakeElement[] {
				const all: FakeElement[] = [];
				this.walk(all);
				if (selector === "[data-floating-panel]") {
					return all.filter((el) => el.hasAttribute("data-floating-panel"));
				}
				if (selector.includes("a[href]") && selector.includes("button")) {
					if (selector.startsWith('[data-region="topbar"]')) {
						return all.filter((el) => {
							if (el.tagName !== "A" && el.tagName !== "BUTTON") {
								return false;
							}
							if (el.tagName === "A" && !el.hasAttribute("href")) return false;
							if (el.hasAttribute("disabled")) return false;
							let p = el.parentElement;
							while (p) {
								if (p.getAttribute("data-region") === "topbar") return true;
								p = p.parentElement;
							}
							return false;
						});
					}
					if (selector.startsWith("header ")) {
						return all.filter((el) => {
							if (el.tagName !== "A" && el.tagName !== "BUTTON") {
								return false;
							}
							if (el.tagName === "A" && !el.hasAttribute("href")) return false;
							if (el.hasAttribute("disabled")) return false;
							let p = el.parentElement;
							while (p) {
								if (p.tagName === "HEADER" || p.tagName === "NAV") return true;
								p = p.parentElement;
							}
							return false;
						});
					}
					return all.filter((el) => {
						if (el.hasAttribute("disabled")) return false;
						if (el.tagName === "BUTTON") return true;
						if (el.tagName === "A" && el.hasAttribute("href")) return true;
						if (el.hasAttribute("tabindex") && el.tabIndex >= 0) return true;
						return false;
					});
				}
				return all.filter((el) => el.matches(selector));
			}

			querySelector(selector: string): FakeElement | null {
				return this.querySelectorAll(selector)[0] ?? null;
			}

			getClientRects(): Array<{ width: number; height: number }> {
				return this.visible ? [{ width: 40, height: 40 }] : [];
			}

			focus(): void {
				this.focusCalls += 1;
				this.hadFocusReturnAttrOnFocus = this.hasAttribute(
					"data-floating-panel-focus-return",
				);
				currentActiveElement = this;
			}

			blur(): void {
				this.blurCalls += 1;
				if (currentActiveElement === this) {
					currentActiveElement = null;
				}
			}

			addEventListener(type: string, fn: (ev: unknown) => void): void {
				let set = this.listeners.get(type);
				if (!set) {
					set = new Set();
					this.listeners.set(type, set);
				}
				set.add(fn);
			}

			removeEventListener(type: string, fn: (ev: unknown) => void): void {
				this.listeners.get(type)?.delete(fn);
			}

			dispatchEvent(ev: { type: string }): boolean {
				this.dispatched.push(ev.type);
				return true;
			}
		}

		const rootBody = new FakeElement("body");
		const fireflyTopbar = rootBody.appendChild(new FakeElement("div"));
		fireflyTopbar.id = "top-row";
		fireflyTopbar.setAttribute("data-region", "topbar");
		const hiddenAriaTopbarBtn = fireflyTopbar.appendChild(
			new FakeElement("button"),
		);
		hiddenAriaTopbarBtn.setAttribute("aria-hidden", "true");
		const fireflyTopbarHome = fireflyTopbar.appendChild(new FakeElement("a"));
		fireflyTopbarHome.setAttribute("href", "/");
		fireflyTopbarHome.id = "firefly-topbar-home";

		const headerEl = rootBody.appendChild(new FakeElement("header"));
		const headerHomeLink = headerEl.appendChild(new FakeElement("a"));
		headerHomeLink.setAttribute("href", "/");
		headerHomeLink.id = "family-neutral-home-link";

		const navTrigger = fireflyTopbar.appendChild(new FakeElement("button"));
		navTrigger.id = "nav-menu-switch";

		const externalBtn = rootBody.appendChild(new FakeElement("button"));
		externalBtn.id = "external-btn";

		const searchOverlay = rootBody.appendChild(
			new FakeElement("div", ["mj-search-overlay"]),
		);
		searchOverlay.visible = false;

		const drawerPanel = rootBody.appendChild(
			new FakeElement("div", ["float-panel-closed"]),
		);
		drawerPanel.id = "nav-menu-panel";
		drawerPanel.setAttribute("data-floating-panel", "");
		drawerPanel.setAttribute("data-floating-panel-trigger", "nav-menu-switch");
		drawerPanel.setAttribute("data-floating-panel-scroll-lock", "");
		drawerPanel.setAttribute("data-floating-panel-modal-drawer", "");
		drawerPanel.setAttribute("data-floating-panel-close-delay", "300");

		const drawerAside = drawerPanel.appendChild(new FakeElement("aside"));
		drawerAside.setAttribute("role", "dialog");
		drawerAside.setAttribute("tabindex", "-1");

		const closeBtn = drawerAside.appendChild(new FakeElement("button"));
		closeBtn.id = "drawer-close-btn";
		const visibleLink = drawerAside.appendChild(new FakeElement("a"));
		visibleLink.id = "drawer-link-1";
		visibleLink.setAttribute("href", "/archive/");

		const collapsedSubmenu = drawerAside.appendChild(new FakeElement("div"));
		collapsedSubmenu.inert = true;
		collapsedSubmenu.setAttribute("aria-hidden", "true");
		const hiddenSubLink = collapsedSubmenu.appendChild(new FakeElement("a"));
		hiddenSubLink.id = "drawer-hidden-sublink";
		hiddenSubLink.setAttribute("href", "/hidden/");

		const docListeners = new Map<string, Set<(ev: unknown) => void>>();
		const winListeners = new Map<string, Set<(ev: unknown) => void>>();
		let blockingModalActive = false;

		const fakeDocument = {
			body: rootBody,
			documentElement: new FakeElement("html"),
			get activeElement() {
				return currentActiveElement;
			},
			getElementById: (id: string) => {
				const all: FakeElement[] = [];
				const collect = (el: FakeElement) => {
					if (!el.isConnected) return;
					all.push(el);
					for (const c of el.children) collect(c);
				};
				collect(rootBody);
				return all.find((el) => el.id === id) ?? null;
			},
			querySelectorAll: (sel: string) => rootBody.querySelectorAll(sel),
			querySelector: (sel: string) => rootBody.querySelector(sel),
			addEventListener: (type: string, fn: (ev: unknown) => void) => {
				let set = docListeners.get(type);
				if (!set) {
					set = new Set();
					docListeners.set(type, set);
				}
				set.add(fn);
			},
			removeEventListener: (type: string, fn: (ev: unknown) => void) => {
				docListeners.get(type)?.delete(fn);
			},
		};

		const fakeWindow = {
			innerWidth: 390,
			innerHeight: 844,
			scrollY: 0,
			screen: { width: 390, height: 844 },
			visualViewport: {
				height: 844,
				offsetTop: 0,
				scale: 1,
				addEventListener: () => {},
			},
			matchMedia: () => ({
				matches: false,
			}),
			getComputedStyle: (el: FakeElement) => ({
				display: el.visible ? "block" : "none",
				visibility: el.visible ? "visible" : "hidden",
			}),
			setTimeout,
			clearTimeout,
			addEventListener: (type: string, fn: (ev: unknown) => void) => {
				let set = winListeners.get(type);
				if (!set) {
					set = new Set();
					winListeners.set(type, set);
				}
				set.add(fn);
			},
			removeEventListener: (type: string, fn: (ev: unknown) => void) => {
				winListeners.get(type)?.delete(fn);
			},
		};

		class FakeMutationObserver {
			private cb: () => void;
			private target: FakeElement | null = null;
			constructor(cb: () => void) {
				this.cb = cb;
			}
			observe(target: FakeElement): void {
				this.target = target;
				let arr = observerRegistry.get(target);
				if (!arr) {
					arr = [];
					observerRegistry.set(target, arr);
				}
				arr.push(this.cb);
			}
			disconnect(): void {
				if (!this.target) return;
				const arr = observerRegistry.get(this.target);
				if (arr) {
					const idx = arr.indexOf(this.cb);
					if (idx >= 0) arr.splice(idx, 1);
				}
				this.target = null;
			}
		}

		const floatSrc = readRepoFile("src/utils/floating-panel-utils.ts");
		const transpiled = ts.transpileModule(floatSrc, {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText;

		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDocument = g.document;
		const origHTMLElement = g.HTMLElement;
		const origNode = g.Node;
		const origMutationObserver = g.MutationObserver;
		const origRAF = g.requestAnimationFrame;
		const origCAF = g.cancelAnimationFrame;

		try {
			g.window = fakeWindow;
			g.document = fakeDocument;
			g.HTMLElement = FakeElement;
			g.Node = FakeElement;
			g.MutationObserver = FakeMutationObserver;
			g.requestAnimationFrame = (cb: () => void) => {
				const id = setTimeout(cb, 0);
				return id as unknown as number;
			};
			g.cancelAnimationFrame = (id: number) => {
				clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
			};

			const modExports: Record<string, unknown> = {};
			const modObj = { exports: modExports };
			const fn = vm.runInThisContext(
				`(function(exports, require, module) { ${transpiled}\n})`,
			);
			fn(
				modExports,
				(spec: string) => {
					if (spec === "@/core/overlayCoordinator") {
						return { hasActiveBlockingModal: () => blockingModalActive };
					}
					throw new Error(`Unexpected require in floating-panel test: ${spec}`);
				},
				modObj,
			);

			const fp = modObj.exports as {
				initializeFloatingPanels: (root?: unknown) => void;
				closeFloatingPanel: (
					panel: unknown,
					opts?: { immediateUnlock?: boolean },
				) => void;
			};

			const fireDocKey = (
				key: string,
				opts?: { shiftKey?: boolean; target?: unknown },
			) => {
				let prevented = false;
				const ev = {
					key,
					shiftKey: Boolean(opts?.shiftKey),
					defaultPrevented: false,
					isComposing: false,
					target: opts?.target ?? currentActiveElement ?? rootBody,
					preventDefault() {
						prevented = true;
						this.defaultPrevented = true;
					},
				};
				for (const listener of docListeners.get("keydown") ?? []) {
					listener(ev);
				}
				return prevented;
			};

			const fireWinResize = () => {
				for (const listener of winListeners.get("resize") ?? []) {
					listener({});
				}
			};
			const fireSwupReplace = () => {
				for (const listener of docListeners.get("swup:content:replace") ?? []) {
					listener({});
				}
			};
			const fireThemeChange = () => {
				for (const listener of winListeners.get("lengxi:home-theme-change") ??
					[]) {
					listener({});
				}
			};

			fp.initializeFloatingPanels(fakeDocument);
			assert.equal(drawerPanel.inert, true);
			assert.equal(rootBody.classList.contains("menu-open"), false);

			// (a) Open modal drawer -> inert=false, body.menu-open set, microtask focuses first visible focusable
			drawerPanel.classList.remove("float-panel-closed");
			assert.equal(drawerPanel.inert, false);
			assert.equal(rootBody.classList.contains("menu-open"), true);
			await Promise.resolve();
			assert.equal(
				currentActiveElement,
				closeBtn,
				"modal drawer open must focus first visible focusable element (skipping inert submenu)",
			);

			// (b) Tab wrap on last visible item skips inert submenu and wraps to closeBtn;
			//     forward Tab when focus sits on dialog container (tabindex=-1, not in focusables) pulls to closeBtn (P2-2)
			currentActiveElement = visibleLink;
			assert.equal(fireDocKey("Tab"), true);
			assert.equal(currentActiveElement, closeBtn);

			currentActiveElement = drawerAside;
			assert.equal(fireDocKey("Tab"), true);
			assert.equal(currentActiveElement, closeBtn);

			// (c) Shift+Tab on first visible item wraps to last visible item (skipping inert submenu)
			assert.equal(fireDocKey("Tab", { shiftKey: true }), true);
			assert.equal(currentActiveElement, visibleLink);

			// (d) Focus drifted outside drawer -> Tab pulls back to first, Shift+Tab pulls back to last
			currentActiveElement = externalBtn;
			assert.equal(fireDocKey("Tab"), true);
			assert.equal(currentActiveElement, closeBtn);

			currentActiveElement = externalBtn;
			assert.equal(fireDocKey("Tab", { shiftKey: true }), true);
			assert.equal(currentActiveElement, visibleLink);

			// (e) Blocking modal or search overlay yields Tab and Escape
			blockingModalActive = true;
			currentActiveElement = externalBtn;
			assert.equal(fireDocKey("Tab"), false);
			assert.equal(fireDocKey("Escape", { target: externalBtn }), false);
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), false);
			blockingModalActive = false;

			searchOverlay.visible = true;
			assert.equal(fireDocKey("Escape", { target: closeBtn }), false);
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), false);
			searchOverlay.visible = false;

			// (f) Escape with focus outside on #external-btn still closes top modal drawer & returns focus to visible trigger
			currentActiveElement = externalBtn;
			assert.equal(fireDocKey("Escape", { target: externalBtn }), true);
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), true);
			assert.equal(currentActiveElement, navTrigger);
			assert.equal(navTrigger.hadFocusReturnAttrOnFocus, true);
			assert.equal(
				navTrigger.hasAttribute("data-floating-panel-focus-return"),
				false,
			);

			// (g1) Firefly real DOM: resize auto-dismiss with hidden trigger focuses visible [data-region="topbar"] control (skipping aria-hidden) before <header> (P1-1)
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			assert.equal(currentActiveElement, closeBtn);
			assert.equal(rootBody.classList.contains("menu-open"), true);

			navTrigger.visible = false;
			fireWinResize();
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), true);
			assert.equal(drawerPanel.inert, true);
			assert.equal(
				rootBody.classList.contains("menu-open"),
				false,
				"resize auto-dismiss must release body.menu-open immediately",
			);
			assert.equal(
				currentActiveElement,
				fireflyTopbarHome,
				"Firefly resize auto-dismiss must prioritize visible [data-region='topbar'] control and skip aria-hidden (P1-1)",
			);

			// (g2) Macaron real DOM: when [data-region="topbar"] is hidden, falls back cleanly to visible <header> control
			fireflyTopbarHome.visible = false;
			navTrigger.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			navTrigger.visible = false;
			fireWinResize();
			assert.equal(currentActiveElement, headerHomeLink);
			fireflyTopbarHome.visible = true;

			// (g3) P1-2 & P1-A: swup:content:replace closes open modal drawer AND flushes pending 300ms scrollUnlockCleanup
			//      even when float-panel-closed was already added earlier (Swup closeAllSiteOverlays / NavMenuPanel link click)
			navTrigger.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			assert.equal(rootBody.classList.contains("menu-open"), true);
			// Simulate NavMenuPanel link click adding float-panel-closed -> 300ms delayed unlock still pending!
			drawerPanel.classList.add("float-panel-closed");
			assert.equal(
				rootBody.classList.contains("menu-open"),
				true,
				"delayed 300ms unlock leaves body.menu-open active before transition completes",
			);
			fireSwupReplace();
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), true);
			assert.equal(drawerPanel.inert, true);
			assert.equal(
				rootBody.classList.contains("menu-open"),
				false,
				"swup:content:replace must flush pending scrollUnlockCleanup and release body.menu-open immediately (P1-A)",
			);
			assert.equal(
				drawerPanel.styleProps.has("--mobile-menu-document-top"),
				false,
			);

			// Also verify closeFloatingPanel(panel, { immediateUnlock: true }) directly flushes pending unlock
			drawerPanel.classList.remove("float-panel-closed");
			drawerPanel.classList.add("float-panel-closed");
			assert.equal(rootBody.classList.contains("menu-open"), true);
			fp.closeFloatingPanel(drawerPanel, { immediateUnlock: true });
			assert.equal(rootBody.classList.contains("menu-open"), false);

			// (g3b) P1-B: switching theme (Firefly -> Macaron) hides #nav-menu-panel via CSS (display: none) ->
			//       hidden drawer MUST NOT hijack Tab, and lengxi:home-theme-change immediately closes & unlocks body.menu-open!
			navTrigger.visible = true;
			drawerPanel.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			assert.equal(rootBody.classList.contains("menu-open"), true);
			// CSS isolation hides drawer panel -> Tab must NOT be prevented
			drawerPanel.visible = false;
			currentActiveElement = externalBtn;
			assert.equal(
				fireDocKey("Tab"),
				false,
				"hidden modal drawer must never intercept global Tab key (P1-B)",
			);
			fireThemeChange();
			assert.equal(drawerPanel.classList.contains("float-panel-closed"), true);
			assert.equal(drawerPanel.inert, true);
			assert.equal(
				rootBody.classList.contains("menu-open"),
				false,
				"lengxi:home-theme-change must close hidden modal drawer and release body.menu-open immediately (P1-B)",
			);
			drawerPanel.visible = true;

			// (g4) P2-4: empty visible focusables falls back cleanly to <aside role="dialog" tabindex="-1">
			closeBtn.visible = false;
			visibleLink.visible = false;
			currentActiveElement = navTrigger;
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			assert.equal(
				currentActiveElement,
				drawerAside,
				"empty-focusable modal drawer must focus fallback [role='dialog'][tabindex='-1'] (C-8b / P2-4)",
			);
			fireSwupReplace();
			closeBtn.visible = true;
			visibleLink.visible = true;

			// (h) Unmounting an open scroll-lock panel cleans observer, unlock timer and body.menu-open
			navTrigger.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			assert.equal(rootBody.classList.contains("menu-open"), true);
			drawerPanel.isConnected = false;
			fp.initializeFloatingPanels(fakeDocument);
			assert.equal(
				rootBody.classList.contains("menu-open"),
				false,
				"removing an open scroll-lock panel must clear body.menu-open on observer cleanup",
			);

			// (i) P2-4: real browser async microtask MutationObserver timing with pendingImmediateUnlockPanels
			drawerPanel.isConnected = true;
			drawerPanel.classList.add("float-panel-closed");
			const asyncModExports: Record<string, unknown> = {};
			const asyncModObj = { exports: asyncModExports };
			const asyncWinListeners = new Map<string, Set<(ev: unknown) => void>>();
			const asyncDocListeners = new Map<string, Set<(ev: unknown) => void>>();
			const asyncFakeWin = {
				...fakeWindow,
				addEventListener: (type: string, cb: (ev: unknown) => void) => {
					const s = asyncWinListeners.get(type) ?? new Set();
					s.add(cb);
					asyncWinListeners.set(type, s);
				},
				removeEventListener: () => {},
			};
			const asyncFakeDoc = {
				...fakeDocument,
				addEventListener: (type: string, cb: (ev: unknown) => void) => {
					const s = asyncDocListeners.get(type) ?? new Set();
					s.add(cb);
					asyncDocListeners.set(type, s);
				},
				removeEventListener: () => {},
			};
			class AsyncMutationObserver {
				private cb: () => void;
				private target: FakeElement | null = null;
				private scheduled = false;
				private wrapped = () => {
					if (this.scheduled) return;
					this.scheduled = true;
					queueMicrotask(() => {
						this.scheduled = false;
						if (this.target) this.cb();
					});
				};
				constructor(cb: () => void) {
					this.cb = cb;
				}
				observe(target: FakeElement): void {
					this.target = target;
					const arr = observerRegistry.get(target) ?? [];
					arr.push(this.wrapped);
					observerRegistry.set(target, arr);
				}
				disconnect(): void {
					if (!this.target) return;
					const arr = observerRegistry.get(this.target);
					if (arr) {
						const idx = arr.indexOf(this.wrapped);
						if (idx >= 0) arr.splice(idx, 1);
					}
					this.target = null;
				}
			}
			g.window = asyncFakeWin;
			g.document = asyncFakeDoc;
			g.MutationObserver = AsyncMutationObserver;
			fn(
				asyncModExports,
				(spec: string) => {
					if (spec === "@/core/overlayCoordinator") {
						return { hasActiveBlockingModal: () => false };
					}
					throw new Error(`Unexpected require in async MO test: ${spec}`);
				},
				asyncModObj,
			);
			(
				asyncModObj.exports as {
					initializeFloatingPanels: (r: unknown) => void;
				}
			).initializeFloatingPanels(asyncFakeDoc);
			navTrigger.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			// Wait for async microtask MO to open drawer & lock scroll
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(rootBody.classList.contains("menu-open"), true);
			navTrigger.visible = false;
			for (const cb of asyncWinListeners.get("resize") ?? []) cb({});
			await Promise.resolve();
			assert.equal(
				rootBody.classList.contains("menu-open"),
				false,
				"async microtask MO must immediately release body.menu-open on resize auto-dismiss (P2-4)",
			);
		} finally {
			if (origWindow === undefined) delete g.window;
			else g.window = origWindow;
			if (origDocument === undefined) delete g.document;
			else g.document = origDocument;
			if (origHTMLElement === undefined) delete g.HTMLElement;
			else g.HTMLElement = origHTMLElement;
			if (origNode === undefined) delete g.Node;
			else g.Node = origNode;
			if (origMutationObserver === undefined) delete g.MutationObserver;
			else g.MutationObserver = origMutationObserver;
			if (origRAF === undefined) delete g.requestAnimationFrame;
			else g.requestAnimationFrame = origRAF;
			if (origCAF === undefined) delete g.cancelAnimationFrame;
			else g.cancelAnimationFrame = origCAF;
		}
	});
});
