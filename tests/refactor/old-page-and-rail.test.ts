import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
	MACARON_FEED_PAGE_SIZE,
	mapClassicRoutePageToCustomPage,
	resolveClassicPageSize,
} from "../../src/components/home-themes/macaron/feedPagination";
import {
	BOTTOM_STICKY_GAP,
	computeStickyRailTop,
	DEFAULT_NAV_HEIGHT,
	resolveMeasuredNavHeight,
	stickyBottomRail,
	TOP_STICKY_GAP,
} from "../../src/components/home-themes/macaron/stickyBottomRail";
import {
	buildHomeFeedFilterSig,
	captureVisibleHomePostAnchor,
	clampAnchorViewportOffset,
	createHomeFeedStateStore,
	findPageIndexForPostId,
	type HomeFeedStateSnapshot,
	type PendingThemeSwitchAnchor,
} from "../../src/core/homeFeedState";
import {
	type FamilyPack,
	PUBLIC_FAMILY_PACKS,
	PUBLIC_THEME_PACKS,
	type ThemePack,
	validateThemeAssemblyIntegrity,
} from "../../src/themes/assembly";
import type {
	ThemeDeclaration,
	ThemeFamilyDefinition,
	ThemeSkinId,
} from "../../src/themes/contracts";
import { FIREFLY_FAMILY } from "../../src/themes/families/firefly/family";
import { MACARON_FAMILY } from "../../src/themes/families/macaron/family";
import { PUBLIC_THEME_DECLARATIONS } from "../../src/themes/registry";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
	return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function extractBraceBlock(src: string, anchor: string): string {
	const start = src.indexOf(anchor);
	assert.ok(start >= 0, `Expected anchor not found: ${anchor}`);
	let searchFrom = start + anchor.length;
	if (anchor.endsWith("(")) {
		let parenDepth = 1;
		while (searchFrom < src.length && parenDepth > 0) {
			if (src[searchFrom] === "(") parenDepth += 1;
			else if (src[searchFrom] === ")") parenDepth -= 1;
			searchFrom += 1;
		}
	}
	const openIdx = src.indexOf("{", searchFrom);
	assert.ok(openIdx >= 0, `Expected opening brace after anchor: ${anchor}`);
	let depth = 0;
	for (let i = openIdx; i < src.length; i++) {
		const ch = src[i];
		if (ch === "{") depth += 1;
		else if (ch === "}") {
			depth -= 1;
			if (depth === 0) {
				return src.slice(start, i + 1);
			}
		}
	}
	assert.fail(`Unbalanced braces for anchor: ${anchor}`);
}

describe("Batch C2A-2: Old-Page Survival & Swup Race Guards", () => {
	it("guards Waline.astro: visit:start only cancels idle preload, cleanup runs at content:replace priority -100 without scanning new #waline DOM", () => {
		const src = readRepoFile("src/components/comment/Waline.astro");

		const onVisitStartBlock = extractBraceBlock(
			src,
			"const onVisitStart = () =>",
		);
		assert.equal(
			onVisitStartBlock.includes("cancelIdlePreload()"),
			true,
			"onVisitStart must cancel idle preload",
		);
		assert.equal(
			onVisitStartBlock.includes("cleanupInstance"),
			false,
			"onVisitStart must not destroy Waline instance while old page is visible",
		);
		assert.equal(
			onVisitStartBlock.includes("cleanupActiveScroll"),
			false,
			"onVisitStart must not abort active scroll highlight on visit:start",
		);
		assert.equal(
			onVisitStartBlock.includes("cleanupTargetPolling"),
			false,
			"onVisitStart must not stop target polling on visit:start",
		);

		assert.equal(
			/window\.swup\.hooks\.on\(\s*"content:replace",\s*onContentReplace,\s*\{\s*priority:\s*-100,?\s*\}\s*\)/.test(
				src,
			),
			true,
			"Waline.astro must register content:replace cleanup with { priority: -100 } before @swup/scripts-plugin",
		);
		assert.equal(
			src.includes('document.addEventListener("swup:enable"'),
			true,
			"Waline.astro must retain swup:enable delayed registration",
		);

		const onContentReplaceBlock = extractBraceBlock(
			src,
			"const onContentReplace = () =>",
		);
		assert.equal(
			onContentReplaceBlock.includes("nextWalineLoadGen()") &&
				onContentReplaceBlock.includes("refreshDebounceTimer") &&
				onContentReplaceBlock.includes("cancelIdlePreload()") &&
				onContentReplaceBlock.includes("cleanupActiveScroll()") &&
				onContentReplaceBlock.includes("cleanupTargetPolling()") &&
				onContentReplaceBlock.includes("cleanupInstance()"),
			true,
			"onContentReplace must bump generation, clear debounce timer, and clean up old Waline resources",
		);

		assert.equal(
			src.includes("window.__walineObservedEl = el;"),
			true,
			"initWaline must record observed element on window.__walineObservedEl",
		);

		const cleanupInstanceBlock = extractBraceBlock(
			src,
			"function cleanupInstance()",
		);
		assert.equal(
			cleanupInstanceBlock.includes('document.getElementById("waline")'),
			false,
			"cleanupInstance must never query new page #waline DOM",
		);
		assert.equal(
			cleanupInstanceBlock.includes("window.__walineObservedEl") &&
				cleanupInstanceBlock.includes("__fancyboxObserverInstalled") &&
				cleanupInstanceBlock.includes("walineInitRetryTimer"),
			true,
			"cleanupInstance must clear tracked __walineObservedEl flag and pending walineInitRetryTimer",
		);

		const triggerBody = extractBraceBlock(
			src,
			"async function triggerLoadAndInit(",
		);
		assert.equal(
			triggerBody.includes("startGen") &&
				triggerBody.includes("startPath = getCurrentPath()"),
			true,
			"triggerLoadAndInit must capture startGen and startPath at entry",
		);
		const afterTokenIdx = triggerBody.indexOf("await consumeUrlWalineToken()");
		const afterLoadIdx = triggerBody.indexOf("await loadWalineResources()");
		const initCallIdx = triggerBody.indexOf("initWaline(");
		assert.ok(
			afterTokenIdx > 0 &&
				afterLoadIdx > afterTokenIdx &&
				initCallIdx > afterLoadIdx,
			"triggerLoadAndInit must await token consumption, resource load, then initWaline",
		);
		assert.equal(
			triggerBody.includes("skipHashScroll = false") &&
				triggerBody.includes("initWaline(shouldSkipHashScroll)"),
			true,
			"triggerLoadAndInit must forward skipHashScroll into initWaline",
		);
		assert.equal(
			triggerBody
				.slice(afterTokenIdx, afterLoadIdx)
				.includes(
					"startGen !== syncWalineLoadGen() || getCurrentPath() !== startPath",
				),
			true,
			"triggerLoadAndInit must guard generation & path after await consumeUrlWalineToken()",
		);
		assert.equal(
			triggerBody
				.slice(afterLoadIdx, initCallIdx)
				.includes(
					"startGen !== syncWalineLoadGen() || getCurrentPath() !== startPath",
				),
			true,
			"triggerLoadAndInit must guard generation & path after await loadWalineResources()",
		);

		// P2-1 regression guard: rollback re-arm must ONLY schedule safe idle/scroll preload,
		// never reading speculative window.location.hash / ?token or polluting sessionStorage["waline-target-comment"]
		const rollbackBlock = extractBraceBlock(
			src,
			'window.addEventListener("lengxi:swup-visit-rollback", () =>',
		);
		assert.equal(
			rollbackBlock.includes("scheduleIdlePreloadOnly"),
			true,
			"lengxi:swup-visit-rollback must use scheduleIdlePreloadOnly",
		);
		assert.equal(
			rollbackBlock.includes("setupViewportLazyLoad") ||
				rollbackBlock.includes("setupSmartCommentLoad"),
			false,
			"lengxi:swup-visit-rollback must not invoke setupSmartCommentLoad/setupViewportLazyLoad directly",
		);

		const idlePreloadBlock = extractBraceBlock(
			src,
			"function scheduleIdlePreloadOnly(",
		);
		for (const forbiddenInRollbackPreload of [
			"window.location.hash",
			"getWalineTokenFromUrl",
			"hasTargetAnchor",
			"getTargetCommentId",
			"waline-target-comment",
		]) {
			assert.equal(
				idlePreloadBlock.includes(forbiddenInRollbackPreload),
				false,
				`scheduleIdlePreloadOnly must not touch speculative ${forbiddenInRollbackPreload}`,
			);
		}

		const setupLoadBlock = extractBraceBlock(
			src,
			"function setupSmartCommentLoad(",
		);
		assert.equal(
			setupLoadBlock.includes("options.ignoreUrlAnchor") &&
				setupLoadBlock.includes("scheduleIdlePreloadOnly(true)"),
			true,
			"setupSmartCommentLoad must support options.ignoreUrlAnchor delegating to scheduleIdlePreloadOnly(true)",
		);

		assert.equal(
			idlePreloadBlock.includes(
				"triggerLoadAndInit(false, skipSpeculativeUrl, skipSpeculativeUrl)",
			),
			true,
			"scheduleIdlePreloadOnly must propagate rollback mode to both skipUrlToken and skipHashScroll",
		);

		const initWalineBlock = extractBraceBlock(src, "function initWaline(");
		const guardedHashScrollCount =
			initWalineBlock.match(
				/if\s*\(\s*!shouldSkipHashScroll\s*\)\s*\{\s*scrollToHashTarget\(\);\s*\}/g,
			)?.length ?? 0;
		const totalHashScrollCount =
			initWalineBlock.match(/scrollToHashTarget\(/g)?.length ?? 0;
		assert.equal(
			initWalineBlock.includes("skipHashScroll = false") &&
				initWalineBlock.includes("initWaline(shouldSkipHashScroll)") &&
				guardedHashScrollCount === 2 &&
				totalHashScrollCount === 2,
			true,
			`initWaline must forward skipHashScroll on retry and guard both scrollToHashTarget() calls (guarded=${guardedHashScrollCount}, total=${totalHashScrollCount})`,
		);
	});

	it("guards FancyboxManager.astro: no swup:visit:start cleanup, trackedSvgEls only, priority -100, and setupGen across every await", () => {
		const src = readRepoFile("src/components/features/FancyboxManager.astro");

		assert.equal(
			src.includes("swup:visit:start"),
			false,
			"FancyboxManager.astro must not clean up on swup:visit:start while old page is visible",
		);
		assert.equal(
			src.includes(
				'document.querySelectorAll<HTMLElement>("[data-svg-fixed]")',
			) || src.includes('querySelectorAll("[data-svg-fixed]")'),
			false,
			"FancyboxManager.astro must not scan global [data-svg-fixed] across new page DOM",
		);
		assert.equal(
			src.includes("const trackedSvgEls = new Set<HTMLElement>();"),
			true,
			"FancyboxManager.astro must maintain trackedSvgEls Set",
		);
		assert.equal(
			/window\.swup\.hooks\.on\(\s*"content:replace",\s*onSwupContentReplace,\s*\{\s*priority:\s*-100,?\s*\}\s*\)/.test(
				src,
			),
			true,
			"FancyboxManager.astro must register content:replace cleanup at priority -100",
		);

		const cleanupBlock = extractBraceBlock(src, "function cleanupFancybox()");
		assert.equal(
			cleanupBlock.includes("setupGen += 1") &&
				cleanupBlock.includes("cancelAnimationFrame(setupRafId)") &&
				cleanupBlock.includes("for (const el of trackedSvgEls)") &&
				cleanupBlock.includes("trackedSvgEls.clear()") &&
				cleanupBlock.includes("revokeAllSvgBlobUrls()"),
			true,
			"cleanupFancybox must bump setupGen, cancel setupRafId, clean trackedSvgEls only, and revoke blob URLs",
		);

		const setupBody = extractBraceBlock(src, "async function setup()");
		assert.equal(
			setupBody.includes("const myGen = ++setupGen;"),
			true,
			"setup must capture incremented setupGen",
		);
		const genGuardCount =
			setupBody.match(/if\s*\(\s*myGen\s*!==\s*setupGen\s*\)\s*return;/g)
				?.length ?? 0;
		assert.equal(
			genGuardCount >= 3,
			true,
			`setup must verify myGen !== setupGen after all 3 awaits (found ${genGuardCount})`,
		);

		const preprocessBody = extractBraceBlock(
			src,
			"async function preprocessSvgImages(myGen: number)",
		);
		assert.equal(
			preprocessBody.includes("myGen !== setupGen || !img.isConnected") &&
				preprocessBody.includes("trackedSvgEls.add(img)") &&
				preprocessBody.includes("myGen !== setupGen || !el.isConnected") &&
				preprocessBody.includes("trackedSvgEls.add(el)"),
			true,
			"preprocessSvgImages must check generation & isConnected before mutating DOM and adding to trackedSvgEls",
		);
	});

	it("guards CategoryBar.astro: keeps visit:start optimistic highlight and rolls back active pill via SWUP_VISIT_ROLLBACK_EVENT + getCommittedPathname", () => {
		const src = readRepoFile("src/components/layout/CategoryBar.astro");

		assert.equal(
			src.includes(
				'import { getCommittedPathname } from "@/core/selectionStore";',
			),
			true,
			"CategoryBar.astro must import getCommittedPathname from @/core/selectionStore",
		);
		assert.equal(
			src.includes(
				'import { SWUP_VISIT_ROLLBACK_EVENT } from "@/core/swupVisitGuard";',
			),
			true,
			"CategoryBar.astro must import SWUP_VISIT_ROLLBACK_EVENT from @/core/swupVisitGuard",
		);

		const initBlock = extractBraceBlock(src, "if (!window.__categoryBarInit)");
		assert.equal(
			initBlock.includes("window.addEventListener(SWUP_VISIT_ROLLBACK_EVENT"),
			true,
			"CategoryBar.astro must listen to SWUP_VISIT_ROLLBACK_EVENT inside __categoryBarInit",
		);

		// P1-2 regression guards: categorySyncRafId + cancelPendingCategorySync across content:replace, click, visit:start, rollback
		const cancelSyncBlock = extractBraceBlock(
			src,
			"function cancelPendingCategorySync()",
		);
		assert.equal(
			cancelSyncBlock.includes(
				"window.cancelAnimationFrame(categorySyncRafId)",
			) &&
				cancelSyncBlock.includes(
					"window.clearTimeout(delayedCategoryBarScrollTimer)",
				),
			true,
			"cancelPendingCategorySync must cancel both categorySyncRafId and delayedCategoryBarScrollTimer",
		);

		const contentReplaceListenerBlock = extractBraceBlock(
			src,
			'document.addEventListener("swup:content:replace", () =>',
		);
		assert.equal(
			contentReplaceListenerBlock.includes("cancelPendingCategorySync()") &&
				contentReplaceListenerBlock.includes(
					"categorySyncRafId = window.requestAnimationFrame(",
				),
			true,
			"swup:content:replace must cancel prior sync rAF and track new categorySyncRafId",
		);

		const interactionsBlock = extractBraceBlock(
			src,
			"function initCategoryBarInteractions()",
		);
		assert.equal(
			interactionsBlock.includes("cancelPendingCategorySync()"),
			true,
			"pill click optimistic update must cancel pending categorySyncRafId",
		);

		const rollbackListenerBlock = extractBraceBlock(
			src,
			"window.addEventListener(SWUP_VISIT_ROLLBACK_EVENT, () =>",
		);
		assert.equal(
			rollbackListenerBlock.includes("cancelPendingCategorySync()") &&
				rollbackListenerBlock.includes("resolveCommittedCategoryUrl(true)") &&
				rollbackListenerBlock.includes("updateCategoryBar(committedUrl,"),
			true,
			"SWUP_VISIT_ROLLBACK_EVENT must cancel pending sync and restore via resolveCommittedCategoryUrl(true)",
		);
		assert.equal(
			rollbackListenerBlock.includes("setActiveCategory("),
			false,
			"SWUP_VISIT_ROLLBACK_EVENT should not redundantly invoke setActiveCategory before updateCategoryBar",
		);

		const earlyUpdateBlock = extractBraceBlock(
			src,
			"function setupSwupEarlyUpdate()",
		);
		assert.equal(
			earlyUpdateBlock.includes("if (!visit?.to?.url) return;") &&
				earlyUpdateBlock.includes("cancelPendingCategorySync()") &&
				earlyUpdateBlock.includes("setActiveCategory(bar, targetUrl)"),
			true,
			"visit:start optimistic highlight must remain intact with visit?.to?.url guard and cancelPendingCategorySync()",
		);

		const resolveCommittedBlock = extractBraceBlock(
			src,
			"function resolveCommittedCategoryUrl(",
		);
		assert.equal(
			resolveCommittedBlock.includes("getCommittedPathname()") &&
				resolveCommittedBlock.includes("lastCommittedCategoryUrl") &&
				resolveCommittedBlock.includes("preferLastCommitted"),
			true,
			"resolveCommittedCategoryUrl must combine getCommittedPathname() with lastCommittedCategoryUrl / preferLastCommitted",
		);

		const updateBarBlock = extractBraceBlock(
			src,
			"function updateCategoryBar(",
		);
		assert.equal(
			updateBarBlock.includes("resolveCommittedCategoryUrl()") &&
				updateBarBlock.includes("lastCommittedCategoryUrl = new URL("),
			true,
			"updateCategoryBar must resolve URL through resolveCommittedCategoryUrl() and update lastCommittedCategoryUrl",
		);
	});
});

describe("Batch C2A-2: Capacity-Aware Feed Pagination (P0-09)", () => {
	it("resolves classic page size cleanly with safe fallback", () => {
		assert.equal(MACARON_FEED_PAGE_SIZE, 6);
		assert.equal(resolveClassicPageSize(10), 10);
		assert.equal(resolveClassicPageSize(10.9), 10);
		assert.equal(resolveClassicPageSize(undefined, 8), 8);
		assert.equal(resolveClassicPageSize(0, 8), 8);
		assert.equal(resolveClassicPageSize(-4, 8), 8);
		assert.equal(resolveClassicPageSize(Number.NaN, 12), 12);
	});

	it("maps classic 10/page routes onto Macaron 6/page accurately by first-post index", () => {
		// 30 posts total -> 5 Macaron pages (0..5, 6..11, 12..17, 18..23, 24..29)
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 1,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 30,
			}),
			1,
		);
		// Classic /2/ starts at index 10 -> falls inside Macaron page 2 (indices 6..11)
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 2,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 30,
			}),
			2,
		);
		// Classic /3/ starts at index 20 -> falls inside Macaron page 4 (indices 18..23), NOT naive page 3 (12..17)
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 3,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 30,
			}),
			4,
		);
		// Out-of-range route page clamps cleanly to maxPages (5)
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 9,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 30,
			}),
			5,
		);
		// Empty post list always returns page 1
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 3,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 0,
			}),
			1,
		);
		// Non-positive route pages return 1
		assert.equal(
			mapClassicRoutePageToCustomPage({
				classicRoutePage: 0,
				classicPageSize: 10,
				customPageSize: 6,
				totalPosts: 30,
			}),
			1,
		);
	});

	it("wires capacity-aware pagination into MacaronCenterFeed.svelte using siteConfig.pagination.postsPerPage without auto-mutating browser URL", () => {
		const src = readRepoFile(
			"src/components/home-themes/macaron/MacaronCenterFeed.svelte",
		);
		assert.equal(
			src.includes('import { siteConfig } from "@/config";') &&
				src.includes("siteConfig.pagination?.postsPerPage"),
			true,
			"MacaronCenterFeed.svelte must read classic page size from siteConfig.pagination?.postsPerPage",
		);
		assert.equal(
			src.includes("mapClassicRoutePageToCustomPage") &&
				src.includes("resolveClassicPageSize"),
			true,
			"MacaronCenterFeed.svelte must consume feedPagination helpers",
		);
		assert.equal(
			src.includes("peekPendingThemeSwitchAnchor") &&
				src.includes("consumePendingThemeSwitchAnchor"),
			true,
			"MacaronCenterFeed.svelte must hand off via one-shot PendingThemeSwitchAnchor instead of stale feed.anchorPostId",
		);
		assert.equal(
			src.includes("if (feed.anchorPostId)"),
			false,
			"MacaronCenterFeed.svelte must not let stale feed.anchorPostId hijack explicit route pagination",
		);
		for (const forbiddenUrlMutation of [
			"history.pushState",
			"history.replaceState",
			"swup.navigate",
			"location.assign",
			"location.replace",
		]) {
			assert.equal(
				src.includes(forbiddenUrlMutation),
				false,
				`MacaronCenterFeed.svelte must never auto-mutate URL via ${forbiddenUrlMutation}`,
			);
		}
	});
});

describe("Batch C2A-2: Sticky Bottom Rail Zero-Topbar Distinction", () => {
	it("treats navH === 0 as topbarless (18px top gap) instead of falling back to 66px, while unknown/invalid navH falls back to 66px", () => {
		// Short rail with navH === 0 -> exact TOP_STICKY_GAP (18), NOT 66 + 18 = 84
		assert.equal(computeStickyRailTop(400, 0, 900), TOP_STICKY_GAP);
		assert.equal(computeStickyRailTop(400, 0, 900), 18);

		// Boundary rail that fits without topbar (850 + 0 + 18 + 20 = 888 <= 900)
		assert.equal(computeStickyRailTop(850, 0, 900), 18);
		// Same rail with default 66px topbar overflows (850 + 66 + 18 + 20 = 954 > 900) -> bottom-sticks at 30
		assert.equal(
			computeStickyRailTop(850, 66, 900),
			900 - 850 - BOTTOM_STICKY_GAP,
		);

		// Tall rail with navH === 0 -> negative bottom-sticky offset
		assert.equal(
			computeStickyRailTop(1200, 0, 900),
			900 - 1200 - BOTTOM_STICKY_GAP,
		);

		// Unknown / invalid navH falls back to DEFAULT_NAV_HEIGHT (66)
		const expectedDefaultTop = DEFAULT_NAV_HEIGHT + TOP_STICKY_GAP;
		assert.equal(computeStickyRailTop(400, undefined, 900), expectedDefaultTop);
		assert.equal(computeStickyRailTop(400, null, 900), expectedDefaultTop);
		assert.equal(computeStickyRailTop(400, -1, 900), expectedDefaultTop);
		assert.equal(
			computeStickyRailTop(400, Number.NaN, 900),
			expectedDefaultTop,
		);
		assert.equal(
			computeStickyRailTop(400, Number.POSITIVE_INFINITY, 900),
			expectedDefaultTop,
		);

		// Measured positive navH for both short and tall rails
		assert.equal(computeStickyRailTop(400, 72, 900), 72 + TOP_STICKY_GAP);
		assert.equal(
			computeStickyRailTop(1100, 72, 900),
			900 - 1100 - BOTTOM_STICKY_GAP,
		);
	});

	it("resolves measured nav height cleanly across hidden, missing, measured, and pre-layout states", () => {
		const prevGetComputedStyle = globalThis.getComputedStyle;
		try {
			const visibleNavEl = {
				offsetHeight: 64,
				getBoundingClientRect: () => ({ height: 68 }),
			} as unknown as HTMLElement;
			const offsetOnlyNavEl = {
				offsetHeight: 60,
				getBoundingClientRect: () => ({ height: 0 }),
			} as unknown as HTMLElement;
			const preLayoutNavEl = {
				offsetHeight: 0,
				getBoundingClientRect: () => ({ height: 0 }),
			} as unknown as HTMLElement;
			const hiddenNavEl = {
				offsetHeight: 0,
				getBoundingClientRect: () => ({ height: 0 }),
			} as unknown as HTMLElement;

			const topbarOffRoot = {
				getAttribute: (name: string) =>
					name === "data-region-topbar" ? "off" : null,
			} as unknown as HTMLElement;
			const topbarOnRoot = {
				getAttribute: (name: string) =>
					name === "data-region-topbar" ? "on" : null,
			} as unknown as HTMLElement;

			globalThis.getComputedStyle = ((el: Element) =>
				({
					display: el === hiddenNavEl ? "none" : "flex",
				}) as CSSStyleDeclaration) as typeof getComputedStyle;

			assert.equal(resolveMeasuredNavHeight(visibleNavEl, topbarOffRoot), 0);
			assert.equal(resolveMeasuredNavHeight(null, topbarOnRoot), 0);
			assert.equal(resolveMeasuredNavHeight(hiddenNavEl, topbarOnRoot), 0);
			assert.equal(resolveMeasuredNavHeight(visibleNavEl, topbarOnRoot), 68);
			assert.equal(resolveMeasuredNavHeight(offsetOnlyNavEl, topbarOnRoot), 60);
			assert.equal(
				resolveMeasuredNavHeight(preLayoutNavEl, topbarOnRoot),
				DEFAULT_NAV_HEIGHT,
			);
		} finally {
			globalThis.getComputedStyle = prevGetComputedStyle;
		}
	});

	it("repairs externally overwritten --mj-rail-sticky-top inline value even when nextTop matches lastAppliedTop (P1-1) and keeps swup-scroll-transition consuming resolveMeasuredNavHeight", () => {
		const prevWin = (globalThis as { window?: unknown }).window;
		const prevDoc = (globalThis as { document?: unknown }).document;
		const prevRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
		const prevMO = (globalThis as { MutationObserver?: unknown })
			.MutationObserver;
		try {
			const winListeners = new Map<string, Set<() => void>>();
			const docListeners = new Map<string, Set<() => void>>();
			const rafQueue = new Map<number, () => void>();
			let nextRafId = 1;

			(globalThis as { ResizeObserver?: unknown }).ResizeObserver = undefined;
			(globalThis as { MutationObserver?: unknown }).MutationObserver =
				undefined;
			(globalThis as { window?: unknown }).window = {
				innerHeight: 900,
				requestAnimationFrame: (cb: () => void) => {
					const id = nextRafId++;
					rafQueue.set(id, cb);
					return id;
				},
				cancelAnimationFrame: (id: number) => {
					rafQueue.delete(id);
				},
				addEventListener: (type: string, fn: () => void) => {
					if (!winListeners.has(type)) winListeners.set(type, new Set());
					winListeners.get(type)?.add(fn);
				},
				removeEventListener: (type: string, fn: () => void) => {
					winListeners.get(type)?.delete(fn);
				},
			};
			(globalThis as { document?: unknown }).document = {
				documentElement: {
					getAttribute: (name: string) =>
						name === "data-region-topbar" ? "off" : null,
				},
				getElementById: () => null,
				addEventListener: (type: string, fn: () => void) => {
					if (!docListeners.has(type)) docListeners.set(type, new Set());
					docListeners.get(type)?.add(fn);
				},
				removeEventListener: (type: string, fn: () => void) => {
					docListeners.get(type)?.delete(fn);
				},
			};

			const inlineStyle = new Map<string, string>();
			const mockRail = {
				offsetHeight: 400,
				getBoundingClientRect: () => ({ height: 400 }),
				style: {
					getPropertyValue: (prop: string) => inlineStyle.get(prop) ?? "",
					setProperty: (prop: string, val: string) => {
						inlineStyle.set(prop, val);
					},
					removeProperty: (prop: string) => {
						inlineStyle.delete(prop);
					},
				},
			} as unknown as HTMLElement;

			const action = stickyBottomRail(mockRail);
			assert.equal(inlineStyle.get("--mj-rail-sticky-top"), "18px");

			// Simulate swup-scroll-transition or another caller writing a temporary inline value
			inlineStyle.set("--mj-rail-sticky-top", "-240px");

			// Trigger remeasure with identical geometry (nextTop is still "18px" === lastAppliedTop)
			for (const listener of docListeners.get("swup:content:replace") ?? []) {
				listener();
			}
			for (const cb of Array.from(rafQueue.values())) {
				rafQueue.clear();
				cb();
			}
			assert.equal(
				inlineStyle.get("--mj-rail-sticky-top"),
				"18px",
				"stickyBottomRail must detect DOM inline style drift and repair --mj-rail-sticky-top",
			);

			action.destroy();
			assert.equal(inlineStyle.has("--mj-rail-sticky-top"), false);
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
			if (prevDoc === undefined) {
				delete (globalThis as { document?: unknown }).document;
			} else {
				(globalThis as { document?: unknown }).document = prevDoc;
			}
			if (prevRO === undefined) {
				delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
			} else {
				(globalThis as { ResizeObserver?: unknown }).ResizeObserver = prevRO;
			}
			if (prevMO === undefined) {
				delete (globalThis as { MutationObserver?: unknown }).MutationObserver;
			} else {
				(globalThis as { MutationObserver?: unknown }).MutationObserver =
					prevMO;
			}
		}

		// Cross-module static guard: swup-scroll-transition.ts must consume resolveMeasuredNavHeight
		const scrollTransitionSrc = readRepoFile(
			"src/utils/swup-scroll-transition.ts",
		);
		assert.equal(
			scrollTransitionSrc.includes("resolveMeasuredNavHeight") &&
				scrollTransitionSrc.includes(
					"resolveMeasuredNavHeight(navEl, document.documentElement)",
				),
			true,
			"src/utils/swup-scroll-transition.ts must measure topbar height via resolveMeasuredNavHeight",
		);
	});
});

describe("Batch C2A-2: Theme Assembly Resource Reachability Validation", () => {
	const makeThemeDecl = (
		overrides: Partial<ThemeDeclaration> = {},
	): ThemeDeclaration => ({
		id: "sample-theme",
		family: "macaron",
		skin: "zakka-paper",
		name: "Sample Theme",
		shortName: "Sample",
		description: "Sample theme for validation tests",
		swatches: ["#ffffff", "#111111", "#222222", "#333333"],
		surfaceLight: "#ffffff",
		surfaceDark: "#111111",
		wallpapers: {
			defaultWallpaperId: "sakura-slope",
			wallpaperIds: ["sakura-slope"],
		},
		...overrides,
	});

	it("validates real PUBLIC_FAMILY_PACKS + PUBLIC_THEME_PACKS cleanly and cross-checks real CSS selectors on disk", () => {
		const res = validateThemeAssemblyIntegrity(
			PUBLIC_FAMILY_PACKS,
			PUBLIC_THEME_PACKS,
		);
		assert.equal(
			res.valid,
			true,
			`Unexpected assembly errors: ${res.errors.join("; ")}`,
		);
		assert.deepEqual(res.errors, []);

		// Non-tautological cross-check against real stylesheets on disk
		const macaronEntryCss = readRepoFile(
			"src/styles/home-themes/macaron-journal.css",
		);
		assert.equal(
			macaronEntryCss.includes("themes/styles/public-skins.css"),
			true,
			"macaron-journal.css must import src/themes/styles/public-skins.css",
		);

		const publicSkinsCssPath = path.join(
			ROOT,
			"src/themes/styles/public-skins.css",
		);
		const publicSkinsCss = fs.readFileSync(publicSkinsCssPath, "utf8");
		const importedCssChunks: string[] = [publicSkinsCss];
		const importRegex = /@import\s+["']([^"']+)["']\s*;/g;
		for (const match of publicSkinsCss.matchAll(importRegex)) {
			const relImport = match[1];
			const resolvedCssPath = path.resolve(
				path.dirname(publicSkinsCssPath),
				relImport,
			);
			assert.equal(
				fs.existsSync(resolvedCssPath),
				true,
				`Imported public skin stylesheet must exist on disk: ${relImport}`,
			);
			importedCssChunks.push(fs.readFileSync(resolvedCssPath, "utf8"));
		}

		const homeThemesCssDir = path.join(ROOT, "src/styles/home-themes");
		for (const entry of fs.readdirSync(homeThemesCssDir, {
			withFileTypes: true,
		})) {
			if (entry.isFile() && entry.name.endsWith(".css")) {
				importedCssChunks.push(
					fs.readFileSync(path.join(homeThemesCssDir, entry.name), "utf8"),
				);
			}
		}

		const combinedCss = importedCssChunks.join("\n");
		const familyById = new Map(
			PUBLIC_FAMILY_PACKS.map((pack) => [pack.definition.id, pack.definition]),
		);

		for (const decl of PUBLIC_THEME_DECLARATIONS) {
			if (!decl.skin) continue;
			const familyDef = familyById.get(decl.family);
			assert.ok(
				familyDef,
				`Public theme "${decl.id}" must map to a registered public family`,
			);
			const skinSelector = `[data-theme-skin="${decl.skin}"]`;
			if (familyDef.chromeHost === "persistent-slots") {
				assert.equal(
					combinedCss.includes(skinSelector),
					true,
					`Public theme "${decl.id}" skin "${decl.skin}" must have real CSS selector ${skinSelector} reachable from public-skins.css / src/styles/home-themes/`,
				);
			} else {
				const hasSkinSelector = combinedCss.includes(skinSelector);
				const isBaseFamilyStyle =
					decl.skin === decl.family &&
					fs.existsSync(path.join(ROOT, "src/styles/main.css"));
				assert.equal(
					hasSkinSelector || isBaseFamilyStyle,
					true,
					`Astro-static theme "${decl.id}" must either expose ${skinSelector} or match its base family stylesheet`,
				);
			}
		}
	});

	it("detects missing homeFeedLoader (persistent-slots and astro-static), mismatched resolved.family, dangling family, broken skinId, mismatched legacyVariantAttr, and duplicate IDs", () => {
		const customPersistentFamily: ThemeFamilyDefinition = {
			...MACARON_FAMILY,
			id: "broken-persistent",
			chromeHost: "persistent-slots",
			hasCustomHomeFeed: true,
			resolvePresentation: (page) => ({
				family: "broken-persistent",
				chromeHost: "persistent-slots",
				hasCustomHomeFeed: true,
				effectiveLayout: page.layout,
				scrollOwner: page.scrollOwner,
				regions: { ...page.regions },
			}),
		};

		const customAstroStaticFeedFamily: ThemeFamilyDefinition = {
			...FIREFLY_FAMILY,
			id: "astro-custom-feed",
			chromeHost: "astro-static",
			hasCustomHomeFeed: true,
			resolvePresentation: (page) => ({
				family: "astro-custom-feed",
				chromeHost: "astro-static",
				hasCustomHomeFeed: true,
				effectiveLayout: page.layout,
				scrollOwner: page.scrollOwner,
				regions: { ...page.regions },
			}),
		};

		const copyPasteMismatchedFamily: ThemeFamilyDefinition = {
			...MACARON_FAMILY,
			id: "copied-family",
			chromeHost: "persistent-slots",
			hasCustomHomeFeed: false,
			resolvePresentation: (page) => ({
				family: "macaron", // forgot to update copied family field
				chromeHost: "persistent-slots",
				hasCustomHomeFeed: false,
				effectiveLayout: page.layout,
				scrollOwner: page.scrollOwner,
				regions: { ...page.regions },
			}),
		};

		const families: FamilyPack[] = [
			{ definition: FIREFLY_FAMILY },
			{ definition: customPersistentFamily }, // missing homeFeedLoader
			{ definition: customAstroStaticFeedFamily }, // astro-static + hasCustomHomeFeed: true missing homeFeedLoader
			{ definition: copyPasteMismatchedFamily }, // resolved.family !== definition.id
			{ definition: FIREFLY_FAMILY }, // duplicate family id
		];

		const themes: ThemePack[] = [
			{
				declaration: makeThemeDecl({
					id: "t-dangling-family",
					family: "ghost-family",
					skin: "zakka-paper",
				}),
				preloadedSkin: { skinId: "zakka-paper" },
			},
			{
				declaration: makeThemeDecl({
					id: "t-broken-skin",
					family: "firefly",
					skin: "firefly",
				}),
				preloadedSkin: { skinId: "wrong-skin" },
			},
			{
				declaration: makeThemeDecl({
					id: "t-missing-skin-source",
					family: "firefly",
					skin: "orphan-skin",
				}),
			},
			{
				declaration: makeThemeDecl({
					id: "t-mismatched-legacy",
					family: "firefly",
					skin: "firefly",
					legacyVariantAttr: "v01",
				}),
				preloadedSkin: {
					skinId: "firefly",
					legacyVariantAttr: "v99",
				},
			},
			{
				declaration: makeThemeDecl({
					id: "t-broken-skin", // duplicate theme id
					family: "firefly",
					skin: "firefly",
				}),
				preloadedSkin: { skinId: "firefly" },
			},
		];

		const res = validateThemeAssemblyIntegrity(families, themes);
		assert.equal(res.valid, false);
		assert.equal(
			res.errors.some(
				(e) =>
					e.includes('Family "broken-persistent"') &&
					e.includes("missing homeFeedLoader"),
			),
			true,
		);
		assert.equal(
			res.errors.some(
				(e) =>
					e.includes('Family "astro-custom-feed"') &&
					e.includes("missing homeFeedLoader"),
			),
			true,
		);
		assert.equal(
			res.errors.some(
				(e) =>
					e.includes('Family "copied-family"') &&
					e.includes('mismatched family "macaron"'),
			),
			true,
		);
		assert.equal(
			res.errors.some((e) => e.includes('Duplicate family id: "firefly"')),
			true,
		);
		assert.equal(
			res.errors.some((e) => e.includes('unknown family "ghost-family"')),
			true,
		);
		assert.equal(
			res.errors.some((e) => e.includes("does not match declaration.skin")),
			true,
		);
		assert.equal(
			res.errors.some((e) =>
				e.includes("neither matching preloadedSkin nor skinLoader"),
			),
			true,
		);
		assert.equal(
			res.errors.some((e) => e.includes("legacyVariantAttr")),
			true,
		);
		assert.equal(
			res.errors.some((e) => e.includes('Duplicate theme id: "t-broken-skin"')),
			true,
		);
	});

	it("allows shared skins across themes, skinLoader-only themes, and skinless declarations (such as skinless classic-firefly)", () => {
		const sharedPreloadedSkin = {
			skinId: "zakka-paper" as ThemeSkinId,
			legacyVariantAttr: "v01",
		};

		const skinlessFireflyDecl = makeThemeDecl({
			id: "classic-firefly-skinless",
			family: "firefly",
			skin: undefined as unknown as ThemeSkinId,
		});

		const themes: ThemePack[] = [
			{
				declaration: makeThemeDecl({
					id: "shared-skin-a",
					family: "macaron",
					skin: "zakka-paper",
					legacyVariantAttr: "v01",
				}),
				preloadedSkin: sharedPreloadedSkin,
			},
			{
				declaration: makeThemeDecl({
					id: "shared-skin-b",
					family: "macaron",
					skin: "zakka-paper",
					legacyVariantAttr: "v01",
				}),
				preloadedSkin: sharedPreloadedSkin,
			},
			{
				declaration: makeThemeDecl({
					id: "lazy-skin-theme",
					family: "macaron",
					skin: "matcha-cream",
				}),
				skinLoader: async () => ({ skinId: "matcha-cream" }),
			},
			{
				declaration: skinlessFireflyDecl,
			},
		];

		const res = validateThemeAssemblyIntegrity(PUBLIC_FAMILY_PACKS, themes);
		assert.equal(
			res.valid,
			true,
			`Unexpected errors: ${res.errors.join("; ")}`,
		);
		assert.deepEqual(res.errors, []);
	});
});

describe("Batch R2-2 (D5): Explicit Pagination Priority & One-Shot Theme-Switch Anchor", () => {
	function simulateMacaronRestore(params: {
		postIds: readonly string[];
		feed: HomeFeedStateSnapshot;
		pendingAnchor: PendingThemeSwitchAnchor | null;
		currentPageInstanceId: number;
		initRoutePage: number;
		classicPageSize: number;
		getFamilyPage: (family: string, fallback: number) => number;
	}): { page: number; matchedPendingAnchor: PendingThemeSwitchAnchor | null } {
		const {
			postIds,
			feed,
			pendingAnchor,
			currentPageInstanceId,
			initRoutePage,
			classicPageSize,
			getFamilyPage,
		} = params;
		const maxPages = Math.max(
			1,
			Math.ceil(postIds.length / MACARON_FEED_PAGE_SIZE),
		);
		const filterSig = buildHomeFeedFilterSig(
			feed.selectedCategory,
			feed.selectedTag,
			feed.sortBy,
		);

		if (
			pendingAnchor &&
			pendingAnchor.targetFamily === "macaron" &&
			pendingAnchor.pageInstanceId === currentPageInstanceId &&
			pendingAnchor.filterSig === filterSig
		) {
			const anchoredPage = findPageIndexForPostId(
				postIds,
				pendingAnchor.postId,
				MACARON_FEED_PAGE_SIZE,
			);
			if (anchoredPage !== null) {
				return {
					page: Math.max(1, Math.min(maxPages, anchoredPage)),
					matchedPendingAnchor: pendingAnchor,
				};
			}
		}

		const hasActiveFilterOrCustomSort = Boolean(
			feed.selectedCategory || feed.selectedTag || feed.sortBy !== "latest",
		);
		if (hasActiveFilterOrCustomSort) {
			const storedPage = getFamilyPage("macaron", 1);
			const targetPage =
				storedPage > 1
					? storedPage
					: initRoutePage > 1
						? mapClassicRoutePageToCustomPage({
								classicRoutePage: initRoutePage,
								classicPageSize,
								customPageSize: MACARON_FEED_PAGE_SIZE,
								totalPosts: postIds.length,
							})
						: 1;
			return {
				page: Math.max(1, Math.min(maxPages, targetPage)),
				matchedPendingAnchor: null,
			};
		}

		if (initRoutePage > 1) {
			return {
				page: mapClassicRoutePageToCustomPage({
					classicRoutePage: initRoutePage,
					classicPageSize,
					customPageSize: MACARON_FEED_PAGE_SIZE,
					totalPosts: postIds.length,
				}),
				matchedPendingAnchor: null,
			};
		}

		return {
			page: Math.max(1, Math.min(maxPages, getFamilyPage("macaron", 1))),
			matchedPendingAnchor: null,
		};
	}

	it("fixes Codex R02 counterexample: 36 posts with stale anchorPostId='post-7' navigating directly to /3/ lands on page 4 (classic=10) and page 3 (classic=8), never hijacked to page 2", () => {
		const postIds = Array.from({ length: 36 }, (_, idx) => `post-${idx + 1}`);
		const store = createHomeFeedStateStore();
		// Stale browsing memory from earlier page-2 reading
		store.update({ anchorPostId: "post-7" });
		store.setFamilyPage("macaron", 2);

		// Confirm why R02 failed previously: post-7 sits on Macaron page 2 (indices 6..11)
		assert.equal(
			findPageIndexForPostId(postIds, "post-7", MACARON_FEED_PAGE_SIZE),
			2,
		);
		assert.equal(store.peekPendingSwitchAnchor(), null);

		const snap = store.getSnapshot();

		// Classic 10/page -> /3/ starts at index 20 (post-21) -> Macaron 6/page page 4 (indices 18..23)
		const resClassic10 = simulateMacaronRestore({
			postIds,
			feed: snap,
			pendingAnchor: store.peekPendingSwitchAnchor(),
			currentPageInstanceId: 3,
			initRoutePage: 3,
			classicPageSize: 10,
			getFamilyPage: (family, fallback) =>
				store.getFamilyPage(family, fallback),
		});
		assert.equal(resClassic10.page, 4);
		assert.equal(resClassic10.matchedPendingAnchor, null);

		// Classic 8/page -> /3/ starts at index 16 (post-17) -> Macaron 6/page page 3 (indices 12..17)
		const resClassic8 = simulateMacaronRestore({
			postIds,
			feed: snap,
			pendingAnchor: store.peekPendingSwitchAnchor(),
			currentPageInstanceId: 3,
			initRoutePage: 3,
			classicPageSize: 8,
			getFamilyPage: (family, fallback) =>
				store.getFamilyPage(family, fallback),
		});
		assert.equal(resClassic8.page, 3);
		assert.equal(resClassic8.matchedPendingAnchor, null);

		// On `/` (initRoutePage === 1), stale anchorPostId="post-21" (page 4) must NOT hijack familyPages.macaron=2
		store.update({ anchorPostId: "post-21" });
		const resRoot = simulateMacaronRestore({
			postIds,
			feed: store.getSnapshot(),
			pendingAnchor: store.peekPendingSwitchAnchor(),
			currentPageInstanceId: 4,
			initRoutePage: 1,
			classicPageSize: 10,
			getFamilyPage: (family, fallback) =>
				store.getFamilyPage(family, fallback),
		});
		assert.equal(resRoot.page, 2);
		assert.equal(resRoot.matchedPendingAnchor, null);

		// When a valid one-shot switch anchor IS set for post-7 on the current pageInstanceId, it hits once;
		// after consumption, subsequent /3/ navigation lands cleanly on page 4 (classic=10) / page 3 (classic=8).
		const filterSig = buildHomeFeedFilterSig(null, null, "latest");
		store.setPendingSwitchAnchor({
			postId: "post-7",
			relativeOffsetPx: 112,
			filterSig,
			targetFamily: "macaron",
			pageInstanceId: 5,
		});
		const switchHit = simulateMacaronRestore({
			postIds,
			feed: store.getSnapshot(),
			pendingAnchor: store.peekPendingSwitchAnchor(),
			currentPageInstanceId: 5,
			initRoutePage: 3,
			classicPageSize: 10,
			getFamilyPage: (family, fallback) =>
				store.getFamilyPage(family, fallback),
		});
		assert.equal(switchHit.page, 2);
		assert.equal(switchHit.matchedPendingAnchor?.postId, "post-7");
		const consumed = store.consumePendingSwitchAnchor({
			targetFamily: "macaron",
			pageInstanceId: 5,
			filterSig,
		});
		assert.equal(consumed?.postId, "post-7");
		assert.equal(store.peekPendingSwitchAnchor(), null);

		const afterConsume = simulateMacaronRestore({
			postIds,
			feed: store.getSnapshot(),
			pendingAnchor: store.peekPendingSwitchAnchor(),
			currentPageInstanceId: 5,
			initRoutePage: 3,
			classicPageSize: 10,
			getFamilyPage: (family, fallback) =>
				store.getFamilyPage(family, fallback),
		});
		assert.equal(afterConsume.page, 4);
		assert.equal(afterConsume.matchedPendingAnchor, null);
	});

	it("binds one-shot PendingThemeSwitchAnchor strictly to targetFamily, pageInstanceId, and filterSig and consumes at most once", () => {
		assert.equal(buildHomeFeedFilterSig(null, null, "latest"), "||latest");
		assert.equal(
			buildHomeFeedFilterSig("技术", "Astro", "words"),
			"技术|Astro|words",
		);
		assert.equal(
			buildHomeFeedFilterSig(undefined, undefined, undefined),
			"||latest",
		);

		const store = createHomeFeedStateStore();
		const expectedSig = buildHomeFeedFilterSig("随笔", null, "words");

		store.setPendingSwitchAnchor({
			postId: "  post-14  ",
			relativeOffsetPx: 148.6,
			filterSig: expectedSig,
			targetFamily: "macaron",
			pageInstanceId: 7,
		});

		// Peek is non-destructive and normalizes postId + relativeOffsetPx
		const peek1 = store.peekPendingSwitchAnchor();
		assert.deepEqual(peek1, {
			postId: "post-14",
			relativeOffsetPx: 149,
			filterSig: expectedSig,
			targetFamily: "macaron",
			pageInstanceId: 7,
		});
		assert.deepEqual(store.peekPendingSwitchAnchor(), peek1);

		// Mismatched targetFamily does not consume
		assert.equal(
			store.consumePendingSwitchAnchor({
				targetFamily: "firefly",
				pageInstanceId: 7,
				filterSig: expectedSig,
			}),
			null,
		);
		assert.ok(store.peekPendingSwitchAnchor());

		// Mismatched pageInstanceId does not consume
		assert.equal(
			store.consumePendingSwitchAnchor({
				targetFamily: "macaron",
				pageInstanceId: 8,
				filterSig: expectedSig,
			}),
			null,
		);
		assert.ok(store.peekPendingSwitchAnchor());

		// Mismatched filterSig does not consume
		assert.equal(
			store.consumePendingSwitchAnchor({
				targetFamily: "macaron",
				pageInstanceId: 7,
				filterSig: buildHomeFeedFilterSig("随笔", null, "latest"),
			}),
			null,
		);
		assert.ok(store.peekPendingSwitchAnchor());

		// Exact match hits and consumes once
		const consumed = store.consumePendingSwitchAnchor({
			targetFamily: "macaron",
			pageInstanceId: 7,
			filterSig: expectedSig,
		});
		assert.deepEqual(consumed, peek1);
		assert.equal(store.peekPendingSwitchAnchor(), null);
		assert.equal(
			store.consumePendingSwitchAnchor({
				targetFamily: "macaron",
				pageInstanceId: 7,
				filterSig: expectedSig,
			}),
			null,
		);

		// Whitespace-only postId clears cleanly, and clearPendingSwitchAnchor clears unconsumed anchor
		store.setPendingSwitchAnchor({
			postId: "post-2",
			relativeOffsetPx: null,
			filterSig: "||latest",
			targetFamily: "macaron",
			pageInstanceId: 9,
		});
		assert.equal(store.peekPendingSwitchAnchor()?.postId, "post-2");
		store.clearPendingSwitchAnchor();
		assert.equal(store.peekPendingSwitchAnchor(), null);

		store.setPendingSwitchAnchor({
			postId: "   ",
			relativeOffsetPx: 100,
			filterSig: "||latest",
			targetFamily: "macaron",
			pageInstanceId: 9,
		});
		assert.equal(store.peekPendingSwitchAnchor(), null);
	});

	it("clamps anchor viewport offset safely for negative tall-card rect.top, oversized rect.top, tiny viewports, and non-finite inputs", () => {
		// Tall card scrolled partially above viewport (rect.top = -320) -> clamped up to headerOffset (92)
		assert.equal(clampAnchorViewportOffset(-320, 92, 900), 92);
		// Minimum safe header floor is 56 even if headerOffsetPx is smaller
		assert.equal(clampAnchorViewportOffset(-320, 20, 900), 56);
		// Oversized rect.top near/below bottom of viewport -> clamped down to viewportHeight - 120
		assert.equal(clampAnchorViewportOffset(860, 92, 900), 780);
		assert.equal(clampAnchorViewportOffset(1500, 92, 900), 780);
		// Very short viewport where vh - 120 < headerOffset -> never inverts below safeHeader
		assert.equal(clampAnchorViewportOffset(300, 92, 160), 92);
		// Normal in-range offset rounds cleanly
		assert.equal(clampAnchorViewportOffset(240.4, 92, 900), 240);
		// Non-finite inputs fall back safely to safeHeader
		assert.equal(clampAnchorViewportOffset(Number.NaN, 92, 900), 92);
		assert.equal(
			clampAnchorViewportOffset(Number.POSITIVE_INFINITY, 92, 900),
			92,
		);
		assert.equal(
			clampAnchorViewportOffset(Number.NEGATIVE_INFINITY, 92, 900),
			92,
		);

		// Verify captureVisibleHomePostAnchor applies safe clamping against real visible topbar height
		const prevWin = (globalThis as { window?: unknown }).window;
		const prevDoc = (globalThis as { document?: unknown }).document;
		try {
			const topbarEl = {
				offsetHeight: 100,
				getBoundingClientRect: () => ({ height: 100 }),
			} as unknown as HTMLElement;
			let topbarDisplay = "flex";

			(globalThis as { window?: unknown }).window = {
				innerHeight: 900,
				getComputedStyle: () => ({
					display: topbarDisplay,
					visibility: "visible",
				}),
			};
			(globalThis as { document?: unknown }).document = {
				getElementById: (id: string) =>
					id === "theme-chrome-top" ? topbarEl : null,
			};

			const makeCard = (id: string, top: number, height: number) => ({
				getAttribute: (name: string) => (name === "data-post-id" ? id : null),
				getBoundingClientRect: () => ({
					top,
					bottom: top + height,
					width: 640,
					height,
				}),
			});

			const tallCardRoot = {
				querySelectorAll: () => [makeCard("post-tall", -320, 800)],
			} as unknown as ParentNode;
			// Visible 100px topbar -> offset 100 + 18 = 118px (distinct from 92px fallback)
			assert.deepEqual(captureVisibleHomePostAnchor(tallCardRoot), {
				postId: "post-tall",
				relativeOffsetPx: 118,
			});

			const lowCardRoot = {
				querySelectorAll: () => [makeCard("post-low", 860, 240)],
			} as unknown as ParentNode;
			assert.deepEqual(captureVisibleHomePostAnchor(lowCardRoot), {
				postId: "post-low",
				relativeOffsetPx: 780,
			});

			// Hidden topbar is ignored -> falls back cleanly from 118px to 92px
			topbarDisplay = "none";
			assert.deepEqual(captureVisibleHomePostAnchor(tallCardRoot), {
				postId: "post-tall",
				relativeOffsetPx: 92,
			});
		} finally {
			if (prevWin === undefined) {
				delete (globalThis as { window?: unknown }).window;
			} else {
				(globalThis as { window?: unknown }).window = prevWin;
			}
			if (prevDoc === undefined) {
				delete (globalThis as { document?: unknown }).document;
			} else {
				(globalThis as { document?: unknown }).document = prevDoc;
			}
		}
	});

	it("enforces MacaronCenterFeed.svelte static invariants: pure computeRestoredPage, persisted-based filterSig (C4-3), explicit initRoutePage > 1 override, rAF guard, and zero URL mutation", () => {
		const src = readRepoFile(
			"src/components/home-themes/macaron/MacaronCenterFeed.svelte",
		);

		const computeBlock = extractBraceBlock(
			src,
			"function computeRestoredPage(",
		);
		// Pure function: must accept pendingAnchor + currentPageInstanceId and must NEVER consume or mutate state
		assert.equal(
			computeBlock.includes("pendingAnchor") &&
				computeBlock.includes("currentPageInstanceId"),
			true,
			"computeRestoredPage must accept pendingAnchor and currentPageInstanceId",
		);
		for (const forbiddenSideEffect of [
			"consumePendingThemeSwitchAnchor",
			"setHomeFeedFamilyPage",
			"setHomeFeedAnchorPostId",
			"alignViewportToPostAnchor",
		]) {
			assert.equal(
				computeBlock.includes(forbiddenSideEffect),
				false,
				`computeRestoredPage must stay pure and never call ${forbiddenSideEffect}`,
			);
		}

		// R-C02-DES-V2 C4-3: filterSig inside computeRestoredPage must be derived from feed (persisted), never local sortBy
		assert.equal(
			/buildHomeFeedFilterSig\(\s*feed\.selectedCategory,\s*feed\.selectedTag,\s*feed\.sortBy,?\s*\)/.test(
				computeBlock,
			),
			true,
			"computeRestoredPage must compute filterSig from feed (persisted), never unhydrated local sortBy",
		);
		assert.equal(
			/buildHomeFeedFilterSig\(\s*selectedCategory/.test(computeBlock),
			false,
			"computeRestoredPage must not read reactive selectedCategory/sortBy for filterSig",
		);

		// Strict 3-key binding on pendingAnchor and zero stale feed.anchorPostId hijacking
		assert.equal(
			computeBlock.includes('pendingAnchor.targetFamily === "macaron"') &&
				computeBlock.includes(
					"pendingAnchor.pageInstanceId === currentPageInstanceId",
				) &&
				computeBlock.includes("pendingAnchor.filterSig === filterSig") &&
				computeBlock.includes("pendingAnchor.postId"),
			true,
			"computeRestoredPage must strictly match targetFamily, pageInstanceId, filterSig, and postId on pendingAnchor",
		);
		assert.equal(
			computeBlock.includes("feed.anchorPostId"),
			false,
			"computeRestoredPage must not read stale feed.anchorPostId",
		);

		const filterBranchIdx = computeBlock.indexOf(
			"if (hasActiveFilterOrCustomSort)",
		);
		const explicitRouteIdx = computeBlock.indexOf("if (initRoutePage > 1)");
		assert.ok(
			filterBranchIdx > 0 && explicitRouteIdx > filterBranchIdx,
			"computeRestoredPage must check initRoutePage > 1 in the default stream after hasActiveFilterOrCustomSort",
		);
		assert.equal(
			computeBlock
				.slice(explicitRouteIdx)
				.includes("mapClassicRoutePageToCustomPage("),
			true,
			"computeRestoredPage must map initRoutePage > 1 unconditionally via mapClassicRoutePageToCustomPage",
		);

		// $effect hydration branch checks
		const effectBlock = extractBraceBlock(src, "$effect(() =>");
		assert.equal(
			effectBlock.includes(
				"const sig = buildHomeFeedFilterSig(selectedCategory, selectedTag, sortBy);",
			),
			true,
			"$effect top-level sig must use buildHomeFeedFilterSig(selectedCategory, selectedTag, sortBy)",
		);
		assert.equal(
			effectBlock.includes("const persisted = getHomeFeedState();") &&
				effectBlock.includes(
					"const currentPageInstId = getCurrentPageInstanceId();",
				) &&
				effectBlock.includes(
					"const pendingAnchor = peekPendingThemeSwitchAnchor();",
				) &&
				/buildHomeFeedFilterSig\(\s*persisted\.selectedCategory,\s*persisted\.selectedTag,\s*persisted\.sortBy,?\s*\)/.test(
					effectBlock,
				),
			true,
			"$effect initial hydration must read persisted state, pageInstanceId, peekPendingThemeSwitchAnchor, and derive filterSig from persisted",
		);
		assert.equal(
			effectBlock.includes("if (matchedPendingAnchor)") &&
				effectBlock.includes("consumePendingThemeSwitchAnchor({") &&
				effectBlock.includes('targetFamily: "macaron"') &&
				effectBlock.includes("pageInstanceId: currentPageInstId") &&
				effectBlock.includes("filterSig"),
			true,
			"$effect must consume one-shot anchor only when matchedPendingAnchor hits",
		);
		assert.equal(
			effectBlock.includes("requestAnimationFrame") &&
				effectBlock.includes(
					"getCurrentPageInstanceId() !== currentPageInstId",
				) &&
				effectBlock.includes("alignViewportToPostAnchor("),
			true,
			"$effect must recheck pageInstanceId inside requestAnimationFrame before calling alignViewportToPostAnchor",
		);

		// Zero auto-URL mutation anywhere in MacaronCenterFeed.svelte
		for (const forbiddenUrlMutation of [
			"history.pushState",
			"history.replaceState",
			"swup.navigate",
			"location.assign",
			"location.replace",
		]) {
			assert.equal(
				src.includes(forbiddenUrlMutation),
				false,
				`MacaronCenterFeed.svelte must never mutate URL via ${forbiddenUrlMutation}`,
			);
		}
	});
});
