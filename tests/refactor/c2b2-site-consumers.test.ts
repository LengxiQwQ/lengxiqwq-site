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

	it("wires MacaronNavbar drawer registration, Escape preventDefault, portaled modal isolation, and /[1-9]\\d*/ pagination", () => {
		const src = stripComments(
			readRepoFile("src/components/home-themes/macaron/MacaronNavbar.svelte"),
		);

		assert.ok(
			src.includes("registerNavigationDrawerHandler"),
			"MacaronNavbar must register its navigation drawer handler via registerNavigationDrawerHandler.",
		);
		assert.match(
			src,
			/function\s+isLayoutVisible[\s\S]*?isRenderedVisible\(el\)[\s\S]*?function\s+isFocusableVisible[\s\S]*?isLayoutVisible\(el\)\s*&&\s*!el\.closest\("\[inert\]"\)/,
			"MacaronNavbar must separate layout visibility (isRenderedVisible without [inert]) from focusable visibility (!closest('[inert]')).",
		);
		assert.match(
			src,
			/registerNavigationDrawerHandler\([\s\S]*?!isLayoutVisible\(headerEl\)[\s\S]*?return\s+false;/,
			"MacaronNavbar drawer handler must reject ancestor-hidden header via isLayoutVisible(headerEl) so mobile /chat/ falls back to #nav-menu-panel while background inert never causes double drawer.",
		);
		assert.equal(
			src.includes("acquireSiteChromeInertHandle"),
			false,
			"MacaronNavbar must use acquireSiteModalHandle after portaling rather than legacy acquireSiteChromeInertHandle.",
		);
		assert.ok(
			src.includes("portalToSiteOverlayLayer") &&
				src.includes(
					'acquireSiteModalHandle(\n\t\t"macaron-drawer",\n\t\t"site-overlay",\n\t\tnode,',
				) &&
				src.includes('acquireDocumentScrollLockHandle("macaron-drawer", node)'),
			"MacaronNavbar must portal drawer into #site-overlay-layer and acquire unified modal + scroll handles.",
		);
		assert.match(
			src,
			/if\s*\(\s*e\.key\s*===\s*"Escape"\s*\)\s*\{[\s\S]*?e\.defaultPrevented[\s\S]*?e\.isComposing[\s\S]*?hasActiveBlockingModal\(document\)[\s\S]*?if\s*\(\s*mobileDrawerOpen\s*\)\s*\{[\s\S]*?isTopSiteModalHandle\(drawerModalHandle\.id\)[\s\S]*?e\.preventDefault\(\)[\s\S]*?dismissMobileDrawer\(\)[\s\S]*?getSiteChromeInertCount\(\)\s*>\s*0\s*\|\|\s*isSearchOverlayOpen\(\)/,
			"MacaronNavbar Escape handler must arbitrate modal drawer solely via isTopSiteModalHandle (INT-P1-01) and yield non-modal menus to getSiteChromeInertCount() > 0 || isSearchOverlayOpen().",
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
			/function\s+isSearchOverlayOpen\(\):\s*boolean\s*\{[\s\S]*?isFocusableVisible\(\s*document\.querySelector<HTMLElement>\("\.mj-search-overlay"\)/,
			"MacaronNavbar must detect active search overlay via isFocusableVisible(document.querySelector('.mj-search-overlay')).",
		);
		assert.match(
			scriptSrc,
			/function\s+getVisibleFocusables\(root:\s*HTMLElement\):\s*HTMLElement\[\]\s*\{[\s\S]*?querySelectorAll<HTMLElement>[\s\S]*?\.filter\(isFocusableVisible\)/,
			"MacaronNavbar getVisibleFocusables must filter focusables with isFocusableVisible.",
		);
		assert.match(
			scriptSrc,
			/function\s+openMobileDrawer\([\s\S]*?tick\(\)\.then\(\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*!mobileDrawerOpen\s*\|\|\s*!drawerEl\s*\)\s*return;[\s\S]*?getVisibleFocusables\(drawerEl\)\[0\]\s*\?\?\s*drawerEl[\s\S]*?focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar openMobileDrawer must re-check mobileDrawerOpen && drawerEl after tick() (C5) before focusing with preventScroll: true.",
		);
		assert.match(
			scriptSrc,
			/function\s+dismissMobileDrawer\(\)[\s\S]*?mobileDrawerOpen\s*=\s*false;[\s\S]*?tick\(\)\.then\(\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*isFocusableVisible\(returnTarget\)\s*\)\s*\{\s*returnTarget\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}\s*else\s+if\s*\(\s*isFocusableVisible\(mobileTriggerEl\)\s*\)\s*\{\s*mobileTriggerEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}\s*else\s*\{[\s\S]*?findFamilyNeutralFallbackControl\(previousDrawerEl\)/,
			"MacaronNavbar dismissMobileDrawer must let portalToSiteOverlayLayer.destroy() release modalHandle before tick().then() restores focus to visible returnTarget, mobileTriggerEl, or neutral topbar fallback.",
		);
		assert.match(
			scriptSrc,
			/if\s*\(\s*e\.key\s*===\s*"Tab"\s*&&\s*mobileDrawerOpen\s*&&\s*drawerEl\s*\)\s*\{[\s\S]*?drawerModalHandle\s*\?\s*!isTopSiteModalHandle\(drawerModalHandle\.id\)\s*:\s*isSearchOverlayOpen\(\)[\s\S]*?e\.defaultPrevented\s*\|\|\s*hasActiveBlockingModal\(document\)\s*\|\|\s*notTopModal[\s\S]*?getVisibleFocusables\(drawerEl\)[\s\S]*?drawerEl\.focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar Tab trap must rely on coordinator isTopSiteModalHandle when coordinated (preventing INT-P1-01 deadlock) and fallback to isSearchOverlayOpen() only when uncoordinated.",
		);
		assert.match(
			scriptSrc,
			/const\s+onResize\s*=\s*\(\)\s*=>\s*\{[\s\S]*?if\s*\(\s*!mobileDrawerOpen\s*\)\s*return;[\s\S]*?!isLayoutVisible\(headerEl\)\s*\|\|\s*\(\s*mobileTriggerEl\s*\?\s*!isLayoutVisible\(mobileTriggerEl\)\s*:\s*!isLayoutVisible\(drawerReturnFocusEl\)\s*\)[\s\S]*?drawerEl\.contains\(document\.activeElement\)[\s\S]*?mobileDrawerOpen\s*=\s*false;[\s\S]*?isFocusableVisible\(returnTarget\)[\s\S]*?getVisibleFocusables\(headerEl\)\[0\][\s\S]*?focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronNavbar onResize must auto-dismiss when headerEl or mobileTriggerEl hides at desktop breakpoint (P1-2/P2-4) and let portal destroy() release handles before tick() restores focus.",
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
			/const\s+handleKeydown\s*=\s*\(e:\s*KeyboardEvent\)\s*=>\s*\{[\s\S]*?e\.key\s*!==\s*"Escape"[\s\S]*?!isOpen[\s\S]*?e\.defaultPrevented[\s\S]*?e\.isComposing[\s\S]*?hasActiveBlockingModal\(document\)[\s\S]*?getSiteChromeInertCount\(\)\s*>\s*0[\s\S]*?isSearchOverlayOpen\(\)[\s\S]*?e\.preventDefault\(\);[\s\S]*?isOpen\s*=\s*false;[\s\S]*?if\s*\(\s*isElementVisible\(triggerBtnEl\)\s*\)\s*\{\s*triggerBtnEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}/,
			"SiteStyleSwitcher handleKeydown must guard Escape uniformly against active modals via getSiteChromeInertCount() > 0 (INT-P2-01), preventDefault, close, and restore focus only if triggerBtnEl is visible.",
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
			/if\s*\(\s*!skipFocusRestore\s*\)\s*\{\s*if\s*\(\s*isElementVisible\(previousActiveEl\)\s*\)\s*\{\s*previousActiveEl\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}\s*else\s*\{[\s\S]*?findFamilyNeutralFallbackControl\(lastDialogEl\)/,
			"MacaronSearchModal must restore focus to visible previousActiveEl or fallback to findFamilyNeutralFallbackControl.",
		);
		assert.match(
			searchSrc,
			/function\s+handleKeydown\(e:\s*KeyboardEvent\)\s*\{[\s\S]*?resolveSearchModalKeydownAction\(e,\s*\{[\s\S]*?hasBlockingModal:\s*hasActiveBlockingModal\(document\)[\s\S]*?isTopModal:\s*activeModalHandle[\s\S]*?isTopSiteModalHandle\(activeModalHandle\.id\)/,
			"MacaronSearchModal handleKeydown must delegate keyboard arbitration to resolveSearchModalKeydownAction with blocking & top-modal guards.",
		);
		assert.match(
			searchSrc,
			/if\s*\(\s*action\.kind\s*===\s*"close"\s*\)\s*\{\s*e\.preventDefault\(\);\s*onClose\(\);/,
			"MacaronSearchModal close action must preventDefault and call onClose.",
		);
		assert.match(
			searchSrc,
			/if\s*\(\s*action\.kind\s*===\s*"trap-tab"\s*&&\s*dialogEl\s*\)\s*\{[\s\S]*?getVisibleFocusables\(dialogEl\)[\s\S]*?dialogEl\.focus\(\{\s*preventScroll:\s*true\s*\}\)/,
			"MacaronSearchModal Tab trap must filter by isElementVisible and handle empty/outside focus safely.",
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
				'if (!isRenderedVisible(element) || element.closest("[inert]")) return false;',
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
			floatSrc.includes("if (hasActiveBlockingModal(document))") &&
				floatSrc.includes("floatingPanelModalBridge?.hasActiveModal?.()") &&
				floatSrc.includes("isSiteSearchOverlayOpen()"),
			true,
			"floating-panel Escape must yield to active blocking modal and coordinate top-modal / active-modal arbitration (INT-P1-01 & INT-P2-01)",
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
				"!colorModeOpen ||\n\t\t\t\thasActiveBlockingModal(document) ||\n\t\t\t\tgetSiteChromeInertCount() > 0 ||\n\t\t\t\tsiteOverlayState.searchOpen",
			),
			true,
			"SiteOverlayHost tick() focus must re-verify open/blocking-modal/site-modal/search state (R-C03-B4A P2-1 + INT-R2 P2-02)",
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
				for (const fn of this.listeners.get(ev.type) ?? []) {
					fn(ev);
				}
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
				get activeElement() {
					return currentActiveElement;
				},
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

			// K10 + P1-2 + P1-3 + D-1 + D-2 + P1-5 + R3 P0-1 + R3 P2-2:
			// Use REAL createModalLayerCoordinator in the floating-panel bridge so stale handleId
			// reopen within 300ms delay (P0-1) AND higher-modal non-open class rescan (P2-3) are
			// genuinely falsifiable!
			const overlayCoordReal = await import(
				"../../src/core/overlayCoordinator"
			);
			const modApi = asyncModObj.exports as {
				FLOATING_PANEL_OPEN_EVENT: string;
				registerFloatingPanelModalBridge: (b: unknown) => void;
				closeFloatingPanel: (el: unknown, opts?: unknown) => void;
				initializeFloatingPanels: (r: unknown) => void;
			};
			assert.equal(modApi.FLOATING_PANEL_OPEN_EVENT, "floating-panel:open");
			const openEvents: number[] = [];
			const openEventInertStates: boolean[] = [];
			drawerPanel.addEventListener(modApi.FLOATING_PANEL_OPEN_EVENT, () => {
				openEvents.push(1);
				openEventInertStates.push(drawerPanel.inert);
			});

			let scrollLockCount = 0;
			let isolationReleasedBeforeFocus = false;
			let drawerInertedByCoordinator = false;
			const bgRoot = navTrigger.parentElement ?? rootBody;
			const realModalCoord = overlayCoordReal.createModalLayerCoordinator(
				(stack) => {
					bgRoot.inert = stack.length > 0;
					const top = stack.at(-1);
					if (
						top &&
						top.role !== "nav-drawer" &&
						!drawerPanel.classList.contains("float-panel-closed")
					) {
						drawerPanel.inert = true;
						drawerInertedByCoordinator = true;
					} else if (drawerInertedByCoordinator) {
						drawerInertedByCoordinator = false;
						if (!drawerPanel.classList.contains("float-panel-closed")) {
							drawerPanel.inert = false;
						}
					}
				},
			);
			const origFocus = navTrigger.focus.bind(navTrigger);
			navTrigger.focus = () => {
				isolationReleasedBeforeFocus =
					!bgRoot.inert && realModalCoord.count === 0;
				origFocus();
			};
			modApi.registerFloatingPanelModalBridge({
				onModalOpen(panelEl: HTMLElement) {
					const mHandle = realModalCoord.acquireHandle(
						"nav-menu-panel",
						"nav-drawer",
						panelEl,
					);
					scrollLockCount += 1;
					let scrollReleased = false;
					return {
						handleId: mHandle.id,
						releaseIsolation: () => {
							mHandle.release();
						},
						releaseScroll: () => {
							if (scrollReleased) return;
							scrollReleased = true;
							scrollLockCount = Math.max(0, scrollLockCount - 1);
						},
					};
				},
				isTopModal: (handleId: number) => realModalCoord.isTopHandle(handleId),
			});

			navTrigger.visible = true;
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				openEvents.length,
				1,
				"FLOATING_PANEL_OPEN_EVENT fires on open",
			);
			assert.equal(
				bgRoot.inert,
				true,
				"opening modal drawer inerts background root",
			);
			assert.equal(drawerPanel.inert, false);
			assert.equal(realModalCoord.count, 1);
			assert.equal(scrollLockCount, 1);

			// P1-2 counterexample: 1px resize while background root is inert MUST NOT auto-dismiss open drawer!
			for (const cb of asyncWinListeners.get("resize") ?? []) cb({});
			await Promise.resolve();
			assert.equal(
				drawerPanel.classList.contains("float-panel-closed"),
				false,
				"1px resize while background root is inert must NOT auto-close open modal drawer (P1-2)",
			);

			// R3 P2-2 / P2-3: higher site-overlay modal pushed on top -> non-open class change & rescan MUST keep drawerPanel.inert = true!
			const higherModalHandle = realModalCoord.acquireHandle(
				"site-search",
				"site-overlay",
				searchOverlay as unknown as HTMLElement,
			);
			assert.equal(drawerPanel.inert, true);
			drawerPanel.classList.add("extra-rescan-class");
			modApi.initializeFloatingPanels(asyncFakeDoc);
			await Promise.resolve();
			assert.equal(
				drawerPanel.inert,
				true,
				"non-open class change/rescan while behind higher modal must keep drawerPanel.inert=true (P2-3)",
			);
			drawerPanel.classList.remove("extra-rescan-class");
			higherModalHandle.release();
			assert.equal(drawerPanel.inert, false);

			// R3 P0-1 counterexample: NORMAL close (300ms delayed scroll unlock, NOT immediateUnlock!) -> reopen within 300ms window!
			currentActiveElement = visibleLink;
			modApi.closeFloatingPanel(drawerPanel);
			assert.equal(bgRoot.inert, false);
			assert.equal(
				isolationReleasedBeforeFocus,
				true,
				"background inert must be released BEFORE restoreFocusBeforeHidingPanel runs (P1-2)",
			);
			assert.equal(
				currentActiveElement,
				navTrigger,
				"focus must return to visible trigger rather than dropping to document.body",
			);
			assert.equal(
				scrollLockCount,
				1,
				"normal close keeps scroll lock pending during 300ms exit transition",
			);

			// Reopen within 300ms window while stale handleId is still in panelModalHandles!
			drawerPanel.classList.remove("float-panel-closed");
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				openEvents.length,
				2,
				"R-C04-B2A-CORE-R4 P2-2: reopening within 300ms close window must emit second FLOATING_PANEL_OPEN_EVENT",
			);
			assert.equal(
				openEventInertStates[1],
				false,
				"R-C04-B2A-CORE-R4 P2-2: drawerPanel.inert must already be false inside FLOATING_PANEL_OPEN_EVENT",
			);
			assert.equal(
				drawerPanel.inert,
				false,
				"R3 P0-1: reopening modal drawer within 300ms close window must NEVER deadlock with drawerPanel.inert=true",
			);
			assert.equal(
				currentActiveElement,
				closeBtn,
				"R-C04-B2A-CORE-R4 P2-2: reopening within 300ms close window must land microtask initial focus on closeBtn",
			);
			assert.equal(bgRoot.inert, true);
			assert.equal(realModalCoord.count, 1);
			assert.equal(scrollLockCount, 1);

			// Immediate close cleans both isolation and scroll lock cleanly
			modApi.closeFloatingPanel(drawerPanel, { immediateUnlock: true });
			assert.equal(bgRoot.inert, false);
			assert.equal(realModalCoord.count, 0);
			assert.equal(scrollLockCount, 0);
			modApi.registerFloatingPanelModalBridge(null);
			await Promise.resolve();
			await Promise.resolve();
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

	it("K10 + D-1 + D-2 + P1-3: createModalLayerCoordinator & ScrollLockCoordinator isolate floating controls, keep closed nav-menu-panel inert, and reclaim leaving-chat workspace modals", async () => {
		const overlayCoord = await import("../../src/core/overlayCoordinator");
		const siteActionsMod = await import("../../src/core/siteActions");

		// 1. ScrollLockCoordinator panelEl orphan reclaim
		let locked = false;
		const scrollCoord = overlayCoord.createScrollLockCoordinator((v) => {
			locked = v;
		});
		const connectedPanel = { isConnected: true } as unknown as HTMLElement;
		const detachedPanel = { isConnected: false } as unknown as HTMLElement;
		const hConn = scrollCoord.acquireHandle("site-search", connectedPanel);
		const hDet = scrollCoord.acquireHandle("chat-modal", detachedPanel);
		assert.equal(locked, true);
		assert.equal(scrollCoord.count, 2);
		assert.equal(scrollCoord.reclaimDisconnectedHandles(), 1);
		assert.equal(scrollCoord.count, 1);
		assert.equal(
			locked,
			true,
			"reclaiming detached handle must keep connected handle locked",
		);
		assert.equal(hDet.active, false);
		assert.equal(hConn.release(), true);
		assert.equal(locked, false);

		// 2. ModalLayerCoordinator stack ordering + D-1 closed #nav-menu-panel guard + constructive anti-self-inert
		const stacks: Array<{ roles: string[]; legacy: number }> = [];
		const modalCoord = overlayCoord.createModalLayerCoordinator(
			(stack, legacy) => {
				stacks.push({ roles: stack.map((e) => e.role), legacy });
			},
		);
		const hNav = modalCoord.acquireHandle(
			"nav-menu-panel",
			"nav-drawer",
			connectedPanel,
		);
		const hSearch = modalCoord.acquireHandle(
			"site-search",
			"site-overlay",
			connectedPanel,
		);
		const hChat = modalCoord.acquireHandle(
			"chat-modal",
			"workspace-modal",
			detachedPanel,
		);
		assert.equal(modalCoord.isTopHandle(hChat.id), true);
		assert.equal(modalCoord.isTopHandle(hSearch.id), false);
		assert.equal(modalCoord.count, 3);
		// Reclaim detached workspace modal (simulating Swup leaving /chat/)
		assert.equal(
			modalCoord.reclaimDisconnectedHandles(
				(e) => e.role === "workspace-modal",
			),
			1,
		);
		assert.equal(modalCoord.isTopHandle(hSearch.id), true);
		assert.equal(hSearch.release(), true);
		assert.equal(modalCoord.isTopHandle(hNav.id), true);
		assert.equal(hNav.release(), true);
		assert.equal(modalCoord.count, 0);
		assert.equal(stacks.length >= 5, true);

		// 3. Real DOM execution of siteHostAdapter.syncModalIsolationToDom (P1-1, P1-4, D-1, P2-4)
		const tsMod = await import("typescript");
		const adapterSource = fs
			.readFileSync(
				path.join(process.cwd(), "src/layouts/siteHostAdapter.ts"),
				"utf8",
			)
			.replace(/\bimport\.meta\.env\.DEV\b/g, "false");
		const adapterTranspiled = tsMod.default.transpileModule(adapterSource, {
			compilerOptions: {
				module: tsMod.default.ModuleKind.CommonJS,
				target: tsMod.default.ScriptTarget.ES2022,
			},
		}).outputText;
		const adapterExports: Record<string, unknown> = {};
		const adapterModObj = { exports: adapterExports };
		const evalAdapter = new Function(
			"exports",
			"require",
			"module",
			adapterTranspiled,
		);
		evalAdapter(
			adapterExports,
			(spec: string) => {
				if (spec === "@/core/overlayCoordinator") return overlayCoord;
				if (spec === "@/core/siteActions") return siteActionsMod;
				return {};
			},
			adapterModObj,
		);
		const hostAdapterMod = adapterModObj.exports as {
			syncModalIsolationToDom: (
				stack: readonly {
					id: number;
					owner: string;
					role: "nav-drawer" | "site-overlay" | "workspace-modal";
					panelEl: HTMLElement | null;
				}[],
				legacyDepth: number,
			) => void;
		};
		const origDoc = (globalThis as { document?: unknown }).document;
		try {
			class MiniEl {
				id: string;
				inert = false;
				isConnected = true;
				parentElement: MiniEl | null = null;
				children: MiniEl[] = [];
				classes = new Set<string>();
				classList = {
					add: (...cs: string[]) => {
						for (const c of cs) this.classes.add(c);
					},
					remove: (...cs: string[]) => {
						for (const c of cs) this.classes.delete(c);
					},
					contains: (c: string) => this.classes.has(c),
				};
				constructor(id: string, initClasses: string[] = []) {
					this.id = id;
					for (const c of initClasses) this.classes.add(c);
				}
				append(child: MiniEl): MiniEl {
					child.parentElement = this;
					this.children.push(child);
					return child;
				}
				contains(target: unknown): boolean {
					let cur = target as MiniEl | null;
					while (cur) {
						if (cur === this) return true;
						cur = cur.parentElement;
					}
					return false;
				}
			}

			const topRow = new MiniEl("top-row");
			const contentPanel = new MiniEl("content-panel");
			const floatingControls = new MiniEl("floating-ctrl", [
				"floating-controls-container",
			]);
			const navMenuPanel = new MiniEl("nav-menu-panel", ["float-panel-closed"]);
			navMenuPanel.inert = true;
			const siteOverlayLayer = new MiniEl("site-overlay-layer");
			const drawerInOverlay = siteOverlayLayer.append(
				new MiniEl("macaron-drawer"),
			);
			const searchInOverlay = siteOverlayLayer.append(
				new MiniEl("search-modal"),
			);
			const chatModalLayer = new MiniEl("chat-modal-layer");
			const chatModal = chatModalLayer.append(new MiniEl("chat-dialog"));

			const byId = new Map<string, MiniEl>([
				["top-row", topRow],
				["content-panel", contentPanel],
				["nav-menu-panel", navMenuPanel],
				["site-overlay-layer", siteOverlayLayer],
				["chat-modal-layer", chatModalLayer],
			]);
			(globalThis as { document?: unknown }).document = {
				getElementById: (id: string) => byId.get(id) ?? null,
				querySelectorAll: (sel: string) =>
					sel === ".floating-controls-container" ? [floatingControls] : [],
			};

			// (a) D-1: closed #nav-menu-panel stays inert=true after site-overlay opens & closes
			hostAdapterMod.syncModalIsolationToDom(
				[
					{
						id: 1,
						owner: "site-search",
						role: "site-overlay",
						panelEl: searchInOverlay as unknown as HTMLElement,
					},
				],
				0,
			);
			assert.equal(topRow.inert, true);
			assert.equal(contentPanel.inert, true);
			assert.equal(floatingControls.inert, true);
			assert.equal(siteOverlayLayer.inert, false);
			assert.equal(navMenuPanel.inert, true);
			hostAdapterMod.syncModalIsolationToDom([], 0);
			assert.equal(topRow.inert, false);
			assert.equal(floatingControls.inert, false);
			assert.equal(
				navMenuPanel.inert,
				true,
				"D-1: closed #nav-menu-panel must remain inert=true when modal stack empties",
			);

			// (b) P1-1 Path A: open #nav-menu-panel beneath site-overlay MUST be inert=true, then restore when overlay closes
			navMenuPanel.classList.remove("float-panel-closed");
			navMenuPanel.inert = false;
			hostAdapterMod.syncModalIsolationToDom(
				[
					{
						id: 10,
						owner: "nav-menu-panel",
						role: "nav-drawer",
						panelEl: navMenuPanel as unknown as HTMLElement,
					},
					{
						id: 11,
						owner: "site-search",
						role: "site-overlay",
						panelEl: searchInOverlay as unknown as HTMLElement,
					},
				],
				0,
			);
			assert.equal(
				navMenuPanel.inert,
				true,
				"P1-1 Path A: open #nav-menu-panel beneath site-overlay must be inert=true",
			);
			assert.equal(searchInOverlay.inert, false);

			// (c) P1-1 Path B: site-overlay beneath workspace-modal MUST inert #site-overlay-layer
			hostAdapterMod.syncModalIsolationToDom(
				[
					{
						id: 11,
						owner: "site-search",
						role: "site-overlay",
						panelEl: searchInOverlay as unknown as HTMLElement,
					},
					{
						id: 12,
						owner: "chat-modal",
						role: "workspace-modal",
						panelEl: chatModal as unknown as HTMLElement,
					},
				],
				0,
			);
			assert.equal(
				siteOverlayLayer.inert,
				true,
				"P1-1 Path B: #site-overlay-layer beneath workspace-modal must be inert=true",
			);
			assert.equal(chatModal.inert, false);

			// (d) P1-4: lower site-overlay releasing BEFORE top site-overlay must clear panelEl.inert back to false
			hostAdapterMod.syncModalIsolationToDom(
				[
					{
						id: 20,
						owner: "macaron-drawer",
						role: "site-overlay",
						panelEl: drawerInOverlay as unknown as HTMLElement,
					},
					{
						id: 21,
						owner: "site-search",
						role: "site-overlay",
						panelEl: searchInOverlay as unknown as HTMLElement,
					},
				],
				0,
			);
			assert.equal(drawerInOverlay.inert, true);
			assert.equal(searchInOverlay.inert, false);
			// Lower drawer exits first while search stays open
			hostAdapterMod.syncModalIsolationToDom(
				[
					{
						id: 21,
						owner: "site-search",
						role: "site-overlay",
						panelEl: searchInOverlay as unknown as HTMLElement,
					},
				],
				0,
			);
			assert.equal(
				drawerInOverlay.inert,
				false,
				"P1-4: lower site-overlay exiting before top must clear its inert=true",
			);
			hostAdapterMod.syncModalIsolationToDom([], 0);
			assert.equal(siteOverlayLayer.inert, false);
			assert.equal(topRow.inert, false);
		} finally {
			if (origDoc === undefined)
				delete (globalThis as { document?: unknown }).document;
			else (globalThis as { document?: unknown }).document = origDoc;
		}
		assert.equal(typeof siteActionsMod.acquireSiteModalHandle, "function");
		assert.equal(typeof siteActionsMod.isTopSiteModalHandle, "function");
	});

	it("K09: resolveSearchModalKeydownAction passes through Enter on buttons/links/modifiers, syncs list Arrow focus, navigates only on unmodified input Enter, and ignores IME/blocking modals", async () => {
		const { resolveSearchModalKeydownAction } = await import(
			"../../src/services/searchService"
		);

		const baseCtx = {
			open: true,
			hasBlockingModal: false,
			isTopModal: true,
			targetIsInput: false,
			targetInList: false,
			resultsLength: 3,
			activeIndex: 0,
		};

		// 1. Enter on Clear button / ESC button / Retry button / Full Search link -> MUST passthrough (never hijacked to result[0]!)
		for (const label of [
			"clear-btn",
			"esc-btn",
			"retry-btn",
			"full-search-link",
		]) {
			assert.deepEqual(
				resolveSearchModalKeydownAction({ key: "Enter" }, baseCtx),
				{ kind: "passthrough" },
				`K09: Enter on ${label} must passthrough to native activation`,
			);
		}

		// 2. Enter & Ctrl+Enter on 2nd result link inside listEl -> MUST passthrough so native/Swup click activates the focused link
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter" },
				{ ...baseCtx, targetInList: true, activeIndex: 1 },
			),
			{ kind: "passthrough" },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter", ctrlKey: true },
				{ ...baseCtx, targetInList: true, activeIndex: 1 },
			),
			{ kind: "passthrough" },
		);

		// 3. Modified Enter even inside <input> -> MUST passthrough
		for (const mod of [
			{ ctrlKey: true },
			{ metaKey: true },
			{ shiftKey: true },
			{ altKey: true },
		]) {
			assert.deepEqual(
				resolveSearchModalKeydownAction(
					{ key: "Enter", ...mod },
					{ ...baseCtx, targetIsInput: true, activeIndex: 1 },
				),
				{ kind: "passthrough" },
			);
		}

		// 4. Unmodified Enter inside <input> with results -> navigate-active; with 0 results -> passthrough
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter" },
				{ ...baseCtx, targetIsInput: true, activeIndex: 2 },
			),
			{ kind: "navigate-active", index: 2 },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter" },
				{ ...baseCtx, targetIsInput: true, resultsLength: 0, activeIndex: 0 },
			),
			{ kind: "passthrough" },
		);

		// 5. ArrowDown / ArrowUp in listEl -> move-active with focusResult: true; in <input> -> focusResult: false; on button -> passthrough
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "ArrowDown" },
				{ ...baseCtx, targetInList: true, activeIndex: 1 },
			),
			{ kind: "move-active", nextIndex: 2, focusResult: true },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "ArrowUp" },
				{ ...baseCtx, targetInList: true, activeIndex: 0 },
			),
			{ kind: "move-active", nextIndex: 2, focusResult: true },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "ArrowDown" },
				{ ...baseCtx, targetIsInput: true, activeIndex: 0 },
			),
			{ kind: "move-active", nextIndex: 1, focusResult: false },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction({ key: "ArrowDown" }, baseCtx),
			{ kind: "passthrough" },
		);

		// 6. Escape & Tab -> close / trap-tab; IME / defaultPrevented / blocking modal / non-top modal -> ignore
		assert.deepEqual(
			resolveSearchModalKeydownAction({ key: "Escape" }, baseCtx),
			{ kind: "close" },
		);
		assert.deepEqual(resolveSearchModalKeydownAction({ key: "Tab" }, baseCtx), {
			kind: "trap-tab",
		});
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter", isComposing: true },
				{ ...baseCtx, targetIsInput: true },
			),
			{ kind: "ignore" },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Enter", keyCode: 229 },
				{ ...baseCtx, targetIsInput: true },
			),
			{ kind: "ignore" },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Escape", defaultPrevented: true },
				baseCtx,
			),
			{ kind: "ignore" },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Escape" },
				{ ...baseCtx, hasBlockingModal: true },
			),
			{ kind: "ignore" },
		);
		assert.deepEqual(
			resolveSearchModalKeydownAction(
				{ key: "Escape" },
				{ ...baseCtx, isTopModal: false },
			),
			{ kind: "ignore" },
		);
	});

	it("K10 + D-2 + D-7 + K09: MacaronNavbar & MacaronSearchModal compile cleanly, enforce portal-before-lock, z-index 1050 < 1100, isRenderedVisible breakpoint guards, and modifier-safe link clicks", () => {
		const navbarRaw = readRepoFile(
			"src/components/home-themes/macaron/MacaronNavbar.svelte",
		);
		const searchModalRaw = readRepoFile(
			"src/components/home-themes/macaron/MacaronSearchModal.svelte",
		);

		for (const [label, src] of [
			["MacaronNavbar.svelte", navbarRaw],
			["MacaronSearchModal.svelte", searchModalRaw],
		] as const) {
			for (const generate of ["client", "server"] as const) {
				const compiled = compile(src, { filename: label, generate });
				assert.equal(
					compiled.warnings.length,
					0,
					`${label} [${generate}] emitted unexpected Svelte warnings: ${compiled.warnings.map((w) => w.code).join(", ")}`,
				);
			}
		}

		const navbarSrc = stripComments(navbarRaw);
		const searchSrc = stripComments(searchModalRaw);

		// D-2: portalTarget.appendChild(node) MUST precede acquireSiteModalHandle inside portalToSiteOverlayLayer
		const portalBlockStart = navbarSrc.indexOf(
			"function portalToSiteOverlayLayer(",
		);
		const portalBlockEnd = navbarSrc.indexOf("function clearNavCloseTimer(");
		assert.ok(portalBlockStart > -1 && portalBlockEnd > portalBlockStart);
		const portalBlock = navbarSrc.slice(portalBlockStart, portalBlockEnd);
		const appendIdx = portalBlock.indexOf("portalTarget.appendChild(node)");
		const acquireModalIdx = portalBlock.indexOf("acquireSiteModalHandle(");
		const acquireScrollIdx = portalBlock.indexOf(
			"acquireDocumentScrollLockHandle(",
		);
		assert.ok(
			appendIdx > -1 &&
				acquireModalIdx > appendIdx &&
				acquireScrollIdx > appendIdx,
			"D-2: MacaronNavbar must append drawer node to #site-overlay-layer BEFORE acquiring modal & scroll handles",
		);
		assert.ok(
			portalBlock.includes("node.parentNode === portalTarget") &&
				portalBlock.includes("node.remove()") &&
				portalBlock.includes("modalHandle.release()") &&
				portalBlock.includes("scrollHandle.release()"),
			"D-2: portalToSiteOverlayLayer destroy() must release handles and remove node only from portalTarget",
		);
		assert.ok(
			navbarSrc.includes("use:portalToSiteOverlayLayer") &&
				navbarSrc.includes("if (drawerEl?.contains(target)) return;") &&
				navbarSrc.includes("HOME_THEME_CHANGE_EVENT"),
			"MacaronNavbar must apply use:portalToSiteOverlayLayer, guard onPointerDown for portaled drawerEl, and handle cross-family theme switch cleanup",
		);

		// z-index layering: floating controls (1000) < Macaron drawer (1050) < Macaron search modal (1100) < chat modal layer (1200)
		const drawerZMatch = navbarRaw.match(
			/\.mj-drawer-backdrop\s*\{[\s\S]*?z-index:\s*(\d+)/,
		);
		const searchZMatch = searchModalRaw.match(
			/\.mj-search-overlay\s*\{[\s\S]*?z-index:\s*(\d+)/,
		);
		assert.equal(Number(drawerZMatch?.[1]), 1050);
		assert.equal(Number(searchZMatch?.[1]), 1100);

		// MacaronSearchModal K09 + K10 + INT-P1-01 wiring: binds outer overlayEl to modal & scroll handles, onfocus sync, modifier-key guard, top-modal check, neutral fallback
		assert.ok(
			searchSrc.includes("bind:this={overlayEl}") &&
				searchSrc.includes(
					"const modalRoot = untrack(() => overlayEl ?? dialogEl);",
				) &&
				searchSrc.includes("onfocus={() => (activeIndex = i)}") &&
				searchSrc.includes("handleLinkClick") &&
				searchSrc.includes(
					"e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0",
				) &&
				searchSrc.includes(
					'acquireSiteModalHandle(\n\t\t\t"site-search",\n\t\t\t"site-overlay",\n\t\t\tmodalRoot,',
				) &&
				searchSrc.includes(
					'acquireDocumentScrollLockHandle(\n\t\t\t"site-search",\n\t\t\tmodalRoot,\n\t\t)',
				) &&
				searchSrc.includes("action.focusResult && listEl") &&
				searchSrc.includes("findFamilyNeutralFallbackControl(lastDialogEl)"),
			"MacaronSearchModal must bind outer .mj-search-overlay (INT-P1-01) and wire K09 focus/modifier guards and K10 modal/scroll handles with D-7 fallback",
		);
	});

	it("K07 + D-3: DynamicFeed, TabNav, CommentsSidebar, and dynamic/[slug] route history updates through committed coordinators with zero bare null-state history writes", async () => {
		const dynamicFeedRaw = readRepoFile(
			"src/components/pages/dynamic/DynamicFeed.svelte",
		);
		const tabNavRaw = readRepoFile("src/components/common/TabNav.svelte");
		const commentsSidebarRaw = readRepoFile(
			"src/components/widget/CommentsSidebar.svelte",
		);
		const dynamicSlugRaw = readRepoFile("src/pages/dynamic/[slug].astro");

		// 1. Compile all 3 Svelte K07 consumers with 0 errors and 0 warnings
		for (const [label, src] of [
			["DynamicFeed.svelte", dynamicFeedRaw],
			["TabNav.svelte", tabNavRaw],
			["CommentsSidebar.svelte", commentsSidebarRaw],
		] as const) {
			for (const generate of ["client", "server"] as const) {
				const compiled = compile(src, { filename: label, generate });
				assert.equal(
					compiled.warnings.length,
					0,
					`${label} [${generate}] emitted unexpected Svelte warnings: ${compiled.warnings.map((w) => w.code).join(", ")}`,
				);
			}
		}

		// 2. Zero bare history.replaceState(null / pushState(null across all 4 files
		for (const [label, raw] of [
			["DynamicFeed.svelte", dynamicFeedRaw],
			["TabNav.svelte", tabNavRaw],
			["CommentsSidebar.svelte", commentsSidebarRaw],
			["src/pages/dynamic/[slug].astro", dynamicSlugRaw],
		] as const) {
			const stripped = stripComments(raw);
			assert.equal(
				/history\.(?:replaceState|pushState)\(\s*null\b/.test(stripped),
				false,
				`${label} must NEVER clear Swup history.state with null`,
			);
		}

		assert.ok(
			dynamicFeedRaw.includes("replaceCommittedPageUrl") &&
				dynamicFeedRaw.includes("getCurrentPageInstanceId") &&
				!stripComments(dynamicFeedRaw).includes("history.replaceState("),
			"DynamicFeed.svelte must route updateUrl through replaceCommittedPageUrl with pageInstanceId guard",
		);
		assert.ok(
			tabNavRaw.includes("replaceCommittedPageUrl") &&
				!stripComments(tabNavRaw).includes("history.replaceState("),
			"TabNav.svelte must route clickTab hash updates through replaceCommittedPageUrl",
		);
		assert.ok(
			commentsSidebarRaw.includes("pushCommittedPageHash") &&
				!stripComments(commentsSidebarRaw).includes("history.pushState("),
			"CommentsSidebar.svelte must route same-page comment jump through pushCommittedPageHash",
		);
		assert.ok(
			dynamicSlugRaw.includes("__lengxiGetCurrentPageInstanceId") &&
				dynamicSlugRaw.includes("__lengxiReplaceCommittedUrl") &&
				dynamicSlugRaw.includes("expectedPageInstanceId: pageId"),
			"dynamic/[slug].astro must capture pageId before 280ms timer and call __lengxiReplaceCommittedUrl with expectedPageInstanceId",
		);

		// 3. Real runtime execution of TabNav / CommentsSidebar / dynamic/[slug] history updates via selectionStore
		const selectionStore = await import("../../src/core/selectionStore");
		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDocument = g.document;
		try {
			let currentHref = "https://example.com/dynamic/hello/?theme=macaron";
			let currentState: Record<string, unknown> = {
				source: "swup",
				url: "/dynamic/hello/?theme=macaron",
				random: 42,
				index: 3,
			};
			class FakeSwupLocation extends URL {
				get url(): string {
					return `${this.pathname}${this.search}`;
				}
			}
			const swupMock = {
				currentHistoryIndex: 3,
				location: new FakeSwupLocation(currentHref),
			};
			const replaceCalls: Array<{ state: unknown; url: string }> = [];
			const pushCalls: Array<{ state: unknown; url: string }> = [];

			const fakeLoc = {
				get href() {
					return currentHref;
				},
				get pathname() {
					return new URL(currentHref).pathname;
				},
				get search() {
					return new URL(currentHref).search;
				},
				get hash() {
					return new URL(currentHref).hash;
				},
			};

			g.document = {};
			g.window = {
				addEventListener: () => {},
				location: fakeLoc,
				swup: swupMock,
				history: {
					get state() {
						return currentState;
					},
					replaceState(state: unknown, _title: string, url?: string | URL) {
						currentState = state as Record<string, unknown>;
						if (url) currentHref = new URL(String(url), currentHref).toString();
						replaceCalls.push({ state, url: currentHref });
					},
					pushState(state: unknown, _title: string, url?: string | URL) {
						currentState = state as Record<string, unknown>;
						if (url) currentHref = new URL(String(url), currentHref).toString();
						pushCalls.push({ state, url: currentHref });
					},
				},
			};

			selectionStore.getSelectionCoordinator().resetForTests();
			selectionStore.setCommittedPathname("/dynamic/hello/?theme=macaron");

			// (a) TabNav clickTab -> replaceCommittedPageUrl preserves Swup state & updates state.url
			assert.equal(
				selectionStore.replaceCommittedPageUrl((u) => {
					u.hash = "#tab-media";
				}),
				true,
			);
			assert.equal(currentState.source, "swup");
			assert.equal(currentState.random, 42);
			assert.equal(currentState.url, "/dynamic/hello/?theme=macaron#tab-media");
			assert.equal(swupMock.location.hash, "#tab-media");

			// (b) CommentsSidebar same-page click -> pushCommittedPageHash preserves Swup state & increments index
			assert.equal(selectionStore.pushCommittedPageHash("#comment-77"), true);
			assert.equal(currentState.source, "swup");
			assert.equal(currentState.index, 4);
			assert.equal(swupMock.currentHistoryIndex, 4);
			assert.equal(
				currentState.url,
				"/dynamic/hello/?theme=macaron#comment-77",
			);
			assert.equal(swupMock.location.hash, "#comment-77");
			assert.equal(pushCalls.length, 1);

			// (c) dynamic/[slug] 280ms callback: succeeds on same pageInstanceId, REJECTED after Swup navigates away!
			const capturedPageId = selectionStore.getCurrentPageInstanceId();
			assert.equal(
				selectionStore.replaceCommittedPageUrl(
					(u) => {
						u.hash = "#post-comments";
					},
					{ expectedPageInstanceId: capturedPageId },
				),
				true,
			);
			assert.equal(
				currentState.url,
				"/dynamic/hello/?theme=macaron#post-comments",
			);

			// Simulate Swup navigation to another page before delayed callback fires
			const replaceCountBeforeNav = replaceCalls.length;
			selectionStore.bumpPageInstance();
			currentHref = "https://example.com/posts/other/";
			currentState = { source: "swup", url: "/posts/other/", index: 5 };
			selectionStore.setCommittedPathname("/posts/other/");

			assert.equal(
				selectionStore.replaceCommittedPageUrl(
					(u) => {
						u.hash = "#post-comments";
					},
					{ expectedPageInstanceId: capturedPageId },
				),
				false,
				"stale pageInstanceId from 280ms timer MUST NOT mutate the new page URL",
			);
			assert.equal(replaceCalls.length, replaceCountBeforeNav);
			assert.equal(currentHref, "https://example.com/posts/other/");
		} finally {
			selectionStore.getSelectionCoordinator().resetForTests();
			if (origWindow === undefined) delete g.window;
			else g.window = origWindow;
			if (origDocument === undefined) delete g.document;
			else g.document = origDocument;
		}
	});

	it("R-C04-B2B-A P1-1 + D-2 + P2-1 + P2-4: real MacaronNavbar drawer lifecycle survives same-tick close+reopen, releases inert strictly before focus return, dismisses on desktop resize regardless of always-visible return target, and respects modifier/_blank links", async () => {
		const overlayCoord = await import("../../src/core/overlayCoordinator");
		const navbarRaw = readRepoFile(
			"src/components/home-themes/macaron/MacaronNavbar.svelte",
		);
		const scriptMatch = navbarRaw.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
		assert.ok(scriptMatch?.[1]);
		const scriptSource = scriptMatch[1];

		// Verify P1-1 ownership boundary: close/dismiss/resize/themeChange must NOT prematurely call releaseDrawerHandles()
		const sf = ts.createSourceFile(
			"MacaronNavbar.ts",
			scriptSource,
			ts.ScriptTarget.Latest,
			true,
			ts.ScriptKind.TS,
		);
		const extractDeclText = (name: string): string => {
			let found = "";
			const visit = (node: ts.Node) => {
				if (found) return;
				if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
					found = node.getText(sf);
					return;
				}
				if (
					ts.isVariableDeclaration(node) &&
					ts.isIdentifier(node.name) &&
					node.name.text === name &&
					node.initializer
				) {
					found = `const ${name} = ${node.initializer.getText(sf)};`;
					return;
				}
				ts.forEachChild(node, visit);
			};
			visit(sf);
			assert.ok(found, `Failed to extract ${name} from MacaronNavbar.svelte`);
			return found;
		};

		const extractedFns = [
			extractDeclText("releaseDrawerHandles"),
			extractDeclText("portalToSiteOverlayLayer"),
			extractDeclText("clearNavCloseTimer"),
			extractDeclText("closeDrawerForNavigation"),
			extractDeclText("openMobileDrawer"),
			extractDeclText("dismissMobileDrawer"),
			extractDeclText("handleDrawerLinkClick"),
			extractDeclText("onResize"),
			extractDeclText("onThemeChange"),
		];
		for (const fnName of [
			"closeDrawerForNavigation",
			"dismissMobileDrawer",
			"onResize",
			"onThemeChange",
		]) {
			const body = extractDeclText(fnName);
			assert.equal(
				body.includes("releaseDrawerHandles("),
				false,
				`P1-1: ${fnName} must NOT call releaseDrawerHandles() synchronously before Svelte 5 {#if} teardown`,
			);
		}

		const compiledSnippet = ts.transpileModule(
			`${extractedFns.join("\n\n")}\nreturn { portalToSiteOverlayLayer, closeDrawerForNavigation, openMobileDrawer, dismissMobileDrawer, handleDrawerLinkClick, onResize, getModalHandle: () => drawerModalHandle, getScrollHandle: () => drawerScrollHandle, getOpen: () => mobileDrawerOpen };`,
			{
				compilerOptions: {
					module: ts.ModuleKind.None,
					target: ts.ScriptTarget.ES2022,
				},
			},
		).outputText;

		class MiniDomNode {
			id = "";
			parentNode: MiniDomNode | null = null;
			parentElement: MiniDomNode | null = null;
			children: MiniDomNode[] = [];
			isConnected = true;
			inert = false;
			visible = true;
			target = "";
			onFocus?: () => void;
			constructor(id = "") {
				this.id = id;
			}
			appendChild(child: MiniDomNode): MiniDomNode {
				if (child.parentNode) {
					const idx = child.parentNode.children.indexOf(child);
					if (idx >= 0) child.parentNode.children.splice(idx, 1);
				}
				child.parentNode = this;
				child.parentElement = this;
				child.isConnected = true;
				this.children.push(child);
				return child;
			}
			remove(): void {
				if (this.parentNode) {
					const idx = this.parentNode.children.indexOf(this);
					if (idx >= 0) this.parentNode.children.splice(idx, 1);
				}
				this.parentNode = null;
				this.parentElement = null;
				this.isConnected = false;
			}
			contains(node: unknown): boolean {
				let cur = node as MiniDomNode | null;
				while (cur) {
					if (cur === this) return true;
					cur = cur.parentNode;
				}
				return false;
			}
			closest(sel: string): MiniDomNode | null {
				if (sel !== "[inert]") return null;
				let cur: MiniDomNode | null = this;
				while (cur) {
					if (cur.inert) return cur;
					cur = cur.parentNode;
				}
				return null;
			}
			focus(): void {
				this.onFocus?.();
				activeEl = this;
			}
		}

		class MiniAnchor extends MiniDomNode {}

		const chromeTop = new MiniDomNode("theme-chrome-top");
		const headerEl = chromeTop.appendChild(new MiniDomNode("mj-header"));
		const brandLogoBtn = headerEl.appendChild(new MiniDomNode("brand-logo"));
		const mobileTriggerEl = headerEl.appendChild(
			new MiniDomNode("mobile-trigger"),
		);
		const siteOverlayLayer = new MiniDomNode("site-overlay-layer");
		let activeEl: MiniDomNode | null = null;
		let mobileDrawerOpen = false;
		let renderedOpen = false;
		let mountedAction: { destroy: () => void } | null = null;
		let drawerBackdropEl: MiniDomNode | null = null;
		let drawerEl: MiniDomNode | null = null;
		let drawerCloseBtn: MiniDomNode | null = null;
		let flushScheduled = false;
		const tickWaiters: Array<() => void> = [];

		let scrollLocked = false;
		const modalCoord = overlayCoord.createModalLayerCoordinator((stack) => {
			chromeTop.inert = stack.length > 0;
		});
		const scrollCoord = overlayCoord.createScrollLockCoordinator((locked) => {
			scrollLocked = locked;
		});

		const pendingTimers: Array<() => void> = [];
		const fakeDoc = {
			body: new MiniDomNode("body"),
			documentElement: new MiniDomNode("html"),
			get activeElement() {
				return activeEl;
			},
			getElementById: (id: string) =>
				id === "site-overlay-layer" ? siteOverlayLayer : null,
		};

		const harness = new Function(
			"deps",
			`
			let mobileDrawerOpen = false;
			let drawerReturnFocusEl = null;
			let drawerModalHandle = null;
			let drawerScrollHandle = null;
			let navCloseTimer = null;
			const {
				document,
				window,
				HTMLElement,
				HTMLAnchorElement,
				Node,
				headerEl,
				mobileTriggerEl,
				getDrawerEl,
				setOpenState,
				tick,
				siteActions,
				closeAllMenus,
				notifyCloseStyleSwitcher,
				schedulePlacementSync,
				isLayoutVisible,
				isFocusableVisible,
				getVisibleFocusables,
				findFamilyNeutralFallbackControl,
				acquireSiteModalHandle,
				acquireDocumentScrollLockHandle,
				setTimeout,
				clearTimeout,
			} = deps;
			Object.defineProperty(deps, "_sync", {
				value: {
					get open() { return mobileDrawerOpen; },
					set open(v) { mobileDrawerOpen = v; setOpenState(v); },
				},
			});
			let _drawerElProxy = null;
			const __run = () => {
				${compiledSnippet
					.replace(
						/\bmobileDrawerOpen\s*=\s*([^;]+);/g,
						"mobileDrawerOpen = $1; setOpenState(mobileDrawerOpen);",
					)
					.replace(/\bdrawerEl\b/g, "getDrawerEl()")}
			};
			return __run();
			`,
		);

		let api!: {
			portalToSiteOverlayLayer: (node: MiniDomNode) => { destroy: () => void };
			closeDrawerForNavigation: () => void;
			openMobileDrawer: (trigger?: MiniDomNode | null) => void;
			dismissMobileDrawer: () => void;
			handleDrawerLinkClick: (e: {
				metaKey?: boolean;
				ctrlKey?: boolean;
				shiftKey?: boolean;
				altKey?: boolean;
				button: number;
				currentTarget: unknown;
			}) => void;
			onResize: () => void;
			getModalHandle: () => unknown;
			getScrollHandle: () => unknown;
			getOpen: () => boolean;
		};

		// Exact Svelte 5 microtask batching semantics: {#if mobileDrawerOpen} mounts/destroys once per microtask
		// AFTER all synchronous mutations in the tick, and strictly BEFORE tick().then(...) resolves!
		const flushSvelteIfBlock = () => {
			flushScheduled = false;
			if (renderedOpen !== mobileDrawerOpen) {
				renderedOpen = mobileDrawerOpen;
				if (renderedOpen) {
					drawerBackdropEl = new MiniDomNode("mj-drawer-backdrop");
					drawerEl = drawerBackdropEl.appendChild(new MiniDomNode("mj-drawer"));
					drawerCloseBtn = drawerEl.appendChild(
						new MiniDomNode("drawer-close"),
					);
					mountedAction = api.portalToSiteOverlayLayer(drawerBackdropEl);
				} else {
					mountedAction?.destroy();
					mountedAction = null;
					drawerBackdropEl = null;
					drawerEl = null;
					drawerCloseBtn = null;
				}
			}
			const waiters = tickWaiters.splice(0, tickWaiters.length);
			for (const resolve of waiters) resolve();
		};

		const scheduleSvelteFlush = () => {
			if (flushScheduled) return;
			flushScheduled = true;
			queueMicrotask(flushSvelteIfBlock);
		};

		const svelteTick = () =>
			new Promise<void>((resolve) => {
				tickWaiters.push(resolve);
				scheduleSvelteFlush();
			});

		api = harness({
			document: fakeDoc,
			window: {},
			HTMLElement: MiniDomNode,
			HTMLAnchorElement: MiniAnchor,
			Node: MiniDomNode,
			headerEl,
			mobileTriggerEl,
			getDrawerEl: () => drawerEl,
			setOpenState: (next: boolean) => {
				mobileDrawerOpen = next;
				scheduleSvelteFlush();
			},
			tick: svelteTick,
			siteActions: {
				closeAllOverlays: () => {
					// Mirrors real siteHostAdapter: dispatches mj:close-nav-menus -> closeDrawerForNavigation()!
					api.closeDrawerForNavigation();
				},
			},
			closeAllMenus: () => {},
			notifyCloseStyleSwitcher: () => {},
			schedulePlacementSync: () => {},
			isLayoutVisible: (el: MiniDomNode | null | undefined) =>
				Boolean(el?.isConnected && el.visible),
			isFocusableVisible: (el: MiniDomNode | null | undefined) =>
				Boolean(el?.isConnected && el.visible && !el.closest("[inert]")),
			getVisibleFocusables: (root: MiniDomNode) =>
				root === drawerEl
					? drawerCloseBtn
						? [drawerCloseBtn]
						: []
					: [brandLogoBtn],
			findFamilyNeutralFallbackControl: () => brandLogoBtn,
			acquireSiteModalHandle: (
				owner: string,
				role: "nav-drawer" | "site-overlay" | "workspace-modal",
				panelEl: MiniDomNode,
			) =>
				modalCoord.acquireHandle(
					owner,
					role,
					panelEl as unknown as HTMLElement,
				),
			acquireDocumentScrollLockHandle: (owner: string, panelEl: MiniDomNode) =>
				scrollCoord.acquireHandle(owner, panelEl as unknown as HTMLElement),
			setTimeout: (fn: () => void) => {
				pendingTimers.push(fn);
				return pendingTimers.length;
			},
			clearTimeout: () => {
				pendingTimers.length = 0;
			},
		});

		// 1. Open drawer -> mounts portaled action, locks modal & scroll, inerts chromeTop
		api.openMobileDrawer(mobileTriggerEl);
		await svelteTick();
		assert.equal(modalCoord.count, 1);
		assert.equal(scrollCoord.count, 1);
		assert.equal(scrollLocked, true);
		assert.equal(chromeTop.inert, true);
		assert.equal(siteOverlayLayer.children.length, 1);
		assert.equal(activeEl, drawerCloseBtn);

		// 2. P1-1 counterexample A: same-tick closeAllOverlays/closeDrawerForNavigation -> openMobileDrawer (true -> false -> true)
		api.closeDrawerForNavigation();
		api.openMobileDrawer(mobileTriggerEl);
		await svelteTick();
		assert.equal(
			modalCoord.count,
			1,
			"P1-1: same-tick true->false->true must preserve active modal handle (activeLocks === 1)",
		);
		assert.equal(scrollCoord.count, 1);
		assert.equal(scrollLocked, true);
		assert.equal(chromeTop.inert, true);
		assert.ok(api.getModalHandle() !== null);
		assert.ok(api.getScrollHandle() !== null);

		// 3. P1-1 counterexample B: same-tick double toggle (dismissMobileDrawer -> openMobileDrawer)
		api.dismissMobileDrawer();
		api.openMobileDrawer(mobileTriggerEl);
		await svelteTick();
		assert.equal(
			modalCoord.count,
			1,
			"P1-1: same-tick dismiss + reopen must keep modal handle intact",
		);
		assert.equal(scrollCoord.count, 1);
		assert.equal(chromeTop.inert, true);

		// 4. D-2 normal dismiss: destroy() releases inert strictly BEFORE focus restoration runs!
		let inertClearedBeforeFocus = false;
		mobileTriggerEl.onFocus = () => {
			inertClearedBeforeFocus =
				!chromeTop.inert && modalCoord.count === 0 && scrollCoord.count === 0;
		};
		api.dismissMobileDrawer();
		await svelteTick();
		assert.equal(modalCoord.count, 0);
		assert.equal(scrollCoord.count, 0);
		assert.equal(scrollLocked, false);
		assert.equal(chromeTop.inert, false);
		assert.equal(siteOverlayLayer.children.length, 0);
		assert.equal(
			inertClearedBeforeFocus,
			true,
			"D-2: portalToSiteOverlayLayer.destroy() must release background inert strictly before tick().then() restores focus",
		);
		assert.equal(activeEl, mobileTriggerEl);

		// 5. P2-4 counterexample: drawer opened while focus was on always-visible brandLogoBtn (no triggerEl),
		// then viewport resizes to desktop (mobileTriggerEl becomes hidden while brandLogoBtn stays visible) -> MUST dismiss!
		activeEl = brandLogoBtn;
		mobileTriggerEl.visible = true;
		api.openMobileDrawer(null);
		await svelteTick();
		assert.equal(modalCoord.count, 1);
		assert.equal(activeEl, drawerCloseBtn);
		mobileTriggerEl.visible = false;
		brandLogoBtn.visible = true;
		headerEl.visible = true;
		let brandFocusAfterInertClear = false;
		brandLogoBtn.onFocus = () => {
			brandFocusAfterInertClear = !chromeTop.inert && modalCoord.count === 0;
		};
		api.onResize();
		await svelteTick();
		assert.equal(
			api.getOpen(),
			false,
			"P2-4: crossing to desktop breakpoint (mobileTriggerEl hidden) must dismiss drawer even when drawerReturnFocusEl stays visible",
		);
		assert.equal(modalCoord.count, 0);
		assert.equal(scrollCoord.count, 0);
		assert.equal(brandFocusAfterInertClear, true);
		assert.equal(activeEl, brandLogoBtn);

		// 6. P2-1 counterexample: modifier/middle-click keeps drawer open; target="_blank" left-click dismisses & restores focus!
		mobileTriggerEl.visible = true;
		api.openMobileDrawer(mobileTriggerEl);
		await svelteTick();
		const externalAnchor = new MiniAnchor("ext-link");
		externalAnchor.target = "_blank";
		api.handleDrawerLinkClick({
			ctrlKey: true,
			button: 0,
			currentTarget: externalAnchor,
		});
		api.handleDrawerLinkClick({
			button: 1,
			currentTarget: externalAnchor,
		});
		assert.equal(
			pendingTimers.length,
			0,
			"P2-1: Ctrl+click and middle-click must NOT schedule drawer close",
		);
		assert.equal(api.getOpen(), true);

		api.handleDrawerLinkClick({
			button: 0,
			currentTarget: externalAnchor,
		});
		assert.equal(pendingTimers.length, 1);
		pendingTimers.shift()?.();
		await svelteTick();
		assert.equal(api.getOpen(), false);
		assert.equal(modalCoord.count, 0);
		assert.equal(
			activeEl,
			mobileTriggerEl,
			'P2-1: clicking target="_blank" drawer link must restore focus via dismissMobileDrawer()',
		);
	});

	it("R-C04-B2B-A P2-2 + P2-1: fetchPostSearchIndex guards stale cache/forceRetry responses, MacaronSearchModal guards ensureRemotePosts, and CommentsSidebar passes through modifier/middle clicks", async () => {
		const searchService = await import("../../src/services/searchService");
		const origFetch = globalThis.fetch;

		const createDeferred = <T>() => {
			let resolve!: (val: T) => void;
			let reject!: (err?: unknown) => void;
			const promise = new Promise<T>((res, rej) => {
				resolve = res;
				reject = rej;
			});
			return { promise, resolve, reject };
		};

		try {
			searchService.clearPostSearchIndexCache();
			const queue: Array<ReturnType<typeof createDeferred<Response>>> = [];
			globalThis.fetch = (() => {
				const d = createDeferred<Response>();
				queue.push(d);
				return d.promise;
			}) as typeof fetch;

			// Case 1: old request resolving AFTER clearPostSearchIndexCache() MUST NOT repopulate cache
			const p1 = searchService.fetchPostSearchIndex();
			assert.equal(queue.length, 1);
			searchService.clearPostSearchIndexCache();
			queue[0].resolve(
				new Response(
					JSON.stringify([
						{ id: "stale", title: "Stale", url: "/posts/stale/" },
					]),
					{ status: 200 },
				),
			);
			await p1;
			assert.equal(
				searchService.getCachedPostSearchIndex(),
				null,
				"P2-2: stale fetchPostSearchIndex response arriving after clearPostSearchIndexCache() must NOT repopulate cache",
			);

			// Case 2: old request resolving AFTER newer forceRetry MUST NOT overwrite newer cache
			const pOld = searchService.fetchPostSearchIndex();
			const pNew = searchService.fetchPostSearchIndex(true);
			assert.equal(queue.length, 3);
			queue[2].resolve(
				new Response(
					JSON.stringify([
						{ id: "fresh", title: "Fresh", url: "/posts/fresh/" },
					]),
					{ status: 200 },
				),
			);
			await pNew;
			assert.equal(searchService.getCachedPostSearchIndex()?.[0]?.id, "fresh");

			queue[1].resolve(
				new Response(
					JSON.stringify([
						{ id: "old-late", title: "Old Late", url: "/posts/old/" },
					]),
					{ status: 200 },
				),
			);
			await pOld;
			assert.equal(
				searchService.getCachedPostSearchIndex()?.[0]?.id,
				"fresh",
				"P2-2: late older fetchPostSearchIndex response must NOT overwrite newer forceRetry result",
			);
		} finally {
			searchService.clearPostSearchIndexCache();
			globalThis.fetch = origFetch;
		}

		// Verify MacaronSearchModal ensureRemotePosts sequence guard & CommentsSidebar modifier-key early return
		const searchModalSrc = stripComments(
			readRepoFile(
				"src/components/home-themes/macaron/MacaronSearchModal.svelte",
			),
		);
		assert.match(
			searchModalSrc,
			/let\s+remoteFetchSeq\s*=\s*0;[\s\S]*?const\s+seq\s*=\s*\+\+remoteFetchSeq;[\s\S]*?\.then\(\(list\)\s*=>\s*\{\s*if\s*\(\s*seq\s*!==\s*remoteFetchSeq\s*\)\s*return;[\s\S]*?\.catch\(\(\)\s*=>\s*\{\s*if\s*\(\s*seq\s*!==\s*remoteFetchSeq\s*\)\s*return;/,
			"P2-2: MacaronSearchModal.ensureRemotePosts must guard both .then and .catch with remoteFetchSeq",
		);

		const commentsSrc = stripComments(
			readRepoFile("src/components/widget/CommentsSidebar.svelte"),
		);
		assert.match(
			commentsSrc,
			/function\s+handleCommentClick\([\s\S]*?e\.metaKey\s*\|\|\s*e\.ctrlKey\s*\|\|\s*e\.shiftKey\s*\|\|\s*e\.altKey\s*\|\|\s*e\.button\s*!==\s*0[\s\S]*?return;[\s\S]*?e\.preventDefault\(\);/,
			"P2-1: CommentsSidebar.handleCommentClick must return early on modifier keys or non-left button before preventDefault()",
		);
	});

	it("R-C04-INT P1-01 & P2-01/P2-03: prevents keyboard deadlock when drawer stacks above .mj-search-overlay, isolates outer overlay, yields non-modal panels to active modals, and trims Waline token", async () => {
		const overlayCoord = await import("../../src/core/overlayCoordinator.ts");
		const siteActionsMod = await import("../../src/core/siteActions.ts");
		const { createModalLayerCoordinator } = overlayCoord;
		const tsMod = await import("typescript");
		const adapterSource = fs
			.readFileSync(
				path.join(process.cwd(), "src/layouts/siteHostAdapter.ts"),
				"utf8",
			)
			.replace(/\bimport\.meta\.env\.DEV\b/g, "false");
		const adapterTranspiled = tsMod.default.transpileModule(adapterSource, {
			compilerOptions: {
				module: tsMod.default.ModuleKind.CommonJS,
				target: tsMod.default.ScriptTarget.ES2022,
			},
		}).outputText;
		const adapterExports: Record<string, unknown> = {};
		const adapterModObj = { exports: adapterExports };
		new Function("exports", "require", "module", adapterTranspiled)(
			adapterExports,
			(spec: string) => {
				if (spec === "@/core/overlayCoordinator") return overlayCoord;
				if (spec === "@/core/siteActions") return siteActionsMod;
				return {};
			},
			adapterModObj,
		);
		const { syncModalIsolationToDom } = adapterModObj.exports as {
			syncModalIsolationToDom: (
				stack: readonly {
					id: number;
					owner: string;
					role: "nav-drawer" | "site-overlay" | "workspace-modal";
					panelEl: HTMLElement | null;
				}[],
				legacyDepth: number,
			) => void;
		};
		const fpSource = fs.readFileSync(
			path.join(process.cwd(), "src/utils/floating-panel-utils.ts"),
			"utf8",
		);
		const fpTranspiled = tsMod.default.transpileModule(fpSource, {
			compilerOptions: {
				module: tsMod.default.ModuleKind.CommonJS,
				target: tsMod.default.ScriptTarget.ES2022,
			},
		}).outputText;
		const fpExports: Record<string, unknown> = {};
		const fpModObj = { exports: fpExports };
		new Function("exports", "require", "module", fpTranspiled)(
			fpExports,
			(spec: string) => {
				if (spec === "@/core/overlayCoordinator") return overlayCoord;
				return {};
			},
			fpModObj,
		);
		const {
			registerFloatingPanelModalBridge,
			initializeFloatingPanels,
			setClickOutsideToClose,
			closeFloatingPanel,
		} =
			fpModObj.exports as typeof import("../../src/utils/floating-panel-utils.ts");

		type FakeEl = {
			id: string;
			isConnected: boolean;
			inert: boolean;
			tabIndex: number;
			classList: {
				add: (c: string) => void;
				remove: (c: string) => void;
				contains: (c: string) => boolean;
				toggle: (c: string, force?: boolean) => boolean;
			};
			attrs: Map<string, string>;
			dataset: Record<string, string>;
			getAttribute: (k: string) => string | null;
			setAttribute: (k: string, v: string) => void;
			removeAttribute: (k: string) => void;
			hasAttribute: (k: string) => boolean;
			parentElement: FakeEl | null;
			children: FakeEl[];
			contains: (n: unknown) => boolean;
			closest: (sel: string) => FakeEl | null;
			getClientRects: () => Array<{ width: number; height: number }>;
			querySelectorAll: (sel: string) => FakeEl[];
			querySelector: (sel: string) => FakeEl | null;
			focus: () => void;
			blur: () => void;
			dispatchEvent: () => boolean;
		};

		const listeners = new Map<string, Set<(ev: unknown) => void>>();
		const makeEl = (id: string, classes: string[] = []): FakeEl => {
			const cls = new Set(classes);
			const attrs = new Map<string, string>();
			const el: FakeEl = {
				id,
				isConnected: true,
				inert: false,
				tabIndex: 0,
				classList: {
					add: (c) => cls.add(c),
					remove: (c) => cls.delete(c),
					contains: (c) => cls.has(c),
					toggle: (c, force) => {
						const next = force ?? !cls.has(c);
						if (next) cls.add(c);
						else cls.delete(c);
						return next;
					},
				},
				attrs,
				dataset: {},
				getAttribute: (k) => attrs.get(k) ?? null,
				setAttribute: (k, v) => attrs.set(k, v),
				removeAttribute: (k) => attrs.delete(k),
				hasAttribute: (k) => attrs.has(k),
				parentElement: null,
				children: [],
				contains(n) {
					if (n === el) return true;
					return el.children.some((c) => c.contains(n));
				},
				closest(sel) {
					let cur: FakeEl | null = el;
					while (cur) {
						if (sel === "[inert]" && cur.inert) return cur;
						if (
							sel === '[aria-hidden="true"]' &&
							cur.getAttribute("aria-hidden") === "true"
						)
							return cur;
						cur = cur.parentElement;
					}
					return null;
				},
				getClientRects: () =>
					cls.has("float-panel-closed") ? [] : [{ width: 320, height: 600 }],
				querySelectorAll: (sel) => {
					if (sel.includes("button")) {
						return el.children.filter((c) => c.id.includes("btn"));
					}
					return [];
				},
				querySelector: () => null,
				focus: () => {},
				blur: () => {},
				dispatchEvent: () => true,
			};
			return el;
		};

		const overlayLayer = makeEl("site-overlay-layer");
		const searchOverlay = makeEl("mj-search-overlay", ["mj-search-overlay"]);
		searchOverlay.parentElement = overlayLayer;
		const searchDialog = makeEl("mj-search-dialog", ["mj-search-dialog"]);
		searchDialog.parentElement = searchOverlay;
		searchOverlay.children.push(searchDialog);
		overlayLayer.children.push(searchOverlay);

		const navPanel = makeEl("nav-menu-panel", ["float-panel-closed"]);
		navPanel.setAttribute("data-floating-panel", "");
		navPanel.setAttribute("data-floating-panel-modal-drawer", "true");
		navPanel.inert = true;
		const navCloseBtn = makeEl("nav-close-btn");
		navCloseBtn.parentElement = navPanel;
		navPanel.children.push(navCloseBtn);

		const displaySetting = makeEl("display-setting", ["float-panel-closed"]);
		displaySetting.setAttribute("data-floating-panel", "");

		const elementsById = new Map<string, FakeEl>([
			["site-overlay-layer", overlayLayer],
			["nav-menu-panel", navPanel],
			["display-setting", displaySetting],
		]);

		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDoc = g.document;
		const origMO = g.MutationObserver;
		const origHTMLElement = g.HTMLElement;
		const origNode = g.Node;
		const origCustomEvent = g.CustomEvent;

		class StubMO {
			cb: () => void;
			constructor(cb: () => void) {
				this.cb = cb;
			}
			observe() {}
			disconnect() {}
		}

		try {
			g.MutationObserver = StubMO;
			g.HTMLElement = Object;
			g.Node = Object;
			g.CustomEvent = class {
				type: string;
				detail: unknown;
				constructor(type: string, init?: { detail?: unknown }) {
					this.type = type;
					this.detail = init?.detail;
				}
			};
			g.window = {
				getComputedStyle: () => ({ display: "block", visibility: "visible" }),
				addEventListener: () => {},
				removeEventListener: () => {},
				setTimeout: (fn: () => void) => {
					fn();
					return 1;
				},
				clearTimeout: () => {},
			};
			g.document = {
				body: makeEl("body"),
				documentElement: makeEl("html"),
				activeElement: navCloseBtn,
				matches: () => false,
				getElementById: (id: string) => elementsById.get(id) ?? null,
				querySelector: (sel: string) =>
					sel === ".mj-search-overlay" ? searchOverlay : null,
				querySelectorAll: (sel: string) => {
					if (sel === "[data-floating-panel]")
						return [navPanel, displaySetting];
					return [];
				},
				addEventListener: (type: string, fn: (ev: unknown) => void) => {
					if (!listeners.has(type)) listeners.set(type, new Set());
					listeners.get(type)?.add(fn);
				},
				removeEventListener: (type: string, fn: (ev: unknown) => void) => {
					listeners.get(type)?.delete(fn);
				},
			};

			const coord = createModalLayerCoordinator((stack, legacyDepth) =>
				syncModalIsolationToDom(stack, legacyDepth),
			);
			registerFloatingPanelModalBridge({
				onModalOpen(panel) {
					const h = coord.acquireHandle("nav-menu-panel", "nav-drawer", panel);
					return {
						handleId: h.id,
						releaseIsolation: () => h.release(),
						releaseScroll: () => {},
					};
				},
				isTopModal: (id) => coord.isTopHandle(id),
				hasActiveModal: () => coord.count > 0,
			});

			setClickOutsideToClose("nav-menu-panel", ["nav-menu-switch"]);
			setClickOutsideToClose("display-setting", ["display-settings-switch"]);

			// 1. Lower MacaronSearchModal registers outer .mj-search-overlay
			const searchHandle = coord.acquireHandle(
				"site-search",
				"site-overlay",
				searchOverlay as unknown as HTMLElement,
			);
			assert.equal(searchOverlay.inert, false);

			// 2. Higher #nav-menu-panel opens on top -> outer .mj-search-overlay MUST become inert=true
			navPanel.classList.remove("float-panel-closed");
			navPanel.inert = false;
			const navHandle = coord.acquireHandle(
				"nav-menu-panel",
				"nav-drawer",
				navPanel as unknown as HTMLElement,
			);
			assert.equal(
				searchOverlay.inert,
				true,
				"INT-P1-01: outer .mj-search-overlay MUST be inert=true when a higher modal is stacked above it",
			);
			assert.equal(navPanel.inert, false);
			navHandle.release();
			closeFloatingPanel(navPanel as unknown as HTMLElement, {
				immediateUnlock: true,
			});

			// Verify un-deadlocked Escape when #nav-menu-panel is coordinated top modal above .mj-search-overlay:
			// Simulate coordinator bridge acquiring on open via setClickOutsideToClose observer callback
			const obsCbs: Array<() => void> = [];
			g.MutationObserver = class {
				constructor(cb: () => void) {
					obsCbs.push(cb);
				}
				observe() {}
				disconnect() {}
			};
			const freshNav = makeEl("nav-menu-panel-2", ["float-panel-closed"]);
			freshNav.setAttribute("data-floating-panel", "");
			freshNav.setAttribute("data-floating-panel-modal-drawer", "true");
			freshNav.inert = true;
			elementsById.set("nav-menu-panel-2", freshNav);
			(
				g.document as { querySelectorAll: (s: string) => FakeEl[] }
			).querySelectorAll = (sel: string) =>
				sel === "[data-floating-panel]" ? [freshNav, displaySetting] : [];
			setClickOutsideToClose("nav-menu-panel-2", ["nav-menu-switch"]);
			initializeFloatingPanels(g.document as unknown as ParentNode);
			freshNav.classList.remove("float-panel-closed");
			obsCbs[0]?.();

			assert.equal(
				searchOverlay.inert,
				true,
				"INT-P1-01: outer .mj-search-overlay is inert while top-of-stack floating drawer is open",
			);

			let escPrevented = false;
			for (const fn of listeners.get("keydown") ?? []) {
				fn({
					key: "Escape",
					defaultPrevented: false,
					isComposing: false,
					target: freshNav,
					preventDefault: () => {
						escPrevented = true;
					},
				});
			}
			assert.equal(
				escPrevented,
				true,
				"INT-P1-01: top-of-stack drawer MUST handle Escape instead of deadlocking on lower .mj-search-overlay",
			);
			assert.equal(
				freshNav.classList.contains("float-panel-closed"),
				true,
				"INT-P1-01: Escape closes top-of-stack drawer cleanly",
			);
			assert.equal(
				searchOverlay.inert,
				false,
				"After top drawer closes, lower .mj-search-overlay becomes interactive again",
			);

			// 3. INT-P2-01: When non-modal #display-setting is open while a site modal is active (e.g. MacaronNavbar drawer), Escape MUST yield to the modal
			searchHandle.release();
			const macaronDrawerEl = makeEl("mj-drawer-backdrop");
			const drawerHandle = coord.acquireHandle(
				"macaron-drawer",
				"site-overlay",
				macaronDrawerEl as unknown as HTMLElement,
			);
			displaySetting.classList.remove("float-panel-closed");
			let nonModalEscPrevented = false;
			for (const fn of listeners.get("keydown") ?? []) {
				fn({
					key: "Escape",
					defaultPrevented: false,
					isComposing: false,
					target: displaySetting,
					preventDefault: () => {
						nonModalEscPrevented = true;
					},
				});
			}
			assert.equal(
				nonModalEscPrevented,
				false,
				"INT-P2-01: non-modal floating panel must yield Escape when any site modal (incl. MacaronNavbar drawer) is active",
			);
			assert.equal(
				displaySetting.classList.contains("float-panel-closed"),
				false,
			);
			drawerHandle.release();
			registerFloatingPanelModalBridge(null);

			// 4. Verify SiteOverlayHost INT-P2-01 & Waline.astro INT-P2-03 static guards
			const overlayHostSrc = stripComments(
				readRepoFile("src/components/layout/SiteOverlayHost.svelte"),
			);
			assert.match(
				overlayHostSrc,
				/hasActiveBlockingModal\(document\)\s*\|\|\s*getSiteChromeInertCount\(\)\s*>\s*0\s*\|\|\s*siteOverlayState\.searchOpen/,
				"INT-P2-01: SiteOverlayHost Escape guard must yield when getSiteChromeInertCount() > 0",
			);
			const walineSrc = readRepoFile("src/components/comment/Waline.astro");
			assert.equal(
				walineSrc.includes(
					'(u.searchParams.get("token") || "").trim() === urlToken',
				) &&
					walineSrc.includes(
						'(cleanUrl.searchParams.get("token") || "").trim() === urlToken',
					),
				true,
				"INT-P2-03: Waline.astro must trim URL token before equality comparison when stripping ?token=",
			);

			// 5. R05 2C / E-7: Pre-existing inert=true on a background root MUST NOT be cleared when modals open & release
			const preInertRoot = makeEl("content-panel");
			preInertRoot.inert = true;
			const normalRoot = makeEl("theme-chrome-top");
			normalRoot.inert = false;
			elementsById.set("content-panel", preInertRoot);
			elementsById.set("theme-chrome-top", normalRoot);
			const hModal1 = coord.acquireHandle(
				"site-search",
				"site-overlay",
				searchOverlay as unknown as HTMLElement,
			);
			const hModal2 = coord.acquireHandle(
				"chat-modal",
				"workspace-modal",
				makeEl("chat-modal-backdrop") as unknown as HTMLElement,
			);
			assert.equal(preInertRoot.inert, true);
			assert.equal(normalRoot.inert, true);
			// Release out of order: lower first, then top
			hModal1.release();
			assert.equal(preInertRoot.inert, true);
			assert.equal(normalRoot.inert, true);
			hModal2.release();
			assert.equal(
				preInertRoot.inert,
				true,
				"R05 2C: syncModalIsolationToDom must preserve pre-existing external inert=true on background root",
			);
			assert.equal(
				normalRoot.inert,
				false,
				"syncModalIsolationToDom must restore normal background root that it isolated itself",
			);
			await Promise.resolve();
		} finally {
			registerFloatingPanelModalBridge(null);
			g.window = origWindow;
			g.document = origDoc;
			g.MutationObserver = origMO;
			g.HTMLElement = origHTMLElement;
			g.Node = origNode;
			g.CustomEvent = origCustomEvent;
		}
	});
});
