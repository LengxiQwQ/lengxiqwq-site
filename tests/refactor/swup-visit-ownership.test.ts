import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { compileModule } from "svelte/compiler";
import * as svelteClient from "svelte/internal/client";
import ts from "typescript";
import * as homeFeedStateMod from "../../src/core/homeFeedState";
import * as pageDescriptorMod from "../../src/core/pageDescriptor";
import * as selectionStoreMod from "../../src/core/selectionStore";
import {
	createSwupVisitTracker,
	SWUP_VISIT_ROLLBACK_EVENT,
	type SwupPageLoadArgsLike,
} from "../../src/core/swupVisitGuard";
import * as themeResolverMod from "../../src/core/themeResolver";
import { FIREFLY_FAMILY } from "../../src/themes/families/firefly/family";
import { MACARON_FAMILY } from "../../src/themes/families/macaron/family";
import * as themesRegistryMod from "../../src/themes/registry";
import { getEffectiveSidebarState } from "../../src/utils/sidebar-effective-utils";

const { resolvePageDescriptor } = pageDescriptorMod;
const { createSelectionCoordinator } = selectionStoreMod;
const { buildFamilyPresentationTable, buildThemeDocumentAttributes } =
	themeResolverMod;
const { PUBLIC_THEME_DECLARATIONS } = themesRegistryMod;

const ROOT = process.cwd();

describe("P0-05: Swup Visit Ownership & Failed Prefetch Isolation", () => {
	it("ignores failed background hover prefetch visits without cleaning up modal locks or active navigation", () => {
		const tracker = createSwupVisitTracker();
		let cleanupCount = 0;

		const preloadVisit = { to: { url: "/posts/hovered/" } };
		const outcome1 = tracker.handleFailure(preloadVisit, () => {
			cleanupCount += 1;
		});
		assert.equal(outcome1, "ignored-unowned");
		assert.equal(cleanupCount, 0);

		// Even while an active navigation is running, a separate hover preload failure cannot disrupt it
		const activeVisit = { to: { url: "/posts/clicked/" } };
		const seq = tracker.beginVisit(activeVisit);
		assert.equal(seq, 1);
		assert.equal(tracker.isActiveVisit(activeVisit), true);
		assert.equal(tracker.isActiveVisit(preloadVisit), false);

		const outcome2 = tracker.handleFailure(preloadVisit, () => {
			cleanupCount += 1;
		});
		assert.equal(outcome2, "ignored-unowned");
		assert.equal(cleanupCount, 0);
		assert.equal(tracker.isActiveVisit(activeVisit), true);
	});

	it("prevents stale Visit A failure from cleaning up newer Visit B and keeps active cleanup idempotent", () => {
		const tracker = createSwupVisitTracker();
		const cleanedSeqs: number[] = [];

		const visitA = { to: { url: "/posts/a/" } };
		const visitB = { to: { url: "/posts/b/" } };

		tracker.beginVisit(visitA);
		const seqB = tracker.beginVisit(visitB);
		assert.equal(seqB, 2);

		// Stale Visit A fails late -> ignored-stale, Visit B remains active
		const staleRes = tracker.handleFailure(visitA, (s) => cleanedSeqs.push(s));
		assert.equal(staleRes, "ignored-stale");
		assert.deepEqual(cleanedSeqs, []);
		assert.equal(tracker.isActiveVisit(visitB), true);

		// Active Visit B fails -> cleaned once, second call is a safe no-op
		const activeRes1 = tracker.handleFailure(visitB, (s) =>
			cleanedSeqs.push(s),
		);
		const activeRes2 = tracker.handleFailure(visitB, (s) =>
			cleanedSeqs.push(s),
		);
		assert.equal(activeRes1, "cleaned-active");
		assert.equal(activeRes2, "ignored-unowned");
		assert.deepEqual(cleanedSeqs, [2]);
	});

	it("guards page:load when @swup/preload-plugin swallows error into undefined, healing via fallback fetch or cleaning active visit on real failure", async () => {
		const tracker = createSwupVisitTracker();
		let cleaned = 0;

		// Case 1: preload resolved undefined -> single fallback fetch heals cleanly
		const visit1 = { to: { url: "/posts/healed/" }, done: false };
		tracker.beginVisit(visit1);
		const args1: SwupPageLoadArgsLike = { options: { headers: {} } };
		const healedPage = await tracker.guardPageLoad(
			visit1,
			args1,
			async () => undefined,
			async (url) => ({ url, html: "<main>ok</main>" }),
			() => {
				cleaned += 1;
			},
		);
		assert.equal(healedPage.html, "<main>ok</main>");
		assert.equal(args1.cache, false);
		assert.equal(cleaned, 0);

		// Case 2: offline TypeError on active visit -> cleans active visit and rethrows
		const visit2 = { to: { url: "/posts/offline/" }, done: false };
		tracker.beginVisit(visit2);
		await assert.rejects(
			() =>
				tracker.guardPageLoad(
					visit2,
					{},
					async () => {
						throw new TypeError("Failed to fetch");
					},
					null,
					() => {
						cleaned += 1;
					},
				),
			/Failed to fetch/,
		);
		assert.equal(cleaned, 1);

		// Case 3: unowned preload visit throwing in page:load -> does NOT invoke active cleanup
		const preloadVisit = { to: { url: "/posts/bg-preload/" }, done: false };
		await assert.rejects(
			() =>
				tracker.guardPageLoad(
					preloadVisit,
					{},
					async () => undefined,
					async () => undefined,
					() => {
						cleaned += 1;
					},
				),
			/invalid PageData/,
		);
		assert.equal(cleaned, 1);

		// Case 4 (R-C01-B2A1 P0 fix): aborted old visit (visit.done === true) MUST NOT throw non-aborted Error
		// that would trigger Swup navigate.ts history.back() + location.assign() hijacking newer Visit B
		const abortedVisitA = { to: { url: "/posts/old-a/" }, done: false };
		const activeVisitB = { to: { url: "/posts/new-b/" }, done: false };
		tracker.beginVisit(abortedVisitA);
		tracker.beginVisit(activeVisitB);
		abortedVisitA.done = true;

		let fallbackCalledForAborted = false;
		const inertResult1 = await tracker.guardPageLoad(
			abortedVisitA,
			{},
			async () => undefined,
			async (url) => {
				fallbackCalledForAborted = true;
				return { url, html: "<main>should not run</main>" };
			},
			() => {
				cleaned += 1;
			},
		);
		assert.equal(fallbackCalledForAborted, false);
		assert.equal(inertResult1.html, "");
		assert.equal(cleaned, 1);
		assert.equal(tracker.isActiveVisit(activeVisitB), true);

		// Case 5 (R-C01-B2A1 P0 fix): visit aborted MID-fallbackFetch throwing TypeError must ALSO resolve inertly
		const midAbortedVisit = { to: { url: "/posts/mid-abort/" }, done: false };
		tracker.beginVisit(midAbortedVisit);
		let forwardedVisitInOpts: unknown = null;
		const inertResult2 = await tracker.guardPageLoad(
			midAbortedVisit,
			{ options: { headers: { "x-test": "1" } } },
			async () => undefined,
			async (_url, opts) => {
				forwardedVisitInOpts = (opts as { visit?: unknown } | undefined)?.visit;
				midAbortedVisit.done = true;
				throw new TypeError("Failed to fetch");
			},
			() => {
				cleaned += 1;
			},
		);
		assert.equal(forwardedVisitInOpts, midAbortedVisit);
		assert.equal(inertResult2.html, "");
		assert.equal(cleaned, 2);
	});
});

describe("P0-05 / P0-09 / P0-A: Committed Pathname, Firefly Layout Contract & Unified data-theme-layout", () => {
	it("isolates committedPathname in selectionStore from speculative URLs, reports hasCommittedPathname, and strips query/hash", () => {
		const store = createSelectionCoordinator();
		assert.equal(store.hasCommittedPathname(), false);
		store.setCommittedPathname("/posts/hello/?theme=classic-firefly#section");
		assert.equal(store.hasCommittedPathname(), true);
		assert.equal(store.getCommittedPathname(), "/posts/hello/");
		store.setCommittedPathname("chat/");
		assert.equal(store.getCommittedPathname(), "/chat/");
		store.resetForTests();
		assert.equal(store.hasCommittedPathname(), false);
	});

	it("keeps buildFamilyPresentationTable hero flag consistent with pageDescriptor for (home, single) and emits data-theme-layout in HomeThemeInit.astro", () => {
		const table = buildFamilyPresentationTable([
			FIREFLY_FAMILY,
			MACARON_FAMILY,
		]);
		assert.equal(table.macaron["home:single"]?.regions.hero, false);
		assert.equal(table.firefly["home:single"]?.regions.hero, false);
		assert.equal(table.firefly["not-found:single"]?.effectiveLayout, "single");
		assert.equal(table.firefly["chat:workspace"]?.effectiveLayout, "workspace");

		const initSrc = fs.readFileSync(
			path.join(ROOT, "src/components/home-themes/HomeThemeInit.astro"),
			"utf8",
		);
		assert.equal(
			initSrc.includes(
				'root.setAttribute("data-theme-layout", pres.effectiveLayout)',
			),
			true,
			"HomeThemeInit.astro must unconditionally emit data-theme-layout for all families",
		);
		assert.equal(
			initSrc.includes('root.removeAttribute("data-theme-layout")'),
			false,
			"HomeThemeInit.astro must not strip data-theme-layout for classic-firefly",
		);
	});

	it("fixes FIREFLY_FAMILY two-col-right and isExempt regions and emits data-theme-layout for all families", () => {
		const firefly = PUBLIC_THEME_DECLARATIONS.find(
			(t) => t.id === "classic-firefly",
		);
		assert.ok(firefly, "classic-firefly declaration must exist");
		const families = [FIREFLY_FAMILY, MACARON_FAMILY];

		// two-col-right: left off, right on
		const rightOnlyPage = resolvePageDescriptor("/custom/", {
			kind: "subpage",
			layout: "two-col-right",
		});
		const rightOnlyAttrs = buildThemeDocumentAttributes(
			firefly,
			rightOnlyPage,
			families,
		);
		assert.equal(rightOnlyAttrs.presentation.regions.leftRail, false);
		assert.equal(rightOnlyAttrs.presentation.regions.rightRail, true);
		assert.equal(rightOnlyAttrs.set["data-theme-layout"], "two-col-right");

		// /404/ single layout under Firefly emits data-theme-layout="single" and hides both rails
		const notFoundPage = resolvePageDescriptor("/missing-page/", {
			kind: "not-found",
			layout: "single",
		});
		const notFoundAttrs = buildThemeDocumentAttributes(
			firefly,
			notFoundPage,
			families,
		);
		assert.equal(notFoundAttrs.set["data-theme-layout"], "single");
		assert.equal(notFoundAttrs.remove.includes("data-theme-layout"), false);
		assert.equal(notFoundAttrs.presentation.regions.leftRail, false);
		assert.equal(notFoundAttrs.presentation.regions.rightRail, false);

		// /chat/ workspace under Firefly emits data-theme-layout="workspace" and data-scroll-owner="workspace"
		const chatPage = resolvePageDescriptor("/chat/");
		const chatAttrs = buildThemeDocumentAttributes(firefly, chatPage, families);
		assert.equal(chatAttrs.set["data-theme-layout"], "workspace");
		assert.equal(chatAttrs.set["data-scroll-owner"], "workspace");

		// Exempt route aligns with pageDescriptor (all 6 regions false)
		const consolePage = resolvePageDescriptor("/console/");
		const consoleAttrs = buildThemeDocumentAttributes(
			firefly,
			consolePage,
			families,
		);
		assert.deepEqual(consoleAttrs.presentation.regions, {
			hero: false,
			topbar: false,
			leftRail: false,
			rightRail: false,
			footer: false,
			floatingControls: false,
		});
	});

	it("computes single-column grid geometry for Firefly SSR when pageLayout is single", () => {
		const singleSidebar = getEffectiveSidebarState({
			isPostPage: false,
			pageLayout: "single",
		});
		assert.equal(singleSidebar.gridColumnStyle.includes("--cols-xl:1fr"), true);
		assert.equal(
			singleSidebar.gridColumnStyle.includes('--areas-xl:"main"'),
			true,
		);
		assert.equal(
			singleSidebar.gridColumnStyle.includes("--left-display-xl:none"),
			true,
		);
		assert.equal(
			singleSidebar.gridColumnStyle.includes("--right-display-xl:none"),
			true,
		);
	});

	it("enforces static C2A-1 boundaries in swup-transitions.ts and state.ts", () => {
		const swupSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/swup-transitions.ts"),
			"utf8",
		);
		const cleanupBlock = swupSrc.match(
			/const cleanupOwnedActiveVisit = [\s\S]*?const cleanupInterruptedVisit/,
		);
		assert.ok(cleanupBlock, "cleanupOwnedActiveVisit must exist");
		assert.equal(
			cleanupBlock[0].includes("resetDocumentScrollLocks"),
			false,
			"visit failure cleanup must never wipe modal scroll locks",
		);
		assert.equal(
			cleanupBlock[0].includes("resetSiteChromeInert"),
			false,
			"visit failure cleanup must never wipe modal inert locks",
		);
		assert.equal(
			cleanupBlock[0].includes("resetThemeSwitchVisualLock"),
			false,
			"visit failure cleanup must never wipe theme visual locks",
		);
		assert.equal(
			cleanupBlock[0].includes("cancelCenterContentLeaveAnimation()"),
			true,
		);
		assert.equal(
			cleanupBlock[0].includes("SWUP_VISIT_ROLLBACK_EVENT") ||
				swupSrc.includes(SWUP_VISIT_ROLLBACK_EVENT),
			true,
		);
		assert.equal(
			cleanupBlock[0].includes("classes?.clear?.()"),
			true,
			"cleanupOwnedActiveVisit must clear Swup animation classes to avoid LEAVING abort white screen",
		);
		assert.equal(
			cleanupBlock[0].includes("syncBannerHomeTextVisibility()") &&
				cleanupBlock[0].includes("updateNavbarTransparency("),
			true,
			"cleanupOwnedActiveVisit must restore Firefly banner home text visibility and navbar transparency on abort rollback",
		);

		const settingSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/setting-utils.ts"),
			"utf8",
		);
		assert.equal(
			settingSrc.includes("checkIsHomePage(window.location.pathname)"),
			false,
			"setting-utils must use getCommittedPathname() rather than speculative window.location.pathname",
		);

		const tocSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/toc-utils.ts"),
			"utf8",
		);
		assert.equal(
			tocSrc.includes("isArticleDetailPage(getCommittedPathname())"),
			true,
			"toc-utils isPostPage() must read getCommittedPathname()",
		);

		const linkClickBlock = swupSrc.match(
			/window\.swup\.hooks\.on\(\s*"link:click",[\s\S]*?window\.swup\.hooks\.on\(\s*"content:replace"/,
		);
		assert.ok(linkClickBlock, "link:click hook must exist");
		assert.equal(
			linkClickBlock[0].includes('classList.add("is-page-transitioning")'),
			false,
			"link:click must not race ahead of prior visit:abort by adding is-page-transitioning",
		);

		const visitStartBlock = swupSrc.match(
			/window\.swup\.hooks\.on\(\s*"visit:start",[\s\S]*?window\.swup\.hooks\.on\(\s*"animation:out:start"/,
		);
		assert.ok(visitStartBlock, "visit:start hook must exist");
		assert.equal(
			visitStartBlock[0].includes('classList.add("is-page-transitioning")'),
			true,
			"visit:start must add is-page-transitioning after prior visit:abort completes",
		);

		const contentReplaceBlock = swupSrc.match(
			/window\.swup\.hooks\.on\(\s*"content:replace",[\s\S]*?window\.swup\.hooks\.on\(\s*"visit:start"/,
		);
		assert.ok(contentReplaceBlock, "content:replace hook must exist");
		assert.equal(
			contentReplaceBlock[0].includes("updateMainGridCols()") &&
				contentReplaceBlock[0].includes("updateSidebarComponentsVisibility()"),
			true,
			"content:replace must immediately refresh Firefly grid geometry and sidebar visibility",
		);

		const themeChangeBlock = swupSrc.match(
			/window\.addEventListener\(HOME_THEME_CHANGE_EVENT,[\s\S]*?\}\);/,
		);
		assert.ok(themeChangeBlock, "HOME_THEME_CHANGE_EVENT listener must exist");
		assert.equal(
			themeChangeBlock[0].includes('style.overflow = ""'),
			false,
			"HOME_THEME_CHANGE_EVENT must never clear html.style.overflow directly",
		);
		assert.equal(
			themeChangeBlock[0].includes('classList.remove("is-page-transitioning")'),
			false,
			"HOME_THEME_CHANGE_EVENT must never strip in-flight is-page-transitioning",
		);
		assert.equal(
			themeChangeBlock[0].includes("getCommittedPathname()"),
			true,
			"HOME_THEME_CHANGE_EVENT must use committedPathname instead of speculative window.location.pathname",
		);

		// Downstream committedPathname & mobile-bottom-sidebar guards (R-C01-B2A1 P0/P1 fixes)
		const runtimeSrc = fs.readFileSync(
			path.join(
				ROOT,
				"src/components/home-themes/services/themeRuntime.svelte.ts",
			),
			"utf8",
		);
		assert.equal(
			runtimeSrc.includes("pathname ?? getCommittedPathname()"),
			true,
			"themeRuntime syncThemeRuntimeFromEnvironment must default to getCommittedPathname()",
		);
		assert.equal(
			runtimeSrc.includes("if (!hasCommittedPathname())"),
			true,
			"themeRuntime must eagerly seed committedPathname on startup",
		);

		const gridSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/grid-layout-utils.ts"),
			"utf8",
		);
		assert.equal(
			gridSrc.includes("isArticleDetailPage(getCommittedPathname())"),
			true,
			"grid-layout-utils must read getCommittedPathname()",
		);
		assert.equal(
			gridSrc.includes('document.getElementById("mobile-bottom-sidebar")'),
			true,
			"grid-layout-utils must toggle #mobile-bottom-sidebar on single/workspace layouts",
		);

		const hostAdapterSrc = fs.readFileSync(
			path.join(ROOT, "src/layouts/siteHostAdapter.ts"),
			"utf8",
		);
		assert.equal(
			hostAdapterSrc.includes("getCommittedPathname()"),
			true,
			"siteHostAdapter.getCurrentPageDescriptor must read getCommittedPathname()",
		);

		const stateSrc = fs.readFileSync(
			path.join(ROOT, "src/components/home-themes/state.ts"),
			"utf8",
		);
		assert.equal(
			stateSrc.includes("getCommittedPathname()"),
			true,
			"state.ts must use committedPathname",
		);
		assert.equal(
			/while\s*\(\s*!isCurrentPageInstance\(preparedPageId\)/.test(stateSrc),
			true,
			"state.ts must loop cross-page resource recheck for multi-hop navigation",
		);
		const beforePrep = stateSrc.slice(
			stateSrc.indexOf("export async function switchHomeThemeWithStatus"),
			stateSrc.indexOf("const prepareResourcesForTarget"),
		);
		assert.equal(
			beforePrep.includes("setHomeFeedAnchorPostId("),
			false,
			"switchHomeThemeWithStatus must not write global anchorPostId before await",
		);
	});
});

class FakeSwupLocation extends URL {
	get url(): string {
		return this.pathname + this.search;
	}
}

function createStateRuntimeHarness(initialHref: string) {
	const attrs = new Map<string, string>();
	const classes = new Set<string>();
	const storage = new Map<string, string>();
	let storageWriteCount = 0;
	let currentHref = initialHref;
	let historyState: unknown = null;
	let swupLocation: FakeSwupLocation | null = new FakeSwupLocation(initialHref);
	const replaceStateCalls: string[] = [];
	const replaceStateRecords: Array<{ state: unknown; url: string }> = [];
	const scrollToCalls: Array<{ top?: number; behavior?: string }> = [];
	const dispatchedEvents: Array<{ type: string; detail: unknown }> = [];
	let currentScrollY = 0;

	const fakeDocEl = {
		getAttribute: (k: string) => attrs.get(k) ?? null,
		setAttribute: (k: string, v: string) => {
			attrs.set(k, v);
		},
		hasAttribute: (k: string) => attrs.has(k),
		removeAttribute: (k: string) => {
			attrs.delete(k);
		},
		classList: {
			add: (c: string) => {
				classes.add(c);
			},
			remove: (c: string) => {
				classes.delete(c);
			},
			toggle: (c: string, force?: boolean) => {
				const next = force ?? !classes.has(c);
				if (next) classes.add(c);
				else classes.delete(c);
				return next;
			},
			contains: (c: string) => classes.has(c),
		},
		scrollHeight: 1600,
	};

	const fakeDocument = {
		documentElement: fakeDocEl,
		getElementById: () => null,
		querySelectorAll: () => [],
	};

	const fakeLocation = {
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
		setHref(nextHref: string) {
			currentHref = nextHref;
		},
	};

	const fakeLocalStorage = {
		getItem: (k: string) => storage.get(k) ?? null,
		setItem: (k: string, v: string) => {
			storageWriteCount += 1;
			storage.set(k, v);
		},
		removeItem: (k: string) => {
			storage.delete(k);
		},
	};

	const fakeWindow = {
		location: fakeLocation,
		localStorage: fakeLocalStorage,
		get swup() {
			return swupLocation ? { location: swupLocation } : undefined;
		},
		history: {
			get state() {
				return historyState;
			},
			set state(val: unknown) {
				historyState = val;
			},
			replaceState: (state: unknown, _title: string, nextUrl: string) => {
				historyState = state;
				replaceStateCalls.push(nextUrl);
				replaceStateRecords.push({ state, url: nextUrl });
				currentHref = new URL(nextUrl, currentHref).toString();
			},
		},
		get scrollY() {
			return currentScrollY;
		},
		set scrollY(val: number) {
			currentScrollY = val;
		},
		innerHeight: 800,
		scrollTo: (opts: { top?: number; behavior?: string }) => {
			scrollToCalls.push(opts);
			if (typeof opts?.top === "number") {
				currentScrollY = opts.top;
			}
		},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: (ev: Event) => {
			dispatchedEvents.push({
				type: ev.type,
				detail: (ev as CustomEvent).detail,
			});
			return true;
		},
	};

	const families = [FIREFLY_FAMILY, MACARON_FAMILY];
	const options = PUBLIC_THEME_DECLARATIONS.map((decl) => {
		const fam = families.find((f) => f.id === decl.family) ?? MACARON_FAMILY;
		return {
			...decl,
			chromeHost: fam.chromeHost,
			hasCustomHomeFeed: fam.hasCustomHomeFeed,
			loader: fam.hasCustomHomeFeed ? async () => ({ default: {} }) : undefined,
			chromeSlotLoader: undefined,
			skinLoader: undefined,
		};
	});

	const shellDataStoreState = {
		data: null as Record<string, unknown> | null,
		status: "idle" as "idle" | "loading" | "ready" | "error",
		hasFullSlices: false,
	};
	let ensureShellDataResult: Record<string, unknown> | null = null;
	let ensureShellDataFactory:
		| (() => Promise<Record<string, unknown> | null>)
		| null = null;
	let ensureShellDataCalls = 0;
	let loadComponentResult: Record<string, unknown> | null = null;
	let loadComponentCalls = 0;
	const cachedComponents = new Set<string>();

	const stateSource = fs
		.readFileSync(
			path.join(ROOT, "src/components/home-themes/state.ts"),
			"utf8",
		)
		.replace(/import\.meta\.env\.DEV/g, "false");
	const transpiled = ts.transpileModule(stateSource, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;

	const origWindow = (globalThis as Record<string, unknown>).window;
	const origDocument = (globalThis as Record<string, unknown>).document;
	const origRAF = (globalThis as Record<string, unknown>).requestAnimationFrame;

	(globalThis as Record<string, unknown>).window = fakeWindow;
	(globalThis as Record<string, unknown>).document = fakeDocument;
	(globalThis as Record<string, unknown>).requestAnimationFrame = (
		cb: FrameRequestCallback,
	) => {
		cb(0);
		return 1;
	};

	selectionStoreMod.getSelectionCoordinator().resetForTests();
	homeFeedStateMod.resetHomeFeedState();

	const modExports: Record<string, unknown> = {};
	const modObj = { exports: modExports };
	const customRequire = (spec: string) => {
		if (spec === "@/core/homeFeedState") return homeFeedStateMod;
		if (spec === "@/core/pageDescriptor") return pageDescriptorMod;
		if (spec === "@/core/selectionStore") return selectionStoreMod;
		if (spec === "@/core/themeResolver") return themeResolverMod;
		if (spec === "@/themes/registry") return themesRegistryMod;
		if (spec === "@/themes/dev/runtimeRegistry") {
			return {
				DEV_THEMES_STORAGE_KEY: "lengxi-dev-themes-enabled",
				getDevExtensionDeclarations: () => [],
			};
		}
		if (spec === "@/themes/wallpaperCatalog") {
			return { getRuntimeSiteWallpaperAssets: () => [] };
		}
		if (spec === "@/utils/scroll-utils") {
			return { revealClassicNavbarAndSyncScroll: () => {} };
		}
		if (spec === "./routes") {
			return {
				isCustomThemeRoute: (p: string) =>
					pageDescriptorMod.isAdaptedThemeRoute(p),
			};
		}
		if (spec === "./services/shellDataStore.svelte") {
			return {
				shellDataStore: shellDataStoreState,
				ensureShellDataLoaded: async () => {
					if (shellDataStoreState.data && shellDataStoreState.hasFullSlices) {
						return shellDataStoreState.data;
					}
					ensureShellDataCalls += 1;
					const resolved = ensureShellDataFactory
						? await ensureShellDataFactory()
						: ensureShellDataResult;
					if (resolved) {
						shellDataStoreState.data = resolved;
						shellDataStoreState.hasFullSlices = true;
						shellDataStoreState.status = "ready";
					}
					return resolved;
				},
			};
		}
		if (spec === "./registry") {
			return {
				HOME_THEME_CHANGE_EVENT: themesRegistryMod.SITE_THEME_CHANGE_EVENT,
				HOME_THEME_STORAGE_KEY: themesRegistryMod.SITE_THEME_STORAGE_KEY,
				getRuntimeThemeCatalog: () => PUBLIC_THEME_DECLARATIONS,
				getRuntimeFamilyDefinitions: () => families,
				resolveHomeThemeId: (val: unknown) => {
					const hit = themeResolverMod.resolveThemeId(
						val,
						PUBLIC_THEME_DECLARATIONS,
					);
					return hit ? hit.theme.id : null;
				},
				getHomeThemeMeta: (id: string) =>
					options.find((o) => o.id === id) ?? options[0],
				getCachedThemeSkin: () => null,
				getCachedFamilyChromeSlot: () => null,
				getCachedThemeComponent: (id: string) =>
					cachedComponents.has(id) ? {} : null,
				loadThemeSkin: async () => null,
				loadFamilyChromeSlot: async () => null,
				loadThemeComponent: async (id: string) => {
					loadComponentCalls += 1;
					if (loadComponentResult) {
						cachedComponents.add(id);
					}
					return loadComponentResult;
				},
			};
		}
		throw new Error(`Unexpected require in state harness: ${spec}`);
	};

	const fn = vm.runInThisContext(
		`(function(exports, require, module) { ${transpiled}\n})`,
	);
	fn(modExports, customRequire, modObj);

	return {
		state: modObj.exports as {
			applyExternalThemeBoundary: (
				rawUrl: string,
				opts?: {
					intentSeqAtVisitStart?: number;
					recheckStorage?: boolean;
					skipPersist?: boolean;
				},
			) => string;
			syncHomeThemeForRoute: (
				pathname: string,
				opts?: {
					intentSeqAtVisitStart?: number;
					recheckStorage?: boolean;
					skipPersist?: boolean;
				},
			) => void;
			setHomeTheme: (
				themeId: string,
				sameFamily?: boolean,
				opts?: {
					skipPersist?: boolean;
					fromCrossPageCommit?: boolean;
					isLocalUserSelection?: boolean;
				},
			) => void;
			switchHomeThemeWithStatus: (
				themeId: string,
				options?: {
					skipPersist?: boolean;
					preserveScrollPosition?: boolean;
					fromRouteSync?: boolean;
				},
			) => Promise<string>;
			syncThemeSelectionFromStorageEvent: (rawValue: string | null) => string;
			stripConflictingThemeParamFromCommittedHistory: (
				canonicalId: string,
			) => boolean;
			getStoredHomeTheme: () => string;
		},
		attrs,
		storage,
		getStorageWriteCount: () => storageWriteCount,
		resetStorageWriteCount: () => {
			storageWriteCount = 0;
		},
		replaceStateCalls,
		replaceStateRecords,
		getHistoryState: () => historyState,
		setHistoryState: (val: unknown) => {
			historyState = val;
		},
		getSwupLocation: () => swupLocation,
		setSwupLocation: (href: string | null) => {
			swupLocation = href ? new FakeSwupLocation(href) : null;
		},
		scrollToCalls,
		setScrollY: (y: number) => {
			currentScrollY = y;
		},
		dispatchedEvents,
		fakeLocation,
		shellDataStoreState,
		cachedComponents,
		setEnsureShellDataResult: (val: Record<string, unknown> | null) => {
			ensureShellDataFactory = null;
			ensureShellDataResult = val;
		},
		setEnsureShellDataFactory: (
			factory: (() => Promise<Record<string, unknown> | null>) | null,
		) => {
			ensureShellDataFactory = factory;
		},
		getEnsureShellDataCalls: () => ensureShellDataCalls,
		setLoadComponentResult: (val: Record<string, unknown> | null) => {
			loadComponentResult = val;
		},
		getLoadComponentCalls: () => loadComponentCalls,
		cleanup() {
			selectionStoreMod.getSelectionCoordinator().resetForTests();
			homeFeedStateMod.resetHomeFeedState();
			if (origWindow === undefined) {
				delete (globalThis as Record<string, unknown>).window;
			} else {
				(globalThis as Record<string, unknown>).window = origWindow;
			}
			if (origDocument === undefined) {
				delete (globalThis as Record<string, unknown>).document;
			} else {
				(globalThis as Record<string, unknown>).document = origDocument;
			}
			if (origRAF === undefined) {
				delete (globalThis as Record<string, unknown>).requestAnimationFrame;
			} else {
				(globalThis as Record<string, unknown>).requestAnimationFrame = origRAF;
			}
		},
	};
}

describe("R02 D4 & D5: External ?theme= Boundary, Safe replaceState, BFCache & PendingSwitchAnchor", () => {
	it("tracks committedSearch atomically with committedPathname and lazily seeds both from window.location", () => {
		const origWindow = (globalThis as Record<string, unknown>).window;
		try {
			(globalThis as Record<string, unknown>).window = {
				location: {
					pathname: "/archive/",
					search: "?theme=classic-firefly&tag=js",
				},
			};
			const store = createSelectionCoordinator();
			assert.equal(store.hasCommittedPathname(), false);
			assert.equal(store.getCommittedSearch(), "?theme=classic-firefly&tag=js");
			assert.equal(store.getCommittedPathname(), "/archive/");
			assert.equal(
				store.getCommittedUrl(),
				"/archive/?theme=classic-firefly&tag=js",
			);

			store.setCommittedPathname("/posts/hello/?theme=macaron-v01#heading");
			assert.equal(store.getCommittedPathname(), "/posts/hello/");
			assert.equal(store.getCommittedSearch(), "?theme=macaron-v01");
			assert.equal(store.getCommittedUrl(), "/posts/hello/?theme=macaron-v01");

			const s1 = store.beginSelectionIntent();
			assert.equal(store.getCurrentIntentSeq(), s1.intentSeq);
			assert.equal(store.getCurrentPageInstanceId(), 1);
			store.bumpPageInstance();
			assert.equal(store.getCurrentPageInstanceId(), 2);
		} finally {
			if (origWindow === undefined) {
				delete (globalThis as Record<string, unknown>).window;
			} else {
				(globalThis as Record<string, unknown>).window = origWindow;
			}
		}
	});

	it("commits explicit ?theme= on soft navigation, preserves newer user intent, and ignores invalid ?theme=", () => {
		const h = createStateRuntimeHarness("https://example.com/");
		try {
			// Initial committed macaron-journal on /
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("macaron-journal");
			h.attrs.set("data-home-theme", "macaron-journal");
			h.attrs.set("data-site-theme", "macaron-journal");
			h.storage.set(
				themesRegistryMod.SITE_THEME_STORAGE_KEY,
				"macaron-journal",
			);

			// Case 1 (Codex R02 exact D4 counterexample): soft-nav to /archive/?theme=classic-firefly
			const seqBeforeNav = selectionStoreMod.getSelectionIntentSeq();
			h.fakeLocation.setHref(
				"https://example.com/archive/?theme=classic-firefly",
			);
			h.state.syncHomeThemeForRoute("/archive/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqBeforeNav,
			});
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(h.attrs.get("data-home-theme"), "classic-firefly");
			assert.equal(h.attrs.get("data-theme-family"), "firefly");
			assert.equal(h.attrs.get("data-theme-chrome"), undefined);
			assert.equal(h.attrs.get("data-home-theme-active"), undefined);
			assert.equal(
				h.storage.get(themesRegistryMod.SITE_THEME_STORAGE_KEY),
				"classic-firefly",
			);
			assert.ok(
				selectionStoreMod.getSelectionIntentSeq() > seqBeforeNav,
				"sync commit must bump intentSeq to invalidate slower in-flight switches",
			);

			// Case 2: User switches theme mid-flight AFTER visit:start -> user choice wins over ?theme=
			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			selectionStoreMod.beginSelectionIntent();
			selectionStoreMod.setCommittedThemeId("theme-ocean-soda");
			h.attrs.set("data-home-theme", "theme-ocean-soda");
			h.fakeLocation.setHref(
				"https://example.com/posts/a/?theme=classic-firefly",
			);
			h.state.syncHomeThemeForRoute("/posts/a/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");
			assert.equal(h.attrs.get("data-home-theme"), "theme-ocean-soda");

			// Case 3: Invalid ?theme=nonexistent is ignored without clobbering committed theme or storage
			const seqInvalid = selectionStoreMod.getSelectionIntentSeq();
			h.storage.set(
				themesRegistryMod.SITE_THEME_STORAGE_KEY,
				"theme-ocean-soda",
			);
			h.fakeLocation.setHref(
				"https://example.com/about/?theme=nonexistent-xyz",
			);
			h.state.syncHomeThemeForRoute("/about/?theme=nonexistent-xyz", {
				intentSeqAtVisitStart: seqInvalid,
			});
			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");
			assert.equal(
				h.storage.get(themesRegistryMod.SITE_THEME_STORAGE_KEY),
				"theme-ocean-soda",
			);
		} finally {
			h.cleanup();
		}
	});

	it("defers to async switchHomeThemeWithStatus without pre-writing storage when target resources are not cached", async () => {
		const h = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h.attrs.set("data-home-theme", "classic-firefly");
			h.storage.set(
				themesRegistryMod.SITE_THEME_STORAGE_KEY,
				"classic-firefly",
			);
			h.resetStorageWriteCount();

			// Navigate to /?theme=macaron-journal when shellDataStore & HomeComponent are NOT cached and fail to load
			h.setEnsureShellDataResult(null);
			h.setLoadComponentResult(null);
			h.fakeLocation.setHref("https://example.com/?theme=macaron-journal");
			h.state.syncHomeThemeForRoute("/?theme=macaron-journal");

			// Must NOT mutate storage or committedThemeId synchronously before async load succeeds
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(
				h.storage.get(themesRegistryMod.SITE_THEME_STORAGE_KEY),
				"classic-firefly",
			);
			assert.equal(h.getStorageWriteCount(), 0);

			// Wait for async switchHomeThemeWithStatus to reject/fail cleanly
			await new Promise((r) => setTimeout(r, 15));
			assert.equal(h.getEnsureShellDataCalls(), 1);
			assert.equal(h.getLoadComponentCalls(), 1);
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(
				h.storage.get(themesRegistryMod.SITE_THEME_STORAGE_KEY),
				"classic-firefly",
			);
		} finally {
			h.cleanup();
		}
	});

	it("invalidates earlier in-flight async switch when external ?theme=<current> arrives (R-C02-B2 P1-1) and never drags old scrollY on route-sync async fallback (P1-2)", async () => {
		// P1-1: classic-firefly -> start slow async switch to macaron-journal -> later soft-nav to /archive/?theme=classic-firefly
		const h1 = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h1.attrs.set("data-home-theme", "classic-firefly");
			h1.attrs.set("data-site-theme", "classic-firefly");

			let resolveShell!: (val: Record<string, unknown> | null) => void;
			h1.setEnsureShellDataFactory(
				() =>
					new Promise<Record<string, unknown> | null>((res) => {
						resolveShell = res;
					}),
			);
			h1.setLoadComponentResult({ mockComp: true });

			const inflightPromise =
				h1.state.switchHomeThemeWithStatus("macaron-journal");
			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			assert.equal(seqAtVisitStart, 1);

			// User later navigates to /archive/?theme=classic-firefly while older macaron switch is still awaiting
			selectionStoreMod.bumpPageInstance();
			h1.fakeLocation.setHref(
				"https://example.com/archive/?theme=classic-firefly",
			);
			h1.state.syncHomeThemeForRoute("/archive/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.ok(
				selectionStoreMod.getSelectionIntentSeq() > seqAtVisitStart,
				"same-theme explicit ?theme= must still bump intentSeq to cancel older async switch",
			);

			resolveShell({ posts: [] });
			const inflightStatus = await inflightPromise;
			assert.equal(inflightStatus, "cancelled");
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(h1.attrs.get("data-home-theme"), "classic-firefly");
			assert.equal(h1.replaceStateCalls.length, 0);
		} finally {
			h1.cleanup();
		}

		// P1-2: mobile/long-page soft-nav to /posts/hello/?theme=macaron-journal with uncached shell data
		// must NOT capture previous page scrollY=1200 or drag new page back down after Swup resets scrollY=0
		const h2 = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h2.attrs.set("data-home-theme", "classic-firefly");
			h2.attrs.set("data-site-theme", "classic-firefly");
			h2.setScrollY(1200);

			let resolveShell2!: (val: Record<string, unknown> | null) => void;
			h2.setEnsureShellDataFactory(
				() =>
					new Promise<Record<string, unknown> | null>((res) => {
						resolveShell2 = res;
					}),
			);

			selectionStoreMod.bumpPageInstance();
			h2.fakeLocation.setHref(
				"https://example.com/posts/hello/?theme=macaron-journal",
			);
			h2.state.syncHomeThemeForRoute("/posts/hello/?theme=macaron-journal");

			// Swup finishes scrolling the new page to top while shell data is still fetching
			h2.setScrollY(0);
			resolveShell2({ posts: [] });
			await new Promise((r) => setTimeout(r, 15));

			assert.equal(selectionStoreMod.getCommittedThemeId(), "macaron-journal");
			assert.equal(h2.attrs.get("data-home-theme"), "macaron-journal");
			assert.deepEqual(
				h2.scrollToCalls,
				[],
				"route-sync async theme fallback must never drag new page back to old scrollY",
			);
			assert.equal(homeFeedStateMod.peekPendingThemeSwitchAnchor(), null);
			const themeEv = h2.dispatchedEvents.find(
				(ev) => ev.type === themesRegistryMod.SITE_THEME_CHANGE_EVENT,
			);
			assert.equal(
				(themeEv?.detail as { fromCrossPageCommit?: boolean } | undefined)
					?.fromCrossPageCommit,
				true,
			);
		} finally {
			h2.cleanup();
		}
	});

	it("guards setHomeTheme history.replaceState on both pathname and search and syncs BFCache storage without write-back", () => {
		const h = createStateRuntimeHarness(
			"https://example.com/archive/?theme=classic-firefly&tag=js",
		);
		try {
			selectionStoreMod.setCommittedPathname(
				"/archive/?theme=classic-firefly&tag=js",
			);
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h.attrs.set("data-home-theme", "classic-firefly");

			// Speculative pushState moved to SAME pathname with DIFFERENT search -> MUST NOT call replaceState!
			h.fakeLocation.setHref(
				"https://example.com/archive/?theme=classic-firefly&tag=ts",
			);
			h.state.setHomeTheme("macaron-journal");
			assert.equal(h.replaceStateCalls.length, 0);
			assert.equal(
				selectionStoreMod.getCommittedSearch(),
				"?theme=classic-firefly&tag=js",
			);

			// Once location matches committed pathname AND search, replaceState strips conflicting ?theme= and updates committedSearch
			h.fakeLocation.setHref(
				"https://example.com/archive/?theme=classic-firefly&tag=js",
			);
			h.state.setHomeTheme("macaron-journal");
			assert.equal(h.replaceStateCalls.length, 1);
			assert.equal(
				h.replaceStateCalls[0],
				"https://example.com/archive/?tag=js",
			);
			assert.equal(selectionStoreMod.getCommittedSearch(), "?tag=js");

			// BFCache pageshow(persisted=true): another tab changed storage to classic-firefly -> adopts without write-back
			h.storage.set(
				themesRegistryMod.SITE_THEME_STORAGE_KEY,
				"classic-firefly",
			);
			h.resetStorageWriteCount();
			h.fakeLocation.setHref("https://example.com/posts/hello/");
			selectionStoreMod.setCommittedPathname("/posts/hello/");
			h.state.applyExternalThemeBoundary("/posts/hello/", {
				recheckStorage: true,
				skipPersist: true,
			});
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(h.attrs.get("data-home-theme"), "classic-firefly");
			assert.equal(h.getStorageWriteCount(), 0);
		} finally {
			h.cleanup();
		}
	});

	it("clears PendingThemeSwitchAnchor on syncHomeThemeForRoute and enforces swup-transitions / themeRuntime D4 invariants", () => {
		const h = createStateRuntimeHarness("https://example.com/3/");
		try {
			homeFeedStateMod.setPendingThemeSwitchAnchor({
				postId: "post-21",
				relativeOffsetPx: 140,
				filterSig: homeFeedStateMod.buildHomeFeedFilterSig(
					null,
					null,
					"latest",
				),
				targetFamily: "macaron",
				pageInstanceId: 1,
			});
			assert.equal(
				homeFeedStateMod.peekPendingThemeSwitchAnchor()?.postId,
				"post-21",
			);

			h.state.syncHomeThemeForRoute("/3/");
			assert.equal(homeFeedStateMod.peekPendingThemeSwitchAnchor(), null);
		} finally {
			h.cleanup();
		}

		// D5 clampAnchorViewportOffset safe bounds
		assert.equal(homeFeedStateMod.clampAnchorViewportOffset(-320, 92, 800), 92);
		assert.equal(homeFeedStateMod.clampAnchorViewportOffset(760, 92, 800), 680);
		assert.equal(homeFeedStateMod.clampAnchorViewportOffset(240, 92, 800), 240);

		// Verify swup-transitions.ts strips query/hash before pathsEqual and passes intentSeqAtVisitStart
		const swupSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/swup-transitions.ts"),
			"utf8",
		);
		assert.equal(
			swupSrc.includes("pathsEqual(visit.to.url"),
			false,
			"swup-transitions must strip query/hash before passing visit.to.url to pathsEqual",
		);
		assert.equal(
			swupSrc.includes("pathsEqual(targetUrl"),
			false,
			"swup-transitions must strip query/hash before passing targetUrl to pathsEqual",
		);
		assert.equal(
			swupSrc.includes("visitIntentSeqMap.set(visit, getSelectionIntentSeq())"),
			true,
		);
		assert.equal(
			swupSrc.includes(
				"syncHomeThemeForRoute(routeSyncUrl, { intentSeqAtVisitStart })",
			),
			true,
		);
		assert.equal(
			swupSrc.includes("targetSearch === getCommittedSearch()"),
			true,
		);

		// Verify themeRuntime.svelte.ts handles BFCache pageshow and normalized popstate
		const runtimeSrc = fs.readFileSync(
			path.join(
				ROOT,
				"src/components/home-themes/services/themeRuntime.svelte.ts",
			),
			"utf8",
		);
		assert.equal(
			runtimeSrc.includes('window.addEventListener("pageshow", onPageShow)'),
			true,
		);
		assert.equal(
			runtimeSrc.includes('window.removeEventListener("pageshow", onPageShow)'),
			true,
		);
		assert.equal(runtimeSrc.includes("recheckStorage: true"), true);
		assert.equal(
			runtimeSrc.includes("normalizeRoutePathname(committed)"),
			true,
		);
	});
});

describe("R03 F08 / C-7: Swup History State URL Sync, Mid-Visit Local Theme Precedence & Same-Path Popstate Guard", () => {
	it("Counterexample 1: shallow-copies Swup history.state.url (with #hash), updates read-only swup.location via href, and prevents Back resurrection", async () => {
		const initialHref =
			"https://example.com/posts/hello/?theme=classic-firefly&keep=1#sec-2";
		const h = createStateRuntimeHarness(initialHref);
		try {
			selectionStoreMod.setCommittedPathname(
				"/posts/hello/?theme=classic-firefly&keep=1#sec-2",
			);
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h.attrs.set("data-home-theme", "classic-firefly");
			h.attrs.set("data-site-theme", "classic-firefly");
			h.shellDataStoreState.data = { posts: [] };
			h.shellDataStoreState.hasFullSlices = true;
			h.shellDataStoreState.status = "ready";

			// Freeze original history.state to prove we shallow-copy rather than mutating in place
			const originalState = Object.freeze({
				url: "/posts/hello/?theme=classic-firefly&keep=1#sec-2",
				random: 0.42,
				source: "swup",
				index: 3,
				customPlugin: "kept",
			});
			h.setHistoryState(originalState);
			h.setSwupLocation(initialHref);

			const status =
				await h.state.switchHomeThemeWithStatus("theme-ocean-soda");
			assert.equal(status, "switched");
			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");
			assert.equal(h.replaceStateRecords.length, 1);

			const updatedState = h.getHistoryState() as Record<string, unknown>;
			assert.notEqual(
				updatedState,
				originalState,
				"must shallow-copy history.state instead of mutating frozen state",
			);
			assert.equal(updatedState.url, "/posts/hello/?keep=1#sec-2");
			assert.equal(updatedState.random, 0.42);
			assert.equal(updatedState.source, "swup");
			assert.equal(updatedState.index, 3);
			assert.equal(updatedState.customPlugin, "kept");
			assert.equal(
				h.fakeLocation.href,
				"https://example.com/posts/hello/?keep=1#sec-2",
			);
			assert.equal(selectionStoreMod.getCommittedSearch(), "?keep=1");

			// Swup 4.9.2 Location extends URL with read-only .url getter -> updated safely via .href
			const swupLoc = h.getSwupLocation();
			assert.ok(swupLoc);
			assert.equal(
				swupLoc.href,
				"https://example.com/posts/hello/?keep=1#sec-2",
			);
			assert.equal(swupLoc.url, "/posts/hello/?keep=1");
			assert.equal(swupLoc.hash, "#sec-2");

			// Simulate forward visit to /about/, then browser Back reading event.state.url (Swup handlePopState)
			const savedBackUrl = updatedState.url as string;
			h.fakeLocation.setHref("https://example.com/about/");
			h.state.syncHomeThemeForRoute("/about/");
			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");

			h.fakeLocation.setHref(
				new URL(savedBackUrl, "https://example.com").toString(),
			);
			h.state.syncHomeThemeForRoute(savedBackUrl);
			assert.equal(
				selectionStoreMod.getCommittedThemeId(),
				"theme-ocean-soda",
				"Back navigation using Swup history.state.url must NOT resurrect classic-firefly",
			);
			assert.equal(h.attrs.get("data-home-theme"), "theme-ocean-soda");
		} finally {
			h.cleanup();
		}
	});

	it("Counterexample 2: strips stale conflicting ?theme= and updates Swup state.url when local user switch commits BEFORE content:replace", async () => {
		const h = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("macaron-journal");
			h.attrs.set("data-home-theme", "macaron-journal");
			h.attrs.set("data-site-theme", "macaron-journal");
			h.shellDataStoreState.data = { posts: [] };
			h.shellDataStoreState.hasFullSlices = true;
			h.shellDataStoreState.status = "ready";

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			// Swup speculatively updates window.location & history.state BEFORE content:replace
			const targetHref =
				"https://example.com/posts/a/?theme=classic-firefly&keep=1#h2";
			h.fakeLocation.setHref(targetHref);
			h.setHistoryState({
				url: "/posts/a/?theme=classic-firefly&keep=1#h2",
				random: 0.77,
				source: "swup",
				index: 5,
			});
			h.setSwupLocation(targetHref);

			// User manually switches theme BEFORE content:replace commits the new route
			const status =
				await h.state.switchHomeThemeWithStatus("theme-ocean-soda");
			assert.equal(status, "switched");
			assert.equal(
				h.replaceStateCalls.length,
				0,
				"must not replaceState on speculative URL before content:replace commits",
			);
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"local-user",
			);
			assert.ok(
				selectionStoreMod.getCommittedThemeMeta().intentSeq > seqAtVisitStart,
			);

			// Now content:replace runs syncHomeThemeForRoute
			selectionStoreMod.bumpPageInstance();
			h.state.syncHomeThemeForRoute(
				"/posts/a/?theme=classic-firefly&keep=1#h2",
				{ intentSeqAtVisitStart: seqAtVisitStart },
			);

			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");
			assert.equal(h.attrs.get("data-home-theme"), "theme-ocean-soda");
			assert.equal(h.replaceStateRecords.length, 1);
			assert.equal(
				h.fakeLocation.href,
				"https://example.com/posts/a/?keep=1#h2",
			);
			assert.equal(selectionStoreMod.getCommittedSearch(), "?keep=1");
			const stateAfterSwap = h.getHistoryState() as Record<string, unknown>;
			assert.equal(stateAfterSwap.url, "/posts/a/?keep=1#h2");
			assert.equal(stateAfterSwap.index, 5);
			assert.equal(
				h.getSwupLocation()?.href,
				"https://example.com/posts/a/?keep=1#h2",
			);
		} finally {
			h.cleanup();
		}
	});

	it("Counterexample 2b (R-C03-B3A P1-1 & P1-2): unified decision truth table for unchanged local click, cross-tab storage sync, failed switch, local-then-storage, and async external boundary", async () => {
		// Sub-case A: user re-clicks currently active theme ("unchanged") mid-visit -> marks local-user commit & strips conflicting ?theme=
		const hA = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("macaron-journal", "init", 0);
			hA.attrs.set("data-home-theme", "macaron-journal");
			hA.attrs.set("data-site-theme", "macaron-journal");

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			const targetHref =
				"https://example.com/posts/b/?theme=classic-firefly&k=2#top";
			hA.fakeLocation.setHref(targetHref);
			hA.setHistoryState({
				url: "/posts/b/?theme=classic-firefly&k=2#top",
				random: 0.11,
				source: "swup",
				index: 2,
			});
			hA.setSwupLocation(targetHref);

			const unchangedStatus =
				await hA.state.switchHomeThemeWithStatus("macaron-journal");
			assert.equal(unchangedStatus, "unchanged");
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"local-user",
			);
			assert.ok(
				selectionStoreMod.getCommittedThemeMeta().intentSeq > seqAtVisitStart,
			);

			hA.state.syncHomeThemeForRoute(
				"/posts/b/?theme=classic-firefly&k=2#top",
				{ intentSeqAtVisitStart: seqAtVisitStart },
			);
			assert.equal(selectionStoreMod.getCommittedThemeId(), "macaron-journal");
			assert.equal(hA.replaceStateRecords.length, 1);
			assert.equal(
				hA.fakeLocation.href,
				"https://example.com/posts/b/?k=2#top",
			);
			assert.equal(
				(hA.getHistoryState() as Record<string, unknown>).url,
				"/posts/b/?k=2#top",
			);
		} finally {
			hA.cleanup();
		}

		// Sub-case B (P1-1 Link B): cross-tab storage sync (skipPersist: true) mid-visit is NOT a local active choice ->
		// explicit ?theme=classic-firefly link applies cleanly (zero URL-DOM split and zero replaceState for skipPersist)
		const hB = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("macaron-journal", "init", 0);
			hB.attrs.set("data-home-theme", "macaron-journal");
			hB.attrs.set("data-site-theme", "macaron-journal");
			hB.shellDataStoreState.data = { posts: [] };
			hB.shellDataStoreState.hasFullSlices = true;
			hB.shellDataStoreState.status = "ready";

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			const targetHref = "https://example.com/posts/c/?theme=classic-firefly";
			hB.fakeLocation.setHref(targetHref);
			hB.setHistoryState({
				url: "/posts/c/?theme=classic-firefly",
				random: 0.22,
				source: "swup",
				index: 3,
			});

			hB.state.syncThemeSelectionFromStorageEvent("theme-ocean-soda");
			await new Promise((r) => setTimeout(r, 15));
			assert.equal(selectionStoreMod.getCommittedThemeId(), "theme-ocean-soda");
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"storage-sync",
				"cross-tab skipPersist storage sync must record source='storage-sync', not 'local-user'",
			);

			hB.state.syncHomeThemeForRoute("/posts/c/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.equal(
				selectionStoreMod.getCommittedThemeId(),
				"classic-firefly",
				"explicit ?theme= link must not split URL vs DOM after passive cross-tab storage sync",
			);
			assert.equal(hB.attrs.get("data-home-theme"), "classic-firefly");
			assert.equal(
				hB.replaceStateCalls.length,
				0,
				"passive cross-tab sync must never trigger replaceState on URL",
			);
		} finally {
			hB.cleanup();
		}

		// Sub-case C (P1-1 Link A): failed local switch mid-visit clears activeLocalThemeIntentSeq ->
		// explicit ?theme=classic-firefly link applies cleanly with ZERO URL-DOM split
		const hC = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("macaron-v01", "init", 0);
			hC.attrs.set("data-home-theme", "macaron-v01");
			hC.attrs.set("data-site-theme", "macaron-v01");
			hC.setEnsureShellDataResult(null);

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			const targetHref = "https://example.com/posts/d/?theme=classic-firefly";
			hC.fakeLocation.setHref(targetHref);
			hC.setHistoryState({
				url: "/posts/d/?theme=classic-firefly",
				random: 0.33,
				source: "swup",
				index: 4,
			});

			const failStatus =
				await hC.state.switchHomeThemeWithStatus("macaron-journal");
			assert.equal(failStatus, "failed");
			assert.equal(selectionStoreMod.getActiveLocalThemeIntentSeq(), null);
			assert.equal(selectionStoreMod.getCommittedThemeMeta().source, "init");

			hC.state.syncHomeThemeForRoute("/posts/d/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.equal(
				selectionStoreMod.getCommittedThemeId(),
				"classic-firefly",
				"failed local switch must not block explicit ?theme= link and leave URL-DOM mismatch",
			);
			assert.equal(hC.attrs.get("data-home-theme"), "classic-firefly");
			assert.equal(
				hC.replaceStateCalls.length,
				0,
				"failed switch must not trigger replaceState on URL",
			);
		} finally {
			hC.cleanup();
		}

		// Sub-case D (P1-1 Link C): local commit THEN cross-tab storage sync before content:replace ->
		// latest committed source is storage-sync, so content:replace must NOT strip URL for stale local seq
		const hD = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("macaron-journal", "init", 0);
			hD.attrs.set("data-home-theme", "macaron-journal");
			hD.attrs.set("data-site-theme", "macaron-journal");
			hD.shellDataStoreState.data = { posts: [] };
			hD.shellDataStoreState.hasFullSlices = true;
			hD.shellDataStoreState.status = "ready";

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			const targetHref =
				"https://example.com/posts/f/?theme=classic-firefly&keep=1";
			hD.fakeLocation.setHref(targetHref);
			hD.setHistoryState({
				url: "/posts/f/?theme=classic-firefly&keep=1",
				random: 0.44,
				source: "swup",
				index: 5,
			});

			assert.equal(
				await hD.state.switchHomeThemeWithStatus("theme-ocean-soda"),
				"switched",
			);
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"local-user",
			);
			hD.state.syncThemeSelectionFromStorageEvent("macaron-v01");
			await new Promise((r) => setTimeout(r, 15));
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"storage-sync",
			);

			hD.state.syncHomeThemeForRoute("/posts/f/?theme=classic-firefly&keep=1", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.equal(
				hD.replaceStateCalls.length,
				0,
				"cross-tab storage-sync superseding local commit must not trigger replaceState",
			);
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
		} finally {
			hD.cleanup();
		}

		// Sub-case E (P1-2 / C-7): async external boundary (non-fromRouteSync) MUST commit with source='external-url', NOT 'local-user'
		const hE = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("classic-firefly", "init", 0);
			hE.attrs.set("data-home-theme", "classic-firefly");
			hE.attrs.set("data-site-theme", "classic-firefly");

			let resolveShellE!: (val: Record<string, unknown> | null) => void;
			hE.setEnsureShellDataFactory(
				() =>
					new Promise<Record<string, unknown> | null>((res) => {
						resolveShellE = res;
					}),
			);

			const seqBeforeExternal = selectionStoreMod.getSelectionIntentSeq();
			// Cold-start / non-Swup popstate boundary (fromRouteSync omitted) triggers async switch
			hE.state.applyExternalThemeBoundary("/archive/?theme=macaron-journal");
			assert.equal(
				selectionStoreMod.getActiveLocalThemeIntentSeq(),
				null,
				"async external boundary must NOT mark activeLocalThemeIntentSeq",
			);

			resolveShellE({ posts: [] });
			await new Promise((r) => setTimeout(r, 15));
			assert.equal(selectionStoreMod.getCommittedThemeId(), "macaron-journal");
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"external-url",
				"async external boundary must commit with source='external-url' (C-7)",
			);

			// Subsequent soft-nav using seqBeforeExternal must NOT mistake that external boundary for a local choice
			const nextHref = "https://example.com/posts/g/?theme=classic-firefly";
			hE.fakeLocation.setHref(nextHref);
			hE.setHistoryState({
				url: "/posts/g/?theme=classic-firefly",
				random: 0.55,
				source: "swup",
				index: 6,
			});
			hE.state.syncHomeThemeForRoute("/posts/g/?theme=classic-firefly", {
				intentSeqAtVisitStart: seqBeforeExternal,
			});
			assert.equal(selectionStoreMod.getCommittedThemeId(), "classic-firefly");
			assert.equal(hE.replaceStateCalls.length, 0);
		} finally {
			hE.cleanup();
		}
	});

	it("Counterexample 2c (C-7 decoupled flag): late async local switch committing AFTER content:replace strips ?theme= and updates Swup state.url", async () => {
		const h = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("classic-firefly");
			h.attrs.set("data-home-theme", "classic-firefly");
			h.attrs.set("data-site-theme", "classic-firefly");

			let resolveShell!: (val: Record<string, unknown> | null) => void;
			h.setEnsureShellDataFactory(
				() =>
					new Promise<Record<string, unknown> | null>((res) => {
						resolveShell = res;
					}),
			);

			const seqAtVisitStart = selectionStoreMod.getSelectionIntentSeq();
			const targetHref =
				"https://example.com/posts/e/?theme=classic-firefly&p=1#end";
			h.fakeLocation.setHref(targetHref);
			h.setHistoryState({
				url: "/posts/e/?theme=classic-firefly&p=1#end",
				random: 0.88,
				source: "swup",
				index: 6,
			});
			h.setSwupLocation(targetHref);

			// User clicks macaron-journal mid-visit; shell data is still in flight
			const pendingSwitch =
				h.state.switchHomeThemeWithStatus("macaron-journal");

			// content:replace arrives FIRST while pendingSwitch has NOT committed yet
			selectionStoreMod.bumpPageInstance();
			h.state.syncHomeThemeForRoute("/posts/e/?theme=classic-firefly&p=1#end", {
				intentSeqAtVisitStart: seqAtVisitStart,
			});
			assert.equal(
				h.replaceStateCalls.length,
				0,
				"content:replace must not strip ?theme= before pending local switch commits",
			);

			// Now late async local switch resolves and commits cross-page
			resolveShell({ posts: [] });
			const lateStatus = await pendingSwitch;
			assert.equal(lateStatus, "switched");
			assert.equal(selectionStoreMod.getCommittedThemeId(), "macaron-journal");
			assert.equal(
				selectionStoreMod.getCommittedThemeMeta().source,
				"local-user",
			);
			assert.ok(
				selectionStoreMod.getCommittedThemeMeta().intentSeq > seqAtVisitStart,
				"cross-page local user commit must record local-user meta (C-7)",
			);
			assert.equal(h.replaceStateRecords.length, 1);
			assert.equal(h.fakeLocation.href, "https://example.com/posts/e/?p=1#end");
			assert.equal(
				(h.getHistoryState() as Record<string, unknown>).url,
				"/posts/e/?p=1#end",
			);
			assert.equal(
				h.getSwupLocation()?.href,
				"https://example.com/posts/e/?p=1#end",
			);
			const themeEv = h.dispatchedEvents.find(
				(ev) => ev.type === themesRegistryMod.SITE_THEME_CHANGE_EVENT,
			);
			assert.equal(
				(themeEv?.detail as { fromCrossPageCommit?: boolean } | undefined)
					?.fromCrossPageCommit,
				true,
			);
		} finally {
			h.cleanup();
		}
	});

	it("defers same-path different-search Swup popstate in themeRuntime.svelte.ts to Swup content:replace while handling non-Swup popstate", () => {
		const runtimePath = path.join(
			ROOT,
			"src/components/home-themes/services/themeRuntime.svelte.ts",
		);
		const rawSrc = fs.readFileSync(runtimePath, "utf8");
		const jsModule = ts.transpileModule(rawSrc, {
			compilerOptions: {
				module: ts.ModuleKind.ESNext,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText;
		const compiled = compileModule(jsModule, {
			filename: runtimePath,
			generate: "client",
		});
		const cjsCode = ts.transpileModule(compiled.js.code, {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText;

		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDocument = g.document;
		const origRuntimeSymbol = (g as Record<symbol, unknown>)[
			Symbol.for("lengxi.themeRuntime.v2")
		];
		const origHandlesSymbol = (g as Record<symbol, unknown>)[
			Symbol.for("lengxi.themeRuntimeHandles.v1")
		];

		let winHref = "https://example.com/archive/?theme=macaron-journal";
		const winListeners = new Map<string, Set<(ev: unknown) => void>>();
		const docListeners = new Map<string, Set<(ev: unknown) => void>>();
		const boundaryCalls: string[] = [];
		const attrs = new Map<string, string>();
		const classes = new Set<string>();

		const fakeWindow = {
			swup: { location: new FakeSwupLocation(winHref) },
			location: {
				get href() {
					return winHref;
				},
				get pathname() {
					return new URL(winHref).pathname;
				},
				get search() {
					return new URL(winHref).search;
				},
			},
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
			dispatchEvent: () => true,
		};
		const fakeDocument = {
			documentElement: {
				getAttribute: (k: string) => attrs.get(k) ?? null,
				setAttribute: (k: string, v: string) => {
					attrs.set(k, v);
				},
				classList: {
					contains: (c: string) => classes.has(c),
				},
			},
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

		try {
			delete (g as Record<symbol, unknown>)[
				Symbol.for("lengxi.themeRuntime.v2")
			];
			delete (g as Record<symbol, unknown>)[
				Symbol.for("lengxi.themeRuntimeHandles.v1")
			];
			g.window = fakeWindow;
			g.document = fakeDocument;
			selectionStoreMod.getSelectionCoordinator().resetForTests();

			const families = [FIREFLY_FAMILY, MACARON_FAMILY];
			const options = PUBLIC_THEME_DECLARATIONS.map((decl) => {
				const fam =
					families.find((f) => f.id === decl.family) ?? MACARON_FAMILY;
				return {
					...decl,
					chromeHost: fam.chromeHost,
					hasCustomHomeFeed: fam.hasCustomHomeFeed,
				};
			});

			const modExports: Record<string, unknown> = {};
			const modObj = { exports: modExports };
			let resetScrollLockCalls = 0;
			const customRequire = (spec: string) => {
				switch (spec) {
					case "svelte":
						return { untrack: <T>(fn: () => T) => fn() };
					case "svelte/internal/client":
						return svelteClient;
					case "@/constants/constants":
						return { DARK_MODE: "dark", LIGHT_MODE: "light" };
					case "@/core/pageDescriptor":
						return pageDescriptorMod;
					case "@/core/selectionStore":
						return selectionStoreMod;
					case "@/core/siteActions":
						return {
							siteActions: { openSearch: () => {}, closeSearch: () => {} },
						};
					case "@/core/siteOverlayState.svelte":
						return {
							acquireDocumentScrollLock: () => () => {},
							resetDocumentScrollLocks: () => {
								resetScrollLockCalls += 1;
							},
							showSiteOverlayToast: () => {},
						};
					case "@/core/themeResolver":
						return themeResolverMod;
					case "@/utils/setting-utils":
						return { setTheme: () => {} };
					case "../macaron/motionPrefs":
						return {
							applyMotionPrefsToDom: () => {},
							clearMotionPrefsFromDom: () => {},
							readMotionPrefs: () => ({}),
						};
					case "../macaron/musicStore.svelte":
						return {
							createMusicBridge: () => ({
								state: { playlist: [] },
								mount: () => () => {},
							}),
						};
					case "../macaron/zakkaSfx":
						return {
							loadZakkaSfxEnabled: () => false,
							playZakkaSfx: () => {},
							setZakkaSfxEnabled: () => {},
						};
					case "../registry":
						return {
							DEFAULT_HOME_THEME: "macaron-journal",
							getCachedThemeSkin: () => null,
							getHomeThemeMeta: (id: string) =>
								options.find((o) => o.id === id) ?? options[0],
							getRuntimeFamilyDefinitions: () => families,
							HOME_THEME_CHANGE_EVENT:
								themesRegistryMod.SITE_THEME_CHANGE_EVENT,
							loadThemeSkin: async () => null,
						};
					case "../state":
						return {
							applyExternalThemeBoundary: (url: string) => {
								boundaryCalls.push(url);
								return "macaron-journal";
							},
							ensureThemeStorageSyncListener: () => {},
							getStoredHomeTheme: () => "macaron-journal",
							HOME_THEME_ROUTE_SYNC_EVENT:
								themesRegistryMod.SITE_THEME_ROUTE_SYNC_EVENT,
							readDeclaredPageHintFromDom: () => undefined,
							syncThemeSelectionFromExternalBoundary: () => "macaron-journal",
						};
					default:
						throw new Error(`Unexpected require in themeRuntime test: ${spec}`);
				}
			};

			const fn = vm.runInThisContext(
				`(function(exports, require, module) { ${cjsCode}\n})`,
			);
			fn(modExports, customRequire, modObj);

			const runtimeMod = modObj.exports as {
				retainThemeEnvSync: () => () => void;
			};
			const release = runtimeMod.retainThemeEnvSync();
			// R-C04-B2A-CORE-R2 OFF-LIST P1-1: dispatching swup:content:replace to compiled retainThemeEnvSync MUST NOT invoke blanket resetDocumentScrollLocks()
			const swupHandlers = Array.from(
				docListeners.get("swup:content:replace") ?? [],
			);
			assert.equal(swupHandlers.length, 1);
			for (const hSwup of swupHandlers) hSwup({});
			assert.equal(
				resetScrollLockCalls,
				0,
				"compiled retainThemeEnvSync onSwupSync must NOT call blanket resetDocumentScrollLocks() (R-C04-B2A-CORE-R2 P1-1)",
			);
			const popHandlers = Array.from(winListeners.get("popstate") ?? []);
			assert.equal(popHandlers.length, 1);
			const firePopState = (state: unknown) => {
				for (const handler of popHandlers) {
					handler({ state });
				}
			};

			// Case A: same-path different-search Swup popstate (swup.location.url !== currentSwupUrl) -> MUST defer to Swup content:replace!
			winHref = "https://example.com/archive/?theme=classic-firefly";
			firePopState({
				source: "swup",
				url: "/archive/?theme=classic-firefly",
				random: 0.5,
			});
			assert.deepEqual(
				boundaryCalls,
				[],
				"Swup-owned same-path different-search popstate must defer to Swup content:replace",
			);
			assert.equal(
				selectionStoreMod.getCommittedSearch(),
				"?theme=macaron-journal",
				"committedSearch must remain unchanged before Swup content:replace commits",
			);

			// Case B (P1-3 Link A): pure #hash popstate (same path AND same search) -> MUST NOT replay applyExternalThemeBoundary
			winHref = "https://example.com/archive/?theme=macaron-journal#sec-1";
			firePopState({
				source: "swup",
				url: "/archive/?theme=macaron-journal#sec-1",
				random: 0.51,
			});
			assert.deepEqual(
				boundaryCalls,
				[],
				"pure #hash popstate must never replay stale ?theme= boundary",
			);

			// Case C (P1-3 Link B): Swup isSameResolvedUrl early-exit (swup.location.url === currentSwupUrl while committedSearch lagged behind) -> handled immediately without double-miss!
			winHref = "https://example.com/archive/?theme=classic-firefly";
			fakeWindow.swup.location = new FakeSwupLocation(winHref);
			firePopState({
				source: "swup",
				url: "/archive/?theme=classic-firefly",
				random: 0.52,
			});
			assert.deepEqual(
				boundaryCalls,
				["/archive/?theme=classic-firefly"],
				"when swup.location.url already equals currentSwupUrl, onPopState must settle boundary instead of double-missing",
			);
			assert.equal(
				selectionStoreMod.getCommittedSearch(),
				"?theme=classic-firefly",
			);

			// Case D: cross-path popstate -> still deferred to Swup content:replace
			winHref = "https://example.com/posts/other/?theme=classic-firefly";
			firePopState({
				source: "swup",
				url: "/posts/other/?theme=classic-firefly",
			});
			assert.deepEqual(boundaryCalls, ["/archive/?theme=classic-firefly"]);
			assert.equal(selectionStoreMod.getCommittedPathname(), "/archive/");

			// Case E: non-Swup same-path different-search popstate (Swup skips it) -> handled immediately
			winHref = "https://example.com/archive/?theme=theme-ocean-soda";
			firePopState({ custom: true });
			assert.deepEqual(boundaryCalls, [
				"/archive/?theme=classic-firefly",
				"/archive/?theme=theme-ocean-soda",
			]);
			assert.equal(
				selectionStoreMod.getCommittedSearch(),
				"?theme=theme-ocean-soda",
			);

			release();
		} finally {
			selectionStoreMod.getSelectionCoordinator().resetForTests();
			if (origWindow === undefined) delete g.window;
			else g.window = origWindow;
			if (origDocument === undefined) delete g.document;
			else g.document = origDocument;
			if (origRuntimeSymbol === undefined) {
				delete (g as Record<symbol, unknown>)[
					Symbol.for("lengxi.themeRuntime.v2")
				];
			} else {
				(g as Record<symbol, unknown>)[Symbol.for("lengxi.themeRuntime.v2")] =
					origRuntimeSymbol;
			}
			if (origHandlesSymbol === undefined) {
				delete (g as Record<symbol, unknown>)[
					Symbol.for("lengxi.themeRuntimeHandles.v1")
				];
			} else {
				(g as Record<symbol, unknown>)[
					Symbol.for("lengxi.themeRuntimeHandles.v1")
				] = origHandlesSymbol;
			}
		}
	});

	it("R03 Batch 3b-Core (F09/F10/C-2/C-8a): enforces single alignment owner, same-page history consumption, offscreen /3/ zero-scroll handoff, and C-2 visit:start historyIndex isolation", async () => {
		// 1. Switching from Firefly home (/ with visible post-08) into custom home feed (macaron-journal)
		//    must NOT perform competing window.scrollTo in state.ts and MUST mark current page history consumed (C-8a)
		const h1 = createStateRuntimeHarness("https://example.com/");
		try {
			selectionStoreMod.setCommittedPathname("/");
			selectionStoreMod.setCommittedThemeId("classic-firefly", "init", 0);
			h1.attrs.set("data-home-theme", "classic-firefly");
			h1.attrs.set("data-site-theme", "classic-firefly");
			h1.shellDataStoreState.data = { posts: [] };
			h1.shellDataStoreState.hasFullSlices = true;
			h1.shellDataStoreState.status = "ready";
			h1.setLoadComponentResult({ mockComp: true });
			h1.cachedComponents.add("macaron-journal");
			h1.setScrollY(620);

			// Seed an unconsumed history entry on current page instance 1
			homeFeedStateMod.saveHomeFeedHistoryEntry({
				historyIndex: 2,
				pathname: "/",
				familyId: "macaron",
				page: 3,
				selectedCategory: null,
				selectedTag: null,
				sortBy: "latest",
				viewMode: "list",
				anchorPostId: "post-15",
				anchorOffsetPx: 120,
			});
			homeFeedStateMod.setCurrentHomeFeedNavigation({
				pageInstanceId: 1,
				entryReason: "history",
				historyIndex: 2,
			});

			// Inject a visible post-08 card into document
			const docObj = (globalThis as Record<string, unknown>).document as {
				querySelectorAll: (sel: string) => unknown[];
			};
			docObj.querySelectorAll = (sel: string) =>
				sel === "[data-post-id]"
					? [
							{
								getAttribute: (name: string) =>
									name === "data-post-id" ? "post-08" : null,
								getBoundingClientRect: () => ({
									top: 180,
									bottom: 380,
									width: 320,
									height: 200,
								}),
							},
						]
					: [];

			const status =
				await h1.state.switchHomeThemeWithStatus("macaron-journal");
			assert.equal(status, "switched");
			assert.equal(
				homeFeedStateMod.getCurrentHomeFeedNavigation().historyEntryConsumed,
				true,
				"same-page theme switch must mark historyEntryConsumed=true (C-8a)",
			);
			assert.equal(
				homeFeedStateMod.consumeHomeFeedHistoryEntryForPage(1, "/", "macaron"),
				null,
			);
			const pending = homeFeedStateMod.peekPendingThemeSwitchAnchor();
			assert.ok(pending);
			assert.equal(pending.postId, "post-08");
			assert.equal(pending.relativeOffsetPx, 180);
			assert.deepEqual(
				h1.scrollToCalls,
				[],
				"state.ts must cede sole alignment ownership to custom home feed when pending anchor has numeric offset (F10)",
			);
		} finally {
			h1.cleanup();
		}

		// 2. Switching from /3/ at scrollY=0 (all cards offscreen under Hero) into macaron-journal
		//    captures first post ID with relativeOffsetPx=null for page conversion ONLY and zero scrollTo
		const h2 = createStateRuntimeHarness("https://example.com/3/");
		try {
			selectionStoreMod.setCommittedPathname("/3/");
			selectionStoreMod.setCommittedThemeId("classic-firefly", "init", 0);
			h2.attrs.set("data-home-theme", "classic-firefly");
			h2.attrs.set("data-site-theme", "classic-firefly");
			h2.shellDataStoreState.data = { posts: [] };
			h2.shellDataStoreState.hasFullSlices = true;
			h2.shellDataStoreState.status = "ready";
			h2.setLoadComponentResult({ mockComp: true });
			h2.cachedComponents.add("macaron-journal");
			h2.setScrollY(0);

			const docObj = (globalThis as Record<string, unknown>).document as {
				querySelectorAll: (sel: string) => unknown[];
			};
			docObj.querySelectorAll = (sel: string) =>
				sel === "[data-post-id]"
					? [
							{
								getAttribute: (name: string) =>
									name === "data-post-id" ? "post-21" : null,
								getBoundingClientRect: () => ({
									top: 980,
									bottom: 1180,
									width: 320,
									height: 200,
								}),
							},
						]
					: [];

			const status =
				await h2.state.switchHomeThemeWithStatus("macaron-journal");
			assert.equal(status, "switched");
			const pending = homeFeedStateMod.peekPendingThemeSwitchAnchor();
			assert.ok(pending);
			assert.equal(pending.postId, "post-21");
			assert.equal(pending.relativeOffsetPx, null);
			assert.deepEqual(h2.scrollToCalls, []);
		} finally {
			h2.cleanup();
		}

		// 3. Static C-2 & F09 guard on swup-transitions.ts: visit:start MUST write to leavingNav.historyIndex, NEVER window.history.state?.index
		const swupSrc = fs.readFileSync(
			path.join(ROOT, "src/utils/swup-transitions.ts"),
			"utf8",
		);
		const visitStartBlock = swupSrc.match(
			/window\.swup\.hooks\.on\(\s*"visit:start",[\s\S]*?window\.swup\.hooks\.on\(\s*"animation:out:start"/,
		);
		assert.ok(visitStartBlock);
		const visitStartCode = visitStartBlock[0]
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.equal(
			visitStartCode.includes("getCurrentHomeFeedNavigation()"),
			true,
			"visit:start must read tracked leavingNav from homeFeedState (C-2)",
		);
		assert.equal(visitStartCode.includes("patchHomeFeedHistoryAnchor("), true);
		assert.equal(
			visitStartCode.includes("window.history.state") ||
				visitStartCode.includes("readWindowHistoryIndex"),
			false,
			"visit:start must NEVER read window.history.state.index (already swapped on popstate, C-2)",
		);

		// 4. R-C03-B3B-CORE P0-1 & P1-1 & P2-1 guards on swup-transitions.ts:
		//    hooks.replace("content:replace") commits bumpPageInstance + setCurrentHomeFeedNavigation + setCommittedPathname
		//    synchronously right after defaultHandler (0 microtask gap ahead of cached <astro-island> hydration),
		//    and registerSwupHooks recalibrates initial historyIndex on swup:enable.
		const swupCode = swupSrc
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/\/\/[^\n]*/g, "");
		assert.equal(
			swupCode.includes('window.swup.hooks.replace(\n\t\t"content:replace",'),
			true,
			"swup-transitions must register hooks.replace('content:replace') to advance navigation state at 0-microtask gap (P0-1)",
		);
		const replaceBlock = swupCode.match(
			/window\.swup\.hooks\.replace\(\s*"content:replace",[\s\S]*?return result;\s*\},?\s*\);/,
		);
		assert.ok(replaceBlock);
		assert.ok(
			replaceBlock[0].indexOf("defaultHandler(visit, args)") > -1 &&
				replaceBlock[0].indexOf("defaultHandler(visit, args)") <
					replaceBlock[0].indexOf("commitSwapNavigationState(visit)"),
			"commitSwapNavigationState must run synchronously immediately after defaultHandler(visit, args) succeeds",
		);
		assert.equal(
			swupCode.includes("syncInitialHomeFeedHistoryIndex("),
			true,
			"registerSwupHooks must recalibrate initial historyIndex on swup:enable (P1-1)",
		);
		assert.equal(
			swupCode.includes('visit?.history?.action === "replace"'),
			true,
			"commitSwapNavigationState must forward historyAction='replace' to preserve browser Forward stack (P2-1)",
		);

		// 5. Runtime microtask race verification executing real compiled swup-transitions.ts:
		//    proves cached <astro-island> hydrating at microtask 2 ALREADY sees bumped pageInstanceId,
		//    history entryReason/historyIndex, and committedPathname BEFORE hooks.on("content:replace") at microtask 15,
		//    while a throwing defaultHandler advances nothing, and delayed swup:enable recalibrates initial historyIndex.
		const swupTranspiled = ts.transpileModule(swupSrc, {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText;

		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDocument = g.document;
		try {
			selectionStoreMod.getSelectionCoordinator().resetForTests();
			homeFeedStateMod.resetHomeFeedState();

			const hookOnHandlers = new Map<
				string,
				Array<(...a: unknown[]) => unknown>
			>();
			const hookBeforeHandlers = new Map<
				string,
				Array<(...a: unknown[]) => unknown>
			>();
			const hookReplaceHandlers = new Map<
				string,
				(...a: unknown[]) => unknown
			>();
			const docListeners = new Map<string, Set<(...a: unknown[]) => void>>();
			const winListeners = new Map<string, Set<(...a: unknown[]) => void>>();
			const classSet = new Set<string>();
			let currentHistState: unknown = null;
			let currentWinPath = "/3/";

			const mockSwup = {
				currentHistoryIndex: 3,
				hooks: {
					before: (name: string, fn: (...a: unknown[]) => unknown) => {
						const arr = hookBeforeHandlers.get(name) ?? [];
						arr.push(fn);
						hookBeforeHandlers.set(name, arr);
					},
					on: (name: string, fn: (...a: unknown[]) => unknown) => {
						const arr = hookOnHandlers.get(name) ?? [];
						arr.push(fn);
						hookOnHandlers.set(name, arr);
					},
					replace: (name: string, fn: (...a: unknown[]) => unknown) => {
						hookReplaceHandlers.set(name, fn);
					},
				},
			};

			const fakeDocEl = {
				classList: {
					add: (c: string) => classSet.add(c),
					remove: (c: string) => classSet.delete(c),
					toggle: (c: string, force?: boolean) => {
						const next = force ?? !classSet.has(c);
						if (next) classSet.add(c);
						else classSet.delete(c);
						return next;
					},
					contains: (c: string) => classSet.has(c),
				},
				hasAttribute: () => false,
				getAttribute: () => null,
				setAttribute: () => {},
				style: { setProperty: () => {}, removeProperty: () => {} },
			};

			const fakeWin: Record<string, unknown> = {
				location: {
					get pathname() {
						return currentWinPath;
					},
					search: "",
					href: "https://example.com/3/",
				},
				history: {
					get state() {
						return currentHistState;
					},
				},
				innerWidth: 1280,
				innerHeight: 800,
				scrollTo: () => {},
				setTimeout,
				clearTimeout,
				addEventListener: (t: string, fn: (...a: unknown[]) => void) => {
					const s = winListeners.get(t) ?? new Set();
					s.add(fn);
					winListeners.set(t, s);
				},
				removeEventListener: (t: string, fn: (...a: unknown[]) => void) => {
					winListeners.get(t)?.delete(fn);
				},
				dispatchEvent: () => true,
			};

			const fakeDoc = {
				documentElement: fakeDocEl,
				body: {
					classList: { toggle: () => false, remove: () => {} },
				},
				getElementById: () => null,
				querySelector: () => null,
				querySelectorAll: () => [],
				addEventListener: (t: string, fn: (...a: unknown[]) => void) => {
					const s = docListeners.get(t) ?? new Set();
					s.add(fn);
					docListeners.set(t, s);
				},
				removeEventListener: (t: string, fn: (...a: unknown[]) => void) => {
					docListeners.get(t)?.delete(fn);
				},
				dispatchEvent: () => true,
			};

			g.window = fakeWin;
			g.document = fakeDoc;

			const modExports: Record<string, unknown> = {};
			const modObj = { exports: modExports };
			const fn = vm.runInThisContext(
				`(function(exports, require, module) { ${swupTranspiled}\n})`,
			);
			fn(
				modExports,
				(spec: string) => {
					switch (spec) {
						case "@/components/home-themes/registry":
							return {
								getHomeThemeMeta: () => ({
									family: "macaron",
									chromeHost: "persistent-slots",
									hasCustomHomeFeed: true,
								}),
								HOME_THEME_CHANGE_EVENT:
									themesRegistryMod.SITE_THEME_CHANGE_EVENT,
							};
						case "@/components/home-themes/routes":
							return { isCustomThemeRoute: () => true };
						case "@/components/home-themes/state":
							return {
								getStoredHomeTheme: () => "macaron-journal",
								readDeclaredPageHintFromDom: () => undefined,
								syncHomeThemeForRoute: () => {},
							};
						case "@/components/pages/chat/chatAppearance":
							return {
								applyChatAppearanceToDocument: () => {},
								clearChatAppearanceFromDocument: () => {},
								loadChatAppearanceSettings: () => ({}),
							};
						case "@/config":
							return {
								expressiveCodeConfig: { darkTheme: "d", lightTheme: "l" },
								navbarMode: "fixed",
								siteConfig: { themeColor: { defaultMode: "light" } },
							};
						case "@/core/homeFeedState":
							return homeFeedStateMod;
						case "@/core/pageDescriptor":
							return pageDescriptorMod;
						case "@/core/selectionStore":
							return selectionStoreMod;
						case "@/core/siteActions":
							return {
								closeAllSiteOverlays: () => {},
								resetSiteChromeInert: () => {},
								reclaimDisconnectedSiteModalHandles: () => 0,
							};
						case "@/core/swupVisitGuard":
							return {
								createSwupVisitTracker,
								SWUP_VISIT_ROLLBACK_EVENT,
							};
						case "@/utils/color-extract-utils":
							return { applyCurrentWallpaperHue: async () => {} };
						case "@/utils/content-overflow-utils":
							return { scheduleContentOverflowEnhancements: () => {} };
						case "@/utils/floating-panel-utils":
							return { initializeFloatingPanels: () => {} };
						case "@/utils/fullscreen-wallpaper-utils":
							return {
								syncFullscreenBlur: () => {},
								syncFullscreenOverlays: () => {},
								updateFullscreenTitleParallax: () => {},
							};
						case "@/utils/grid-layout-utils":
							return {
								updateMainGridCols: () => {},
								updateSidebarComponentsVisibility: () => {},
							};
						case "@/utils/scroll-utils":
							return {
								revealClassicNavbarAndSyncScroll: () => {},
								scrollFunction: () => {},
								syncLastScrollTop: () => {},
							};
						case "@/utils/setting-utils":
							return {
								getDefaultHue: () => 250,
								getPresetHueForWallpaper: () => undefined,
								getStoredBannerCarouselEnabled: () => false,
								getThemeHueMode: () => "preset",
								normalizeWallpaperKey: (s: string) => s,
								safeGetStorageItem: () => null,
								setHue: () => {},
								syncBannerHomeTextVisibility: () => {},
								updateNavbarTransparency: () => {},
							};
						case "@/utils/swup-scroll-transition":
							return {
								cancelCenterContentLeaveAnimation: () => {},
								cancelHeroFlipTransition: () => {},
								cancelSwupNavScroll: () => {},
								captureSwupPreSwapSnapshot: () => null,
								playCenterContentEnterAnimation: () => {},
								playCenterContentLeaveAnimation: () => {},
								runSwupPostSwapScroll: () => {},
								smoothScrollCurrentPageToTop: () => {},
							};
						case "@/utils/url-utils":
							return {
								pathsEqual: (a: string, b: string) =>
									pageDescriptorMod.normalizeRoutePathname(a) ===
									pageDescriptorMod.normalizeRoutePathname(b),
								url: (p: string) => p,
							};
						case "@/utils/icon-loader":
							return { initIconLoader: () => {} };
						default:
							throw new Error(
								`Unexpected require in swup-transitions test: ${spec}`,
							);
					}
				},
				modObj,
			);

			const swupMod = modObj.exports as { setupSwupTransitions: () => void };
			// (a) Cold start before new Swup(): window.swup absent, window.history.state = null -> defaults historyIndex=1
			swupMod.setupSwupTransitions();
			assert.equal(
				homeFeedStateMod.getCurrentHomeFeedNavigation().historyIndex,
				1,
			);
			homeFeedStateMod.saveHomeFeedHistoryEntry({
				historyIndex: 1,
				pathname: "/3/",
				familyId: "macaron",
				page: 5,
				selectedCategory: null,
				selectedTag: null,
				sortBy: "latest",
				viewMode: "list",
				anchorPostId: "post-27",
				anchorOffsetPx: 140,
			});

			// (b) Delayed swup:enable recalibrates initial historyIndex=3 & migrates saved entry from 1 -> 3 (P1-1)
			fakeWin.swup = mockSwup;
			currentHistState = { source: "swup", index: 3, url: "/3/" };
			for (const listener of docListeners.get("swup:enable") ?? []) {
				listener({});
			}
			assert.equal(
				homeFeedStateMod.getCurrentHomeFeedNavigation().historyIndex,
				3,
			);
			assert.equal(homeFeedStateMod.getHomeFeedHistoryEntry(3)?.page, 5);

			// Move forward to /posts/a/ at index 4
			const replaceHook = hookReplaceHandlers.get("content:replace");
			assert.ok(replaceHook);
			const visitForward = {
				to: { url: "/posts/a/" },
				history: { popstate: false, action: "push" },
			};
			currentWinPath = "/posts/a/";
			currentHistState = { source: "swup", index: 4, url: "/posts/a/" };
			replaceHook(visitForward, {}, () => true);
			assert.equal(selectionStoreMod.getCommittedPathname(), "/posts/a/");
			assert.equal(
				homeFeedStateMod.getCurrentHomeFeedNavigation().historyIndex,
				4,
			);

			// (c) Throwing defaultHandler MUST NOT advance pageInstanceId or committedPathname
			const pageBeforeFail = selectionStoreMod.getCurrentPageInstanceId();
			const badVisit = {
				to: { url: "/broken/" },
				history: { popstate: false },
			};
			assert.throws(
				() =>
					replaceHook(badVisit, {}, () => {
						throw new Error("[swup] Container mismatch, aborting");
					}),
				/Container mismatch/,
			);
			assert.equal(
				selectionStoreMod.getCurrentPageInstanceId(),
				pageBeforeFail,
			);
			assert.equal(selectionStoreMod.getCommittedPathname(), "/posts/a/");

			// (d) Back to /3/ (index 3): cached <astro-island> hydrates via microtasks BEFORE hooks.on("content:replace") runs!
			const visitBack = {
				to: { url: "/3/" },
				history: { popstate: true },
			};
			currentWinPath = "/3/";
			currentHistState = { source: "swup", index: 3, url: "/3/" };
			let islandObservedPageId = 0;
			let islandObservedPath = "";
			let islandConsumedPage: number | null = null;
			let islandHydrationPromise: Promise<void> = Promise.resolve();

			replaceHook(visitBack, {}, () => {
				// Simulate <astro-island> connectedCallback queuing cached import hydration microtasks
				islandHydrationPromise = Promise.resolve()
					.then(() => Promise.resolve())
					.then(() => {
						islandObservedPageId = selectionStoreMod.getCurrentPageInstanceId();
						islandObservedPath = selectionStoreMod.getCommittedPathname();
						islandConsumedPage =
							homeFeedStateMod.consumeHomeFeedHistoryEntryForPage(
								islandObservedPageId,
								islandObservedPath,
								"macaron",
							)?.page ?? null;
					});
				return true;
			});

			// Await island hydration BEFORE hooks.on("content:replace") is even invoked!
			await islandHydrationPromise;

			assert.equal(
				islandObservedPageId,
				pageBeforeFail + 1,
				"cached <astro-island> must already see bumped pageInstanceId before hooks.on('content:replace') (P0-1)",
			);
			assert.equal(islandObservedPath, "/3/");
			assert.equal(
				islandConsumedPage,
				5,
				"cached <astro-island> onMount must successfully consume history page 5 on Back (P0-1)",
			);

			// Late hooks.on("content:replace") runs afterwards and MUST NOT double-bump pageInstanceId
			const onReplaceHandlers = hookOnHandlers.get("content:replace") ?? [];
			for (const h of onReplaceHandlers) {
				h(visitBack);
			}
			assert.equal(
				selectionStoreMod.getCurrentPageInstanceId(),
				pageBeforeFail + 1,
				"hooks.on('content:replace') must not double-bump pageInstanceId already committed by hooks.replace",
			);
			await Promise.resolve();

			// (e) R-C03-B3B-CORE-R2 P1-1 regression: real state.ts wired into swup-transitions.ts —
			//     if an in-flight local switch commits & strips ?theme= in the microtask gap between
			//     hooks.replace("content:replace") and hooks.on("content:replace"), hooks.on MUST pass
			//     getCommittedUrl() rather than stale visit.to.url so committedSearch stays "?p=1" (never reverted to "?theme=...&p=1")!
			const hReal = createStateRuntimeHarness("https://example.com/archive/");
			try {
				selectionStoreMod.setCommittedPathname("/archive/");
				selectionStoreMod.setCommittedThemeId("classic-firefly", "init", 0);
				hReal.attrs.set("data-home-theme", "classic-firefly");
				hReal.attrs.set("data-site-theme", "classic-firefly");

				let resolveShellGap!: (val: Record<string, unknown> | null) => void;
				hReal.setEnsureShellDataFactory(
					() =>
						new Promise<Record<string, unknown> | null>((res) => {
							resolveShellGap = res;
						}),
				);

				const gapWin = (globalThis as Record<string, unknown>).window as Record<
					string,
					unknown
				>;
				const gapDoc = (globalThis as Record<string, unknown>)
					.document as Record<string, unknown>;
				const gapHookOn = new Map<
					string,
					Array<(...a: unknown[]) => unknown>
				>();
				const gapHookReplace = new Map<string, (...a: unknown[]) => unknown>();
				const gapSwupObj = {
					get location() {
						return hReal.getSwupLocation();
					},
					currentHistoryIndex: 6,
					hooks: {
						before: () => {},
						on: (name: string, cb: (...a: unknown[]) => unknown) => {
							const arr = gapHookOn.get(name) ?? [];
							arr.push(cb);
							gapHookOn.set(name, arr);
						},
						replace: (name: string, cb: (...a: unknown[]) => unknown) => {
							gapHookReplace.set(name, cb);
						},
					},
				};
				gapWin.setTimeout = () => 1;
				gapWin.clearTimeout = () => {};
				Object.defineProperty(gapWin, "swup", {
					configurable: true,
					get: () => gapSwupObj,
				});
				gapDoc.body = {
					classList: { toggle: () => false, remove: () => {} },
				};
				gapDoc.querySelector = () => null;
				(gapDoc.documentElement as Record<string, unknown>).style = {
					setProperty: () => {},
					removeProperty: () => {},
				};

				const swupExportsGap: Record<string, unknown> = {};
				const swupModGap = { exports: swupExportsGap };
				const fnGap = vm.runInThisContext(
					`(function(exports, require, module) { ${swupTranspiled}\n})`,
				);
				fnGap(
					swupExportsGap,
					(spec: string) => {
						if (spec === "@/components/home-themes/state") {
							return {
								getStoredHomeTheme: hReal.state.getStoredHomeTheme,
								readDeclaredPageHintFromDom: () => undefined,
								syncHomeThemeForRoute: hReal.state.syncHomeThemeForRoute,
							};
						}
						if (spec === "@/components/home-themes/registry") {
							return {
								getHomeThemeMeta: () => ({
									family: "macaron",
									chromeHost: "persistent-slots",
									hasCustomHomeFeed: true,
								}),
								HOME_THEME_CHANGE_EVENT:
									themesRegistryMod.SITE_THEME_CHANGE_EVENT,
							};
						}
						if (spec === "@/components/home-themes/routes") {
							return { isCustomThemeRoute: () => true };
						}
						if (spec === "@/components/pages/chat/chatAppearance") {
							return {
								applyChatAppearanceToDocument: () => {},
								clearChatAppearanceFromDocument: () => {},
								loadChatAppearanceSettings: () => ({}),
							};
						}
						if (spec === "@/config") {
							return {
								expressiveCodeConfig: { darkTheme: "d", lightTheme: "l" },
								navbarMode: "fixed",
								siteConfig: { themeColor: { defaultMode: "light" } },
							};
						}
						if (spec === "@/core/homeFeedState") return homeFeedStateMod;
						if (spec === "@/core/pageDescriptor") return pageDescriptorMod;
						if (spec === "@/core/selectionStore") return selectionStoreMod;
						if (spec === "@/core/siteActions") {
							return {
								closeAllSiteOverlays: () => {},
								resetSiteChromeInert: () => {},
								reclaimDisconnectedSiteModalHandles: () => 0,
							};
						}
						if (spec === "@/core/swupVisitGuard") {
							return {
								createSwupVisitTracker,
								SWUP_VISIT_ROLLBACK_EVENT,
							};
						}
						if (spec === "@/utils/color-extract-utils") {
							return { applyCurrentWallpaperHue: async () => {} };
						}
						if (spec === "@/utils/content-overflow-utils") {
							return { scheduleContentOverflowEnhancements: () => {} };
						}
						if (spec === "@/utils/floating-panel-utils") {
							return { initializeFloatingPanels: () => {} };
						}
						if (spec === "@/utils/fullscreen-wallpaper-utils") {
							return {
								syncFullscreenBlur: () => {},
								syncFullscreenOverlays: () => {},
								updateFullscreenTitleParallax: () => {},
							};
						}
						if (spec === "@/utils/grid-layout-utils") {
							return {
								updateMainGridCols: () => {},
								updateSidebarComponentsVisibility: () => {},
							};
						}
						if (spec === "@/utils/scroll-utils") {
							return {
								revealClassicNavbarAndSyncScroll: () => {},
								scrollFunction: () => {},
								syncLastScrollTop: () => {},
							};
						}
						if (spec === "@/utils/setting-utils") {
							return {
								getDefaultHue: () => 250,
								getPresetHueForWallpaper: () => undefined,
								getStoredBannerCarouselEnabled: () => false,
								getThemeHueMode: () => "preset",
								normalizeWallpaperKey: (s: string) => s,
								safeGetStorageItem: () => null,
								setHue: () => {},
								syncBannerHomeTextVisibility: () => {},
								updateNavbarTransparency: () => {},
							};
						}
						if (spec === "@/utils/swup-scroll-transition") {
							return {
								cancelCenterContentLeaveAnimation: () => {},
								cancelSwupNavScroll: () => {},
								captureSwupPreSwapSnapshot: () => null,
								playCenterContentEnterAnimation: () => {},
								playCenterContentLeaveAnimation: () => {},
								runSwupPostSwapScroll: () => {},
								smoothScrollCurrentPageToTop: () => {},
							};
						}
						if (spec === "@/utils/url-utils") {
							return {
								pathsEqual: (a: string, b: string) =>
									pageDescriptorMod.normalizeRoutePathname(a) ===
									pageDescriptorMod.normalizeRoutePathname(b),
								url: (p: string) => p,
							};
						}
						if (spec === "@/utils/icon-loader") {
							return { initIconLoader: () => {} };
						}
						throw new Error(`Unexpected require in gap test: ${spec}`);
					},
					swupModGap,
				);
				(
					swupModGap.exports as { setupSwupTransitions: () => void }
				).setupSwupTransitions();

				const gapVisit = {
					to: { url: "/posts/e/?theme=classic-firefly&p=1#end" },
					history: { popstate: false, action: "push" },
					animation: {},
					scroll: {},
				};
				// 1. visit:start records intentSeqAtVisitStart=0 & marks visit uncommitted; Swup pushes speculative URL
				for (const vs of gapHookOn.get("visit:start") ?? []) {
					vs(gapVisit);
				}
				assert.equal(
					selectionStoreMod.isSwupVisitUncommitted(),
					true,
					"visit:start must mark Swup visit uncommitted until content:replace (P1-4)",
				);
				// Out-of-order stale visit:end must NOT clear newer active visit's uncommitted flag (P2-1)
				const staleVisitObj = { to: { url: "/old/" } };
				for (const ve of gapHookOn.get("visit:end") ?? []) {
					ve(staleVisitObj);
				}
				assert.equal(
					selectionStoreMod.isSwupVisitUncommitted(),
					true,
					"stale visit:end for non-active visit must NOT clear active visit uncommitted flag (P2-1)",
				);
				const targetHref =
					"https://example.com/posts/e/?theme=classic-firefly&p=1#end";
				hReal.fakeLocation.setHref(targetHref);
				hReal.setHistoryState({
					url: "/posts/e/?theme=classic-firefly&p=1#end",
					random: 0.91,
					source: "swup",
					index: 6,
				});
				hReal.setSwupLocation(targetHref);

				// 2. Mid-visit local user switch starts awaiting shell data
				const inflightLocal =
					hReal.state.switchHomeThemeWithStatus("macaron-journal");

				// 3. hooks.replace("content:replace") commits new route at microtask 0 & clears uncommitted flag immediately
				const gapReplace = gapHookReplace.get("content:replace");
				assert.ok(gapReplace);
				gapReplace(gapVisit, {}, () => true);
				assert.equal(
					selectionStoreMod.isSwupVisitUncommitted(),
					false,
					"commitSwapNavigationState at content:replace must immediately clear uncommitted flag for animatePageIn onMount (P1-4)",
				);

				// 4. Local user switch resolves in the microtask gap BEFORE hooks.on("content:replace") -> strips ?theme=!
				resolveShellGap({ posts: [] });
				assert.equal(await inflightLocal, "switched");
				assert.equal(hReal.fakeLocation.search, "?p=1");
				assert.equal(selectionStoreMod.getCommittedSearch(), "?p=1");

				// 5. Late hooks.on("content:replace") runs with real state.ts syncHomeThemeForRoute -> MUST NOT revert committedSearch!
				for (const onRep of gapHookOn.get("content:replace") ?? []) {
					onRep(gapVisit);
				}
				assert.equal(hReal.fakeLocation.search, "?p=1");
				assert.equal(
					selectionStoreMod.getCommittedSearch(),
					"?p=1",
					"hooks.on('content:replace') must pass getCommittedUrl() so committedSearch is never reverted to stale ?theme= (P1-1)",
				);
				assert.equal(
					selectionStoreMod.getCommittedThemeId(),
					"macaron-journal",
				);
				assert.equal(
					selectionStoreMod.isRouteThemeSyncedForCurrentPage(),
					true,
					"syncHomeThemeForRoute must mark route theme synced for current page instance (R-C03-B3B-UI P1-1/P1-2)",
				);

				// Verify bumpPageInstance() immediately flips isRouteThemeSyncedForCurrentPage() to false until next syncHomeThemeForRoute settles
				selectionStoreMod.bumpPageInstance();
				assert.equal(
					selectionStoreMod.isRouteThemeSyncedForCurrentPage(),
					false,
				);
				hReal.fakeLocation.setHref(
					"https://example.com/3/?theme=classic-firefly",
				);
				hReal.state.syncHomeThemeForRoute("/3/?theme=classic-firefly");
				assert.equal(
					selectionStoreMod.isRouteThemeSyncedForCurrentPage(),
					true,
				);
				assert.equal(
					selectionStoreMod.getCommittedThemeId(),
					"classic-firefly",
				);
				await Promise.resolve();
			} finally {
				hReal.cleanup();
			}
		} finally {
			selectionStoreMod.getSelectionCoordinator().resetForTests();
			homeFeedStateMod.resetHomeFeedState();
			if (origWindow === undefined) delete g.window;
			else g.window = origWindow;
			if (origDocument === undefined) delete g.document;
			else g.document = origDocument;
		}
	});

	it("K07 + P1-4 + D-3: replaceCommittedPageUrl & pushCommittedPageHash unify dynamic/chat/OAuth updates and clear uncommitted guard at content:replace", async () => {
		const h = createStateRuntimeHarness(
			"https://example.com/dynamic/?theme=classic-firefly&keep=1",
		);
		try {
			selectionStoreMod.setCommittedPathname(
				"/dynamic/?theme=classic-firefly&keep=1",
			);
			selectionStoreMod.setCommittedThemeId(
				"classic-firefly",
				"external-url",
				0,
			);
			h.attrs.set("data-home-theme", "classic-firefly");
			h.attrs.set("data-site-theme", "classic-firefly");
			h.shellDataStoreState.data = { posts: [] };
			h.shellDataStoreState.hasFullSlices = true;
			h.shellDataStoreState.status = "ready";
			h.setHistoryState({
				url: "/dynamic/?theme=classic-firefly&keep=1",
				random: 0.77,
				source: "swup",
				index: 4,
			});
			h.setSwupLocation(
				"https://example.com/dynamic/?theme=classic-firefly&keep=1",
			);

			// 1. DynamicFeed paginates to page=2 via replaceCommittedPageUrl -> preserves Swup state & updates committedSearch
			const paged = selectionStoreMod.replaceCommittedPageUrl((u) => {
				u.searchParams.set("page", "2");
			});
			assert.equal(paged, true);
			assert.equal(
				h.fakeLocation.search,
				"?theme=classic-firefly&keep=1&page=2",
			);
			assert.equal(
				selectionStoreMod.getCommittedSearch(),
				"?theme=classic-firefly&keep=1&page=2",
			);
			const stateAfterPage = h.getHistoryState() as Record<string, unknown>;
			assert.equal(stateAfterPage.source, "swup");
			assert.equal(stateAfterPage.index, 4);
			assert.equal(
				stateAfterPage.url,
				"/dynamic/?theme=classic-firefly&keep=1&page=2",
			);

			// 2. Zero-change short-circuit does NOT invoke window.history.replaceState (protects FloatingTOC wrapper)
			const replaceCountBeforeNoop = h.replaceStateCalls.length;
			const noopChanged = selectionStoreMod.replaceCommittedPageUrl((u) => {
				u.searchParams.set("page", "2");
			});
			assert.equal(noopChanged, false);
			assert.equal(h.replaceStateCalls.length, replaceCountBeforeNoop);

			// 3. Switching theme to theme-ocean-soda strips ?theme= while preserving ?keep=1&page=2 in BOTH URL and state.url
			assert.equal(
				await h.state.switchHomeThemeWithStatus("theme-ocean-soda"),
				"switched",
			);
			assert.equal(h.fakeLocation.search, "?keep=1&page=2");
			assert.equal(selectionStoreMod.getCommittedSearch(), "?keep=1&page=2");
			const stateAfterTheme = h.getHistoryState() as Record<string, unknown>;
			assert.equal(stateAfterTheme.url, "/dynamic/?keep=1&page=2");
			assert.equal(stateAfterTheme.source, "swup");
			assert.equal(stateAfterTheme.index, 4);

			// 4. Cross-path mutation & wrong expectedPageInstanceId are strictly rejected
			const wrongPageRes = selectionStoreMod.replaceCommittedPageUrl(
				(u) => {
					u.searchParams.set("page", "3");
				},
				{ expectedPageInstanceId: 999 },
			);
			assert.equal(wrongPageRes, false);
			const crossPathRes = selectionStoreMod.replaceCommittedPageUrl((u) => {
				u.pathname = "/other/";
			});
			assert.equal(crossPathRes, false);

			// 5. P1-4: uncommitted Swup visit blocks mutations, clearing immediately on commit allows animatePageIn ?token= strip
			selectionStoreMod.markSwupVisitUncommitted(10);
			assert.equal(
				selectionStoreMod.replaceCommittedPageUrl((u) => {
					u.searchParams.set("page", "9");
				}),
				false,
				"must block mutations during uncommitted Swup visit",
			);
			selectionStoreMod.clearSwupVisitUncommitted(10);
			h.fakeLocation.setHref(
				"https://example.com/chat/?token=SECRET_123&room=chat",
			);
			selectionStoreMod.setCommittedPathname(
				"/chat/?token=SECRET_123&room=chat",
			);
			h.setHistoryState({
				url: "/chat/?token=SECRET_123&room=chat",
				source: "swup",
				index: 5,
			});
			h.setSwupLocation("https://example.com/chat/?token=SECRET_123&room=chat");
			const strippedToken = selectionStoreMod.replaceCommittedPageUrl(
				(u) => {
					u.searchParams.delete("token");
				},
				{ allowSearchDriftForSensitiveParamStrip: true },
			);
			assert.equal(strippedToken, true);
			assert.equal(h.fakeLocation.search, "?room=chat");
			assert.equal(selectionStoreMod.getCommittedSearch(), "?room=chat");
			assert.equal(
				(h.getHistoryState() as Record<string, unknown>).url,
				"/chat/?room=chat",
			);

			// 6. D-3: pushCommittedPageHash shallow-copies Swup state, updates state.url & increments index, short-circuits on same hash
			const pushCalls: Array<{ state: unknown; url: string }> = [];
			const winObj = (
				globalThis as unknown as { window: Record<string, unknown> }
			).window;
			const histObj = winObj.history as Record<string, unknown>;
			histObj.pushState = (st: unknown, _t: string, nextUrl: string) => {
				pushCalls.push({ state: st, url: nextUrl });
				h.fakeLocation.setHref(nextUrl);
				h.setHistoryState(st);
			};
			const persistentSwup = {
				currentHistoryIndex: 5,
				location: h.getSwupLocation(),
			};
			Object.defineProperty(winObj, "swup", {
				configurable: true,
				value: persistentSwup,
			});

			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-42"),
				true,
			);
			assert.equal(pushCalls.length, 1);
			assert.equal(h.fakeLocation.hash, "#comment-42");
			const pushedState = h.getHistoryState() as Record<string, unknown>;
			assert.equal(pushedState.source, "swup");
			assert.equal(pushedState.url, "/chat/?room=chat#comment-42");
			assert.equal(pushedState.index, 6);
			assert.equal(persistentSwup.currentHistoryIndex, 6);
			assert.equal(
				persistentSwup.location?.href,
				"https://example.com/chat/?room=chat#comment-42",
			);
			// Duplicate hash short-circuits
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-42"),
				false,
			);
			assert.equal(pushCalls.length, 1);

			// P2-2: throwing pushState must NOT dirty-increment swup.currentHistoryIndex
			histObj.pushState = () => {
				throw new Error("SecurityError");
			};
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-99"),
				false,
			);
			assert.equal(
				persistentSwup.currentHistoryIndex,
				6,
				"failed pushState must not dirty-increment swup.currentHistoryIndex (P2-2)",
			);

			// P0-1 regression guard: same-theme switch with explicit wallpaperId uses unified commitThemeWallpaperPreference
			const sameThemeWpStatus = await h.state.switchHomeThemeWithStatus(
				"theme-ocean-soda",
				{ wallpaperId: "ocean-sky" } as never,
			);
			assert.equal(sameThemeWpStatus, "switched");
			assert.equal(
				selectionStoreMod.getCommittedWallpaperId("theme-ocean-soda"),
				"ocean-sky",
			);

			// P1-3 regression guard: Waline.astro uses strict if/else (never falls through on coordinator false)
			const walineSrc = fs.readFileSync(
				path.join(ROOT, "src/components/comment/Waline.astro"),
				"utf8",
			);
			assert.equal(walineSrc.includes("if (!stripped)"), false);
			assert.equal(
				walineSrc.includes(
					'if (typeof window.__lengxiReplaceCommittedUrl === "function")',
				),
				true,
			);
		} finally {
			h.cleanup();
		}
	});

	it("P2-A + P2-1: user scrolling during async theme-switch resource wait takes priority over pre-wait scrollY and cleans listeners before commit", async () => {
		const h = createStateRuntimeHarness("https://example.com/archive/");
		try {
			selectionStoreMod.setCommittedPathname("/archive/");
			selectionStoreMod.setCommittedThemeId("macaron-journal", "init", 0);
			h.attrs.set("data-home-theme", "macaron-journal");
			h.attrs.set("data-site-theme", "macaron-journal");
			h.attrs.set("data-theme-family", "macaron");

			let resolveShell!: (v: Record<string, unknown> | null) => void;
			const deferredShell = new Promise<Record<string, unknown> | null>((r) => {
				resolveShell = r;
			});
			h.setEnsureShellDataFactory(() => deferredShell);

			const winObj = (
				globalThis as unknown as { window: Record<string, unknown> }
			).window;
			let currentScrollY = 80;
			const scrollToCalls: number[] = [];
			const winListeners = new Map<string, Set<(ev: unknown) => void>>();
			Object.defineProperty(winObj, "scrollY", {
				configurable: true,
				get: () => currentScrollY,
			});
			winObj.scrollTo = (opts: { top?: number } | number) => {
				const top = typeof opts === "number" ? opts : (opts?.top ?? 0);
				scrollToCalls.push(top);
				currentScrollY = top;
			};
			const origAdd = winObj.addEventListener as (
				t: string,
				fn: (ev: unknown) => void,
				o?: unknown,
			) => void;
			const origRemove = winObj.removeEventListener as (
				t: string,
				fn: (ev: unknown) => void,
			) => void;
			winObj.addEventListener = (
				t: string,
				fn: (ev: unknown) => void,
				o?: unknown,
			) => {
				let set = winListeners.get(t);
				if (!set) {
					set = new Set();
					winListeners.set(t, set);
				}
				set.add(fn);
				origAdd?.(t, fn, o);
			};
			winObj.removeEventListener = (t: string, fn: (ev: unknown) => void) => {
				winListeners.get(t)?.delete(fn);
				origRemove?.(t, fn);
			};

			// Start same-family switch from scrollY=80 while shell data is loading
			const pendingSwitch =
				h.state.switchHomeThemeWithStatus("theme-ocean-soda");
			await Promise.resolve();
			assert.equal(
				(winListeners.get("scroll")?.size ?? 0) > 0,
				true,
				"wait-scroll listener must be active during resource preparation",
			);

			// User scrolls down to 520px while awaiting resources
			currentScrollY = 520;
			for (const cb of winListeners.get("scroll") ?? []) cb({});

			// Resource finishes loading -> commits and runs rAF
			resolveShell({ posts: [] });
			assert.equal(await pendingSwitch, "switched");
			assert.equal(
				winListeners.get("scroll")?.size ?? 0,
				0,
				"wait-scroll listener must be unbound before commit() (zero leak)",
			);
			await new Promise((r) => setTimeout(r, 20));
			assert.equal(
				currentScrollY,
				520,
				"user scroll to 520px during wait must NOT be yanked back to pre-wait 80px",
			);
			assert.deepEqual(scrollToCalls, []);

			// R2 P2-2 + R3 P2-1: cross-family async switch while user scrolls during wait MUST actually await deferredCrossShell (reset cache!) and re-capture live scrollY (520 -> stays 520, never snaps back to 80)
			currentScrollY = 80;
			scrollToCalls.length = 0;
			h.shellDataStoreState.data = null;
			h.shellDataStoreState.hasFullSlices = false;
			h.shellDataStoreState.status = "idle";
			const shellCallsBeforeCross = h.getEnsureShellDataCalls();
			let resolveCrossShell!: (v: Record<string, unknown> | null) => void;
			const deferredCrossShell = new Promise<Record<string, unknown> | null>(
				(r) => {
					resolveCrossShell = r;
				},
			);
			h.setEnsureShellDataFactory(() => deferredCrossShell);
			selectionStoreMod.setCommittedThemeId("classic-firefly", "init", 0);
			h.attrs.set("data-home-theme", "classic-firefly");
			h.attrs.set("data-site-theme", "classic-firefly");
			h.attrs.set("data-theme-family", "firefly");
			const crossSwitch = h.state.switchHomeThemeWithStatus("macaron-journal");
			await Promise.resolve();
			assert.equal(
				h.getEnsureShellDataCalls(),
				shellCallsBeforeCross + 1,
				"cross-family wait test must actually invoke ensureShellDataLoaded() instead of short-circuiting cached shell data (R3 P2-1)",
			);
			assert.equal(
				(winListeners.get("scroll")?.size ?? 0) > 0,
				true,
				"wait-scroll listener must be active while awaiting cross-family deferredCrossShell",
			);
			currentScrollY = 520;
			for (const cb of winListeners.get("scroll") ?? []) cb({});
			resolveCrossShell({ posts: [] });
			assert.equal(await crossSwitch, "switched");
			assert.equal(
				winListeners.get("scroll")?.size ?? 0,
				0,
				"cross-family wait-scroll listener must be unbound before commit() (zero leak)",
			);
			await new Promise((r) => setTimeout(r, 20));
			assert.equal(
				currentScrollY,
				520,
				"cross-family wait scroll to 520px must re-capture live scrollY instead of snapping back to 80px (R2 P2-2)",
			);
			assert.equal(
				scrollToCalls.includes(80),
				false,
				"cross-family wait scroll must never scroll back to pre-wait 80px",
			);

			// R-C04-B2A-CORE-R2 OFF-LIST P1-1: themeRuntime.svelte.ts onSwupSync must NOT unconditionally call resetDocumentScrollLocks()
			const themeRuntimeSrc = fs.readFileSync(
				path.join(
					ROOT,
					"src/components/home-themes/services/themeRuntime.svelte.ts",
				),
				"utf8",
			);
			const swupSyncMatch = themeRuntimeSrc.match(
				/const onSwupSync\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\};/,
			);
			assert.ok(
				swupSyncMatch,
				"onSwupSync must exist in themeRuntime.svelte.ts",
			);
			assert.equal(
				swupSyncMatch[1].includes("resetDocumentScrollLocks"),
				false,
				"themeRuntime.svelte.ts onSwupSync must delegate scroll-lock cleanup to host siteHostAdapter.ts rather than blanket resetDocumentScrollLocks (R2 P1-1)",
			);
		} finally {
			h.cleanup();
		}
	});

	it("R05-06 + E-5 + P1-2: strips Waline ?token= before first await so mid-flight hash pushes stay clean, awaits concurrent reentry, enforces pushCommittedPageHash search guard, and guards cross-page finally cleanup", async () => {
		const h = createStateRuntimeHarness(
			"https://example.com/posts/demo/?token=tok123&page=2",
		);
		const g = globalThis as unknown as Record<string, unknown>;
		const origFetch = g.fetch;
		const origLocalStorage = g.localStorage;
		const origStorageEvent = g.StorageEvent;
		try {
			const winObj = g.window as Record<string, unknown>;
			const historyEntries: Array<{ url: string; state: unknown }> = [
				{
					url: "https://example.com/posts/demo/?token=tok123&page=2",
					state: {
						source: "swup",
						url: "/posts/demo/?token=tok123&page=2",
						index: 3,
						random: 42,
					},
				},
			];
			let histIdx = 0;

			const syncLocation = (rawUrl: string) => {
				const parsed = new URL(rawUrl, "https://example.com");
				Object.defineProperty(winObj, "location", {
					configurable: true,
					writable: true,
					value: {
						href: parsed.toString(),
						pathname: parsed.pathname,
						search: parsed.search,
						hash: parsed.hash,
						origin: parsed.origin,
					},
				});
			};
			syncLocation(historyEntries[0].url);

			const histObj = {
				get state() {
					return historyEntries[histIdx].state;
				},
				replaceState(nextState: unknown, _title: string, nextUrl?: string) {
					const resolved = nextUrl
						? new URL(nextUrl, "https://example.com").toString()
						: historyEntries[histIdx].url;
					historyEntries[histIdx] = { url: resolved, state: nextState };
					syncLocation(resolved);
				},
				pushState(nextState: unknown, _title: string, nextUrl?: string) {
					const resolved = nextUrl
						? new URL(nextUrl, "https://example.com").toString()
						: historyEntries[histIdx].url;
					historyEntries.splice(histIdx + 1);
					historyEntries.push({ url: resolved, state: nextState });
					histIdx = historyEntries.length - 1;
					syncLocation(resolved);
				},
			};
			Object.defineProperty(winObj, "history", {
				configurable: true,
				writable: true,
				value: histObj,
			});
			class SwupLocationLike extends URL {
				get url(): string {
					return `${this.pathname}${this.search}`;
				}
			}
			const swupObj = {
				currentHistoryIndex: 3,
				location: new SwupLocationLike(historyEntries[0].url),
			};
			Object.defineProperty(winObj, "swup", {
				configurable: true,
				writable: true,
				value: swupObj,
			});
			winObj.__lengxiReplaceCommittedUrl =
				selectionStoreMod.replaceCommittedPageUrl;
			winObj.__lengxiPushCommittedHash =
				selectionStoreMod.pushCommittedPageHash;
			winObj.__lengxiGetCurrentPageInstanceId =
				selectionStoreMod.getCurrentPageInstanceId;
			winObj.dispatchEvent = () => true;
			winObj.__walineTokenConsumePromise = null;
			winObj.__walineTokenConsumePageId = undefined;
			winObj.__walinePendingStripToken = null;

			const lsMap = new Map<string, string>();
			g.localStorage = {
				getItem: (k: string) => lsMap.get(k) ?? null,
				setItem: (k: string, v: string) => lsMap.set(k, String(v)),
				removeItem: (k: string) => lsMap.delete(k),
			};
			g.StorageEvent = class {
				type: string;
				init: unknown;
				constructor(type: string, init: unknown) {
					this.type = type;
					this.init = init;
				}
			};

			// 1. Query drift guard on pushCommittedPageHash: when window.location.search !== committedSearch, MUST refuse!
			selectionStoreMod.setCommittedPathname("/posts/demo/?page=2");
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-drift"),
				false,
				"R05-06: pushCommittedPageHash must reject when window.location.search drifts from committedSearch",
			);
			assert.equal(historyEntries.length, 1);

			// Also verify P2-1 non-URL duck-typed swup.location updates both href AND writable url
			const duckLoc = {
				href: "https://example.com/posts/demo/?page=2",
				url: "/posts/demo/?page=2",
			};
			swupObj.location = duckLoc as unknown as SwupLocationLike;
			historyEntries[0] = {
				url: "https://example.com/posts/demo/?page=2",
				state: { source: "swup", url: "/posts/demo/?page=2", index: 3 },
			};
			syncLocation(historyEntries[0].url);
			assert.equal(
				selectionStoreMod.replaceCommittedPageUrl((u) => {
					u.searchParams.set("page", "4");
				}),
				true,
			);
			assert.equal(duckLoc.href, "https://example.com/posts/demo/?page=4");
			assert.equal(duckLoc.url, "/posts/demo/?page=4");

			// Restore URL-backed SwupLocationLike with whitespace-padded token + existing #hash0
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=%20tok123%20&page=2#hash0",
				state: {
					source: "swup",
					url: "/posts/demo/?token=%20tok123%20&page=2#hash0",
					index: 3,
					random: 42,
				},
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.currentHistoryIndex = 3;
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=%20tok123%20&page=2",
			);

			// Extract real Waline.astro functions
			const walineSrc = fs.readFileSync(
				path.join(ROOT, "src/components/comment/Waline.astro"),
				"utf8",
			);
			const fnStart = walineSrc.indexOf("function getWalineTokenFromUrl()");
			const fnEnd = walineSrc.indexOf("function cancelIdlePreload()");
			assert.equal(fnStart > 0 && fnEnd > fnStart, true);
			const extractedCode = walineSrc.slice(fnStart, fnEnd);
			const buildWalineFns = new Function(
				"window",
				"localStorage",
				"StorageEvent",
				"fetch",
				"config",
				`${extractedCode}\nreturn { getWalineTokenFromUrl, stripUrlWalineToken, consumeUrlWalineToken };`,
			);

			// 2. Start consumeUrlWalineToken with deferred fetch -> ?token= MUST be stripped BEFORE first await!
			let resolveFetch!: (res: unknown) => void;
			let fetchCalls = 0;
			const deferredFetch = () => {
				fetchCalls += 1;
				return new Promise((r) => {
					resolveFetch = r;
				});
			};
			const fns = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				deferredFetch,
				{ serverURL: "https://comments.example.com" },
			) as {
				consumeUrlWalineToken: () => Promise<void>;
				stripUrlWalineToken: (t: string, id?: number) => boolean;
			};

			const p1 = fns.consumeUrlWalineToken();
			assert.equal(fetchCalls, 1);
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=2#hash0",
				"R05-06: entry 0 URL must strip whitespace-padded ?token= synchronously before awaiting fetch while keeping #hash0",
			);
			assert.equal(
				(historyEntries[0].state as Record<string, unknown>).url,
				"/posts/demo/?page=2#hash0",
			);
			assert.equal(
				swupObj.location.href,
				"https://example.com/posts/demo/?page=2#hash0",
			);
			assert.equal(swupObj.location.url, "/posts/demo/?page=2");
			assert.equal(selectionStoreMod.getCommittedSearch(), "?page=2");

			// Concurrent reentry while fetch is still in-flight MUST await the same promise (E-5)!
			const p2 = fns.consumeUrlWalineToken();
			let p2SettledEarly = false;
			void p2.then(() => {
				p2SettledEarly = true;
			});
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(p2, p1);
			assert.equal(p2SettledEarly, false);
			assert.equal(fetchCalls, 1);

			// User clicks reply anchor #comment-42 while fetch is STILL in flight:
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-42", {
					expectedPageInstanceId: selectionStoreMod.getCurrentPageInstanceId(),
				}),
				true,
			);
			assert.equal(historyEntries.length, 2);
			assert.equal(historyEntries[0].url.includes("token="), false);
			assert.equal(
				historyEntries[1].url,
				"https://example.com/posts/demo/?page=2#comment-42",
			);
			assert.equal(
				(historyEntries[1].state as Record<string, unknown>).url,
				"/posts/demo/?page=2#comment-42",
			);
			assert.equal(
				(historyEntries[1].state as Record<string, unknown>).index,
				4,
			);
			assert.equal(swupObj.currentHistoryIndex, 4);
			assert.equal(
				swupObj.location.href,
				"https://example.com/posts/demo/?page=2#comment-42",
			);

			// Back / Forward history stack replay check (both entries clean, zero ?token= resurrection)
			for (const entry of historyEntries) {
				assert.equal(entry.url.includes("token="), false);
				const st = entry.state as Record<string, unknown>;
				assert.equal(String(st.url || "").includes("token="), false);
				assert.equal(st.source, "swup");
			}

			// Resolve fetch -> WALINE_USER written cleanly and promise cleared
			resolveFetch({
				ok: true,
				json: async () => ({
					errno: 0,
					data: { objectId: "u1", display_name: "Tester", avatar: "" },
				}),
			});
			await p1;
			assert.equal(lsMap.get("TOKEN"), "tok123");
			assert.equal(winObj.__walineTokenConsumePromise, null);

			// 2b. R-C05-B2A-HIST P1-1: synchronous throw inside fetch() MUST NOT poison window.__walineTokenConsumePromise!
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=syncBad&page=2",
				state: {
					source: "swup",
					url: "/posts/demo/?token=syncBad&page=2",
					index: 4,
				},
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=syncBad&page=2",
			);
			const fnsSyncThrow = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() => {
					throw new TypeError("Invalid header value");
				},
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			await fnsSyncThrow.consumeUrlWalineToken();
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=2",
			);
			assert.equal(
				winObj.__walineTokenConsumePromise,
				null,
				"P1-1: synchronous throw from fetch must NOT leak settled promise into window.__walineTokenConsumePromise",
			);
			assert.equal(winObj.__walineTokenConsumePageId, undefined);

			// Subsequent token on the SAME pageInstanceId must NOT be blocked after prior sync throw!
			historyEntries[0] = {
				url: "https://example.com/posts/demo/?token=tokAfterSync&page=2",
				state: {
					source: "swup",
					url: "/posts/demo/?token=tokAfterSync&page=2",
					index: 4,
				},
			};
			syncLocation(historyEntries[0].url);
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=tokAfterSync&page=2",
			);
			let afterSyncCalled = false;
			const fnsAfterSync = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				async () => {
					afterSyncCalled = true;
					return {
						ok: true,
						json: async () => ({
							errno: 0,
							data: { objectId: "u2", display_name: "AfterSync", avatar: "" },
						}),
					};
				},
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			await fnsAfterSync.consumeUrlWalineToken();
			assert.equal(afterSyncCalled, true);
			assert.equal(lsMap.get("TOKEN"), "tokAfterSync");

			// 2c. Rejected fetch promise still strips ?token= cleanly
			historyEntries[0] = {
				url: "https://example.com/posts/demo/?token=tokReject&page=2",
				state: {
					source: "swup",
					url: "/posts/demo/?token=tokReject&page=2",
					index: 4,
				},
			};
			syncLocation(historyEntries[0].url);
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=tokReject&page=2",
			);
			const fnsReject = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() => Promise.reject(new Error("network down")),
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			await fnsReject.consumeUrlWalineToken();
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=2",
			);
			assert.equal(winObj.__walineTokenConsumePromise, null);

			// 2d. Standalone embed page (no __lengxiReplaceCommittedUrl): strips ?token=, preserves custom state (with & without url/source), and handles concurrent reentry p1 === p2 (P2-2)
			const savedBridge = winObj.__lengxiReplaceCommittedUrl;
			const savedPageIdFn = winObj.__lengxiGetCurrentPageInstanceId;
			delete winObj.__lengxiReplaceCommittedUrl;
			delete winObj.__lengxiGetCurrentPageInstanceId;
			historyEntries[0] = {
				url: "https://example.com/dynamic/comments/?path=%2Fdynamic%2F1&token=embedTok#c1",
				state: {
					url: "/dynamic/comments/?path=%2Fdynamic%2F1&token=embedTok#c1",
					embedKey: "dyn-1",
				},
			};
			syncLocation(historyEntries[0].url);
			let resolveEmbedFetch!: (res: unknown) => void;
			let embedFetchCalls = 0;
			const fnsEmbed = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() => {
					embedFetchCalls += 1;
					return new Promise((r) => {
						resolveEmbedFetch = r;
					});
				},
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			const embedP1 = fnsEmbed.consumeUrlWalineToken();
			const embedP2 = fnsEmbed.consumeUrlWalineToken();
			assert.equal(
				embedP2,
				embedP1,
				"P2-2: standalone embed concurrent reentry must return identical promise reference",
			);
			assert.equal(embedFetchCalls, 1);
			assert.equal(
				historyEntries[0].url,
				"https://example.com/dynamic/comments/?path=%2Fdynamic%2F1#c1",
			);
			assert.deepEqual(historyEntries[0].state, {
				url: "/dynamic/comments/?path=%2Fdynamic%2F1#c1",
				embedKey: "dyn-1",
			});
			resolveEmbedFetch({ ok: false, json: async () => null });
			await embedP1;

			// Standalone embed with third-party history.state lacking both `url` and `source`: preserved verbatim
			const thirdPartyState = {
				embedTab: "comments",
				nested: { v: 1 },
			};
			historyEntries[0] = {
				url: "https://example.com/dynamic/comments/?token=embedTok2&page=4#c2",
				state: thirdPartyState,
			};
			syncLocation(historyEntries[0].url);
			const fnsEmbed2 = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				async () => ({ ok: false, json: async () => null }),
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			await fnsEmbed2.consumeUrlWalineToken();
			assert.equal(
				historyEntries[0].url,
				"https://example.com/dynamic/comments/?page=4#c2",
			);
			assert.deepEqual(
				historyEntries[0].state,
				{ embedTab: "comments", nested: { v: 1 } },
				"P2-2: standalone embed must preserve third-party history.state verbatim without injecting url",
			);
			winObj.__lengxiReplaceCommittedUrl = savedBridge;
			winObj.__lengxiGetCurrentPageInstanceId = savedPageIdFn;

			// 2e. R-C05-B2A-HIST-R2 P2-1: frozen / read-only getter-only swup.location MUST NOT make committed history updates return false
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=frozenTok&page=2",
				state: {
					source: "swup",
					url: "/posts/demo/?token=frozenTok&page=2",
					index: 5,
				},
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=frozenTok&page=2",
			);
			const frozenSwupLoc = Object.freeze({
				get href() {
					return "https://example.com/posts/demo/?token=frozenTok&page=2";
				},
				url: "/posts/demo/?token=frozenTok&page=2",
			});
			swupObj.location = frozenSwupLoc as unknown as SwupLocationLike;
			assert.equal(
				selectionStoreMod.replaceCommittedPageUrl(
					(u) => {
						u.searchParams.delete("token");
					},
					{
						expectedPageInstanceId:
							selectionStoreMod.getCurrentPageInstanceId(),
						allowSearchDriftForSensitiveParamStrip: true,
					},
				),
				true,
				"P2-1: replaceCommittedPageUrl must still return true when swup.location mirror is frozen/getter-only",
			);
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=2",
			);
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#frozen-hash", {
					expectedPageInstanceId: selectionStoreMod.getCurrentPageInstanceId(),
				}),
				true,
				"P2-1: pushCommittedPageHash must still return true when swup.location mirror is frozen/getter-only",
			);
			assert.equal(
				historyEntries[1].url,
				"https://example.com/posts/demo/?page=2#frozen-hash",
			);

			// 2f. R-C05-B2A-HIST-R2 P1-2 & R06 D-P1: runtime verification of CommentsSidebar.handleCommentClick & Waline.jumpToReplyTarget under Swup 4.9.2 ignoreVisit bubbling model (with real inter-listener microtask checkpoint)
			const sidebarSrc = fs.readFileSync(
				path.join(ROOT, "src/components/widget/CommentsSidebar.svelte"),
				"utf8",
			);
			const sidebarScriptMatch = sidebarSrc.match(
				/<script\s+lang="ts">([\s\S]*?)<\/script>/,
			);
			assert.ok(
				sidebarScriptMatch,
				'CommentsSidebar <script lang="ts"> must exist',
			);
			const sidebarScriptNoImports = sidebarScriptMatch[1].replace(
				/^\s*import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm,
				"",
			);
			const sidebarJs = ts.transpileModule(sidebarScriptNoImports, {
				compilerOptions: {
					module: ts.ModuleKind.CommonJS,
					target: ts.ScriptTarget.ES2022,
				},
			}).outputText;
			const buildSidebarHandlers = new Function(
				"window",
				"sessionStorage",
				"CustomEvent",
				"onMount",
				"onDestroy",
				"$props",
				"$state",
				"I18nKey",
				"i18n",
				"getDiceBearGlassAvatar",
				"formatRelativeTime",
				"fetchRecentComments",
				"url",
				"getCommittedPathname",
				"getCurrentPageInstanceId",
				"isSwupVisitUncommitted",
				"pushCommittedPageHash",
				`${sidebarJs}\nreturn { handleCommentClick };`,
			);
			const sidebarSession = new Map<string, string>();
			const scrolledIds: string[] = [];
			const sidebarDestroyCbs: Array<() => void> = [];
			winObj.__scrollToWalineComment = (id: string) => {
				scrolledIds.push(id);
			};
			const { handleCommentClick } = buildSidebarHandlers(
				winObj,
				{
					setItem: (k: string, v: string) => sidebarSession.set(k, v),
					getItem: (k: string) => sidebarSession.get(k) ?? null,
				},
				class MockCustomEvent {
					type: string;
					detail: unknown;
					constructor(type: string, init?: { detail?: unknown }) {
						this.type = type;
						this.detail = init?.detail;
					}
				},
				() => {},
				(cb: () => void) => {
					sidebarDestroyCbs.push(cb);
				},
				() => ({ commentConfig: { type: "waline" }, limit: 5 }),
				<T>(v: T) => v,
				{ noComments: "noComments" },
				(k: string) => k,
				() => "",
				() => "1m",
				async () => [],
				(p: string) => p,
				selectionStoreMod.getCommittedPathname,
				selectionStoreMod.getCurrentPageInstanceId,
				selectionStoreMod.isSwupVisitUncommitted,
				selectionStoreMod.pushCommittedPageHash,
			) as {
				handleCommentClick: (
					e: unknown,
					entry: { id: string; url: string },
				) => void;
			};

			// Swup 4.9.2 default & @swup/astro ignoreVisit checks ONLY el?.closest("[data-no-swup]") (never defaultPrevented!)
			const swupIgnoreVisit = (el: { closest: (sel: string) => unknown }) =>
				Boolean(el.closest("[data-no-swup]"));

			const makeMockAnchor = (href: string, hash: string) => {
				const attrs = new Map<string, string>();
				const el = {
					href,
					hash,
					hasAttribute: (k: string) => attrs.has(k),
					getAttribute: (k: string) => attrs.get(k) ?? null,
					setAttribute: (k: string, v: string) => attrs.set(k, v),
					removeAttribute: (k: string) => attrs.delete(k),
					closest: (sel: string) =>
						sel === "[data-no-swup]" && attrs.has("data-no-swup") ? el : null,
				};
				return el;
			};

			// 2f-i: Same-page click on /posts/demo/?page=2 must survive the inter-listener microtask checkpoint
			// so Swup's documentElement delegate sees [data-no-swup], and only release on a subsequent macrotask
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?page=2",
				state: { source: "swup", url: "/posts/demo/?page=2", index: 6 },
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.currentHistoryIndex = 6;
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname("/posts/demo/?page=2");

			const samePageAnchor = makeMockAnchor(
				"/posts/demo/#comment-42",
				"#comment-42",
			);
			let samePageDefaultPrevented = false;
			let samePagePropagationStopped = false;
			handleCommentClick(
				{
					button: 0,
					metaKey: false,
					ctrlKey: false,
					shiftKey: false,
					altKey: false,
					currentTarget: samePageAnchor,
					preventDefault: () => {
						samePageDefaultPrevented = true;
					},
					stopPropagation: () => {
						samePagePropagationStopped = true;
					},
				},
				{ id: "comment-42", url: "/posts/demo/" },
			);
			assert.equal(samePageDefaultPrevented, true);
			assert.equal(
				samePagePropagationStopped,
				false,
				"P1-2: same-page click preserves bubbling to document for click-outside panel dismissal",
			);
			// Real browsers execute a microtask checkpoint between trusted event listeners
			// (component container listener -> documentElement delegate-it/Swup listener).
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				swupIgnoreVisit(samePageAnchor),
				true,
				"R06 D-P1: temporary [data-no-swup] MUST survive the inter-listener microtask checkpoint so Swup ignoreVisit still ignores the bubbling click",
			);
			assert.equal(historyEntries.length, 2);
			assert.equal(
				historyEntries[1].url,
				"https://example.com/posts/demo/?page=2#comment-42",
			);
			assert.deepEqual(scrolledIds, ["comment-42"]);
			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(
				swupIgnoreVisit(samePageAnchor),
				false,
				"R06 D-P1: temporary [data-no-swup] must be released in the next macrotask after click dispatch completes",
			);

			// 2f-ii: Cross-page click must NOT preventDefault and must NOT mark [data-no-swup]
			const crossPageAnchor = makeMockAnchor(
				"/posts/other/#comment-7",
				"#comment-7",
			);
			let crossPageDefaultPrevented = false;
			handleCommentClick(
				{
					button: 0,
					metaKey: false,
					ctrlKey: false,
					shiftKey: false,
					altKey: false,
					currentTarget: crossPageAnchor,
					preventDefault: () => {
						crossPageDefaultPrevented = true;
					},
				},
				{ id: "comment-7", url: "/posts/other/" },
			);
			assert.equal(crossPageDefaultPrevented, false);
			assert.equal(swupIgnoreVisit(crossPageAnchor), false);
			for (const cb of sidebarDestroyCbs) cb();

			// 2f-iii: Waline.astro showReplyTargets + jumpToReplyTarget under search-drift rejection MUST block Swup link:anchor bypass via [data-no-swup]
			assert.equal(
				walineSrc.includes('link.setAttribute("data-no-swup", "")'),
				true,
				"P1-2: Waline showReplyTargets must tag .wl-reply-context anchors with data-no-swup",
			);
			const jumpStart = walineSrc.indexOf("function jumpToReplyTarget(event)");
			const jumpEnd = walineSrc.indexOf("let initAttempts = 0;");
			assert.equal(jumpStart > 0 && jumpEnd > jumpStart, true);
			const buildJumpFn = new Function(
				"window",
				"location",
				"history",
				"scrollToHashTarget",
				`${walineSrc.slice(jumpStart, jumpEnd)}\nreturn { jumpToReplyTarget };`,
			);
			const jumpScrolled: string[] = [];
			const { jumpToReplyTarget } = buildJumpFn(
				winObj,
				winObj.location,
				winObj.history,
				(id: string) => jumpScrolled.push(id),
			) as { jumpToReplyTarget: (ev: unknown) => void };

			// Search drift: window.location has ?token=LEAKED&page=2 while committedSearch is ?page=2
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=LEAKED&page=2",
				state: { source: "swup", url: "/posts/demo/?page=2", index: 6 },
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname("/posts/demo/?page=2");

			const replyAnchor = makeMockAnchor("#comment-42", "#comment-42");
			let replyDefaultPrevented = false;
			jumpToReplyTarget({
				defaultPrevented: false,
				button: 0,
				metaKey: false,
				ctrlKey: false,
				shiftKey: false,
				altKey: false,
				currentTarget: replyAnchor,
				preventDefault: () => {
					replyDefaultPrevented = true;
				},
			});
			assert.equal(replyDefaultPrevented, true);
			assert.equal(
				historyEntries.length,
				1,
				"R05-06: search drift must block pushCommittedPageHash",
			);
			assert.equal(
				swupIgnoreVisit(replyAnchor),
				true,
				"P1-2: jumpToReplyTarget anchor must satisfy Swup [data-no-swup] so Swup link:anchor cannot bypass search-drift guard",
			);
			assert.deepEqual(jumpScrolled, ["comment-42"]);

			// 3. Uncommitted Swup window + real Waline.astro lengxi:swup-visit-rollback listener (both orderings: P1-1 & P2-2!)
			const rollbackMarker =
				'window.addEventListener("lengxi:swup-visit-rollback",';
			const rollbackIdx = walineSrc.indexOf(rollbackMarker);
			const rollbackEnd = walineSrc.indexOf(
				"// 仅监听单一的页面就绪事件 firefly:page:loaded",
				rollbackIdx,
			);
			assert.equal(rollbackIdx > 0 && rollbackEnd > rollbackIdx, true);
			const rollbackSnippet = walineSrc.slice(rollbackIdx, rollbackEnd);

			const registerRealRollbackListener = (
				stripFn: (t: string, id?: number) => boolean,
				getTokenFn: () => string,
			): (() => void) => {
				let capturedHandler: (() => void) | null = null;
				const mockWindowProxy = new Proxy(winObj, {
					get(target, prop, receiver) {
						if (prop === "addEventListener") {
							return (evName: string, fn: () => void) => {
								if (evName === "lengxi:swup-visit-rollback") {
									capturedHandler = fn;
								}
							};
						}
						return Reflect.get(target, prop, receiver);
					},
				});
				const runner = new Function(
					"window",
					"stripUrlWalineToken",
					"getWalineTokenFromUrl",
					"scheduleIdlePreloadOnly",
					rollbackSnippet,
				);
				runner(mockWindowProxy, stripFn, getTokenFn, () => {});
				assert.equal(typeof capturedHandler, "function");
				return capturedHandler as unknown as () => void;
			};

			// 3a. Ordering A (slow fetch, fast Swup rollback -> microtask strips ?token= before fetch settles)
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=tokAbortSlow&page=3",
				state: {
					source: "swup",
					url: "/posts/demo/?token=tokAbortSlow&page=3",
					index: 5,
				},
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=tokAbortSlow&page=3",
			);
			selectionStoreMod.markSwupVisitUncommitted(77);

			let resolveAbortFetch!: (res: unknown) => void;
			const fnsAbort = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() =>
					new Promise((r) => {
						resolveAbortFetch = r;
					}),
				{ serverURL: "https://comments.example.com" },
			) as {
				consumeUrlWalineToken: () => Promise<void>;
				stripUrlWalineToken: (t: string, id?: number) => boolean;
				getWalineTokenFromUrl: () => string;
			};
			const triggerRollbackA = registerRealRollbackListener(
				fnsAbort.stripUrlWalineToken,
				fnsAbort.getWalineTokenFromUrl,
			);

			const pAbort = fnsAbort.consumeUrlWalineToken();
			assert.equal(historyEntries[0].url.includes("token=tokAbortSlow"), true);
			assert.ok(winObj.__walinePendingStripToken);
			// Real swup-transitions.ts order: dispatch rollback event first, then clearSwupVisitUncommitted
			triggerRollbackA();
			selectionStoreMod.clearSwupVisitUncommitted(77);
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=3",
				"3a: rollback microtask must strip ?token= even before slow fetch settles",
			);
			assert.equal(winObj.__walinePendingStripToken, null);
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-55", {
					expectedPageInstanceId: selectionStoreMod.getCurrentPageInstanceId(),
				}),
				true,
			);
			assert.equal(historyEntries[0].url.includes("token="), false);
			assert.equal(historyEntries[1].url.includes("token="), false);
			resolveAbortFetch({ ok: false, json: async () => null });
			await pAbort;

			// 3b. Ordering B (R-C05-B2A-HIST-R2 P1-1: FAST fetch settles while Swup visit is STILL uncommitted -> SLOW rollback arrives later -> MUST STILL strip ?token=!)
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/demo/?token=SECRET_RACE&page=2",
				state: {
					source: "swup",
					url: "/posts/demo/?token=SECRET_RACE&page=2",
					index: 3,
				},
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.currentHistoryIndex = 3;
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname(
				"/posts/demo/?token=SECRET_RACE&page=2",
			);
			selectionStoreMod.markSwupVisitUncommitted(88);

			const fnsFastFetch = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				async () => ({ ok: false, json: async () => null }),
				{ serverURL: "https://comments.example.com" },
			) as {
				consumeUrlWalineToken: () => Promise<void>;
				stripUrlWalineToken: (t: string, id?: number) => boolean;
				getWalineTokenFromUrl: () => string;
			};
			const triggerRollbackB = registerRealRollbackListener(
				fnsFastFetch.stripUrlWalineToken,
				fnsFastFetch.getWalineTokenFromUrl,
			);

			await fnsFastFetch.consumeUrlWalineToken();
			// Still uncommitted: ?token= cannot be touched yet, AND __walinePendingStripToken MUST remain armed!
			assert.equal(historyEntries[0].url.includes("token=SECRET_RACE"), true);
			assert.ok(
				winObj.__walinePendingStripToken,
				"P1-1: finally MUST preserve __walinePendingStripToken when still uncommitted on same page",
			);

			// Slow Swup navigation now aborts and rolls back
			triggerRollbackB();
			selectionStoreMod.clearSwupVisitUncommitted(88);
			await Promise.resolve();
			await Promise.resolve();
			assert.equal(
				historyEntries[0].url,
				"https://example.com/posts/demo/?page=2",
				"P1-1: rollback microtask must strip ?token= after fast fetch finished during uncommitted window",
			);
			assert.equal(selectionStoreMod.getCommittedSearch(), "?page=2");
			assert.equal(winObj.__walinePendingStripToken, null);
			assert.equal(
				selectionStoreMod.pushCommittedPageHash("#comment-99", {
					expectedPageInstanceId: selectionStoreMod.getCurrentPageInstanceId(),
				}),
				true,
			);
			assert.equal(historyEntries.length, 2);
			for (const entry of historyEntries) {
				assert.equal(
					entry.url.includes("token="),
					false,
					"P1-1: no history entry may retain ?token= after fast-fetch + slow-rollback",
				);
			}

			// 4. Cross-page Swup switch (P1-2): slow page B finally must NOT wipe page C's newer __walineTokenConsumePromise
			historyEntries.length = 0;
			historyEntries.push({
				url: "https://example.com/posts/b/?token=tokB",
				state: { source: "swup", url: "/posts/b/?token=tokB", index: 6 },
			});
			histIdx = 0;
			syncLocation(historyEntries[0].url);
			swupObj.location = new SwupLocationLike(historyEntries[0].url);
			selectionStoreMod.setCommittedPathname("/posts/b/?token=tokB");
			selectionStoreMod.bumpPageInstance();

			let resolveFetchB!: (res: unknown) => void;
			const fnsB = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() =>
					new Promise((r) => {
						resolveFetchB = r;
					}),
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			const pB = fnsB.consumeUrlWalineToken();

			// Simulate Swup onContentReplace moving to page C with tokC
			winObj.__walineTokenConsumePromise = null;
			winObj.__walineTokenConsumePageId = undefined;
			winObj.__walinePendingStripToken = null;
			historyEntries.push({
				url: "https://example.com/posts/c/?token=tokC",
				state: { source: "swup", url: "/posts/c/?token=tokC", index: 7 },
			});
			histIdx = 1;
			syncLocation(historyEntries[1].url);
			swupObj.location = new SwupLocationLike(historyEntries[1].url);
			selectionStoreMod.setCommittedPathname("/posts/c/?token=tokC");
			selectionStoreMod.bumpPageInstance();

			let resolveFetchC!: (res: unknown) => void;
			const fnsC = buildWalineFns(
				winObj,
				g.localStorage,
				g.StorageEvent,
				() =>
					new Promise((r) => {
						resolveFetchC = r;
					}),
				{ serverURL: "https://comments.example.com" },
			) as { consumeUrlWalineToken: () => Promise<void> };
			const pC = fnsC.consumeUrlWalineToken();
			assert.equal(winObj.__walineTokenConsumePromise, pC);

			// Slow page B settles while page C is still in flight
			resolveFetchB({ ok: false, json: async () => null });
			await pB;
			assert.equal(
				winObj.__walineTokenConsumePromise,
				pC,
				"P1-2: slow page B finally MUST NOT wipe page C active __walineTokenConsumePromise",
			);
			resolveFetchC({ ok: false, json: async () => null });
			await pC;
			assert.equal(winObj.__walineTokenConsumePromise, null);
		} finally {
			g.fetch = origFetch;
			g.localStorage = origLocalStorage;
			g.StorageEvent = origStorageEvent;
			h.cleanup();
		}
	});
});

describe("R06 D-P1: CommentsSidebar same-page [data-no-swup] macrotask lifetime & Swup bubbling isolation", () => {
	interface MockAnchor {
		href: string;
		hash: string;
		hasAttribute: (k: string) => boolean;
		getAttribute: (k: string) => string | null;
		setAttribute: (k: string, v: string) => void;
		removeAttribute: (k: string) => void;
		closest: (sel: string) => MockAnchor | null;
	}

	function createMockAnchor(
		href: string,
		initialAttrs: Record<string, string> = {},
	): MockAnchor {
		const attrs = new Map<string, string>(Object.entries(initialAttrs));
		const hashIdx = href.indexOf("#");
		const el: MockAnchor = {
			href,
			hash: hashIdx >= 0 ? href.slice(hashIdx) : "",
			hasAttribute: (k: string) => attrs.has(k),
			getAttribute: (k: string) => attrs.get(k) ?? null,
			setAttribute: (k: string, v: string) => {
				attrs.set(k, v);
			},
			removeAttribute: (k: string) => {
				attrs.delete(k);
			},
			closest: (sel: string) =>
				sel === "[data-no-swup]" && attrs.has("data-no-swup") ? el : null,
		};
		return el;
	}

	function createCommentsSidebarRuntime(options: {
		initialUrl: string;
		useFakeTimers?: boolean;
	}) {
		const g = globalThis as Record<string, unknown>;
		const origWindow = g.window;
		const origDocument = g.document;
		const origSessionStorage = g.sessionStorage;

		const historyEntries: Array<{ url: string; state: unknown }> = [
			{
				url: options.initialUrl,
				state: {
					source: "swup",
					url:
						new URL(options.initialUrl).pathname +
						new URL(options.initialUrl).search +
						new URL(options.initialUrl).hash,
					index: 1,
				},
			},
		];
		let currentHref = options.initialUrl;
		const swupObj = {
			currentHistoryIndex: 1,
			location: new FakeSwupLocation(options.initialUrl),
		};
		const scrolledIds: string[] = [];
		const fallbackScrollEvents: string[] = [];
		const sessionMap = new Map<string, string>();
		const destroyCallbacks: Array<() => void> = [];

		let nextTimerId = 1;
		const pendingTimers = new Map<number, () => void>();
		const clearedTimerIds: number[] = [];

		const setTimerFn = options.useFakeTimers
			? (cb: () => void, _ms?: number) => {
					const id = nextTimerId++;
					pendingTimers.set(id, cb);
					return id as unknown as ReturnType<typeof setTimeout>;
				}
			: setTimeout;
		const clearTimerFn = options.useFakeTimers
			? (id: ReturnType<typeof setTimeout>) => {
					const numericId = id as unknown as number;
					clearedTimerIds.push(numericId);
					pendingTimers.delete(numericId);
				}
			: clearTimeout;

		const fakeLocation = {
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

		const fakeWindow: Record<string, unknown> = {
			location: fakeLocation,
			swup: swupObj,
			history: {
				get state() {
					return historyEntries[historyEntries.length - 1]?.state ?? null;
				},
				pushState(state: unknown, _title: string, nextUrl?: string | URL) {
					if (nextUrl) {
						currentHref = new URL(String(nextUrl), currentHref).toString();
					}
					historyEntries.push({ url: currentHref, state });
				},
				replaceState(state: unknown, _title: string, nextUrl?: string | URL) {
					if (nextUrl) {
						currentHref = new URL(String(nextUrl), currentHref).toString();
					}
					historyEntries[historyEntries.length - 1] = {
						url: currentHref,
						state,
					};
				},
			},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: (ev: { type?: string; detail?: { id?: string } }) => {
				if (ev?.type === "waline:scroll-to-comment" && ev.detail?.id) {
					fallbackScrollEvents.push(ev.detail.id);
				}
				return true;
			},
			__scrollToWalineComment: (id: string) => {
				scrolledIds.push(id);
			},
		};

		const fakeSessionStorage = {
			setItem: (k: string, v: string) => sessionMap.set(k, v),
			getItem: (k: string) => sessionMap.get(k) ?? null,
		};

		g.window = fakeWindow;
		g.document = { documentElement: {} };
		g.sessionStorage = fakeSessionStorage;

		selectionStoreMod.getSelectionCoordinator().resetForTests();
		const parsedInit = new URL(options.initialUrl);
		selectionStoreMod.setCommittedPathname(
			`${parsedInit.pathname}${parsedInit.search}`,
		);

		const sidebarSrc = fs.readFileSync(
			path.join(ROOT, "src/components/widget/CommentsSidebar.svelte"),
			"utf8",
		);
		const scriptMatch = sidebarSrc.match(
			/<script\s+lang="ts">([\s\S]*?)<\/script>/,
		);
		assert.ok(scriptMatch, 'CommentsSidebar <script lang="ts"> must exist');
		const scriptNoImports = scriptMatch[1].replace(
			/^\s*import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm,
			"",
		);
		const transpiled = ts.transpileModule(scriptNoImports, {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText;

		const factory = new Function(
			"window",
			"sessionStorage",
			"CustomEvent",
			"setTimeout",
			"clearTimeout",
			"onMount",
			"onDestroy",
			"$props",
			"$state",
			"I18nKey",
			"i18n",
			"getDiceBearGlassAvatar",
			"formatRelativeTime",
			"fetchRecentComments",
			"url",
			"getCommittedPathname",
			"getCurrentPageInstanceId",
			"isSwupVisitUncommitted",
			"pushCommittedPageHash",
			`${transpiled}\nreturn { handleCommentClick, getCommentHref };`,
		);

		const api = factory(
			fakeWindow,
			fakeSessionStorage,
			class MockCustomEvent {
				type: string;
				detail: unknown;
				constructor(type: string, init?: { detail?: unknown }) {
					this.type = type;
					this.detail = init?.detail;
				}
			},
			setTimerFn,
			clearTimerFn,
			() => {},
			(cb: () => void) => {
				destroyCallbacks.push(cb);
			},
			() => ({ commentConfig: { type: "waline" }, limit: 5 }),
			<T>(v: T) => v,
			{ noComments: "noComments" },
			(k: string) => k,
			() => "",
			() => "1m",
			async () => [],
			(p: string) => p,
			selectionStoreMod.getCommittedPathname,
			selectionStoreMod.getCurrentPageInstanceId,
			selectionStoreMod.isSwupVisitUncommitted,
			selectionStoreMod.pushCommittedPageHash,
		) as {
			handleCommentClick: (
				e: unknown,
				entry: { id: string; url: string },
			) => void;
			getCommentHref: (entry: { id: string; url: string }) => string;
		};

		const swupIgnoreVisit = (el: MockAnchor) =>
			Boolean(el.closest("[data-no-swup]"));

		// Simulates a trusted browser click dispatch chain:
		// 1) Component listener on <a> / container -> 2) microtask checkpoint ->
		// 3) Swup delegate-it listener on <html> -> 4) microtask checkpoint ->
		// 5) external click-outside dismissal listener on document
		async function dispatchTrustedBubbleClick(
			anchor: MockAnchor,
			entry: { id: string; url: string },
			modifiers: Partial<{
				button: number;
				metaKey: boolean;
				ctrlKey: boolean;
				shiftKey: boolean;
				altKey: boolean;
			}> = {},
		) {
			let defaultPrevented = false;
			let propagationStopped = false;
			const event = {
				isTrusted: true,
				button: modifiers.button ?? 0,
				metaKey: modifiers.metaKey ?? false,
				ctrlKey: modifiers.ctrlKey ?? false,
				shiftKey: modifiers.shiftKey ?? false,
				altKey: modifiers.altKey ?? false,
				currentTarget: anchor,
				preventDefault: () => {
					defaultPrevented = true;
				},
				stopPropagation: () => {
					propagationStopped = true;
				},
			};

			api.handleCommentClick(event, entry);

			// Real Chromium microtask checkpoint after component listener returns
			await Promise.resolve();
			await Promise.resolve();

			let swupReached = false;
			let swupIgnored = false;
			if (!propagationStopped) {
				swupReached = true;
				swupIgnored = swupIgnoreVisit(anchor);
			}

			// Second microtask checkpoint before document listener
			await Promise.resolve();

			let documentOverlayDismissed = false;
			if (!propagationStopped) {
				documentOverlayDismissed = true;
			}

			return {
				defaultPrevented,
				propagationStopped,
				swupReached,
				swupIgnored,
				documentOverlayDismissed,
			};
		}

		function setUrlAndCommitted(nextUrl: string) {
			currentHref = nextUrl;
			const u = new URL(nextUrl);
			historyEntries.push({
				url: nextUrl,
				state: {
					source: "swup",
					url: `${u.pathname}${u.search}${u.hash}`,
					index: historyEntries.length + 1,
				},
			});
			swupObj.location = new FakeSwupLocation(nextUrl);
			selectionStoreMod.setCommittedPathname(`${u.pathname}${u.search}`);
		}

		return {
			api,
			historyEntries,
			scrolledIds,
			fallbackScrollEvents,
			pendingTimers,
			clearedTimerIds,
			destroyCallbacks,
			swupIgnoreVisit,
			dispatchTrustedBubbleClick,
			setUrlAndCommitted,
			runAllFakeTimers() {
				const entries = Array.from(pendingTimers.entries());
				for (const [id, cb] of entries) {
					if (pendingTimers.has(id)) {
						pendingTimers.delete(id);
						cb();
					}
				}
			},
			unmount() {
				for (const cb of destroyCallbacks) cb();
			},
			cleanup() {
				for (const cb of destroyCallbacks) cb();
				selectionStoreMod.getSelectionCoordinator().resetForTests();
				if (origWindow === undefined) delete g.window;
				else g.window = origWindow;
				if (origDocument === undefined) delete g.document;
				else g.document = origDocument;
				if (origSessionStorage === undefined) delete g.sessionStorage;
				else g.sessionStorage = origSessionStorage;
			},
		};
	}

	it("keeps temporary [data-no-swup] alive across inter-listener microtask checkpoints for both queried and non-queried same-page clicks, preserves document bubbling, and releases in a macrotask", async () => {
		// Case A: Same-page WITH query (?page=2)
		const hQuery = createCommentsSidebarRuntime({
			initialUrl: "https://example.com/posts/demo/?page=2",
		});
		try {
			const anchor = createMockAnchor("/posts/demo/#comment-42");
			const res = await hQuery.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(res.defaultPrevented, true);
			assert.equal(res.propagationStopped, false);
			assert.equal(res.swupReached, true);
			assert.equal(
				res.swupIgnored,
				true,
				"Swup ignoreVisit after microtask checkpoint MUST still see [data-no-swup] on queried same-page click",
			);
			assert.equal(
				res.documentOverlayDismissed,
				true,
				"Click must continue bubbling to document so external overlays/drawers close",
			);
			assert.equal(hQuery.historyEntries.length, 2);
			assert.equal(
				hQuery.historyEntries[1].url,
				"https://example.com/posts/demo/?page=2#comment-42",
			);
			assert.deepEqual(hQuery.scrolledIds, ["comment-42"]);

			// Released only after macrotask completes
			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(anchor.hasAttribute("data-no-swup"), false);
		} finally {
			hQuery.cleanup();
		}

		// Case B: Same-page WITHOUT query (/posts/demo/)
		const hNoQuery = createCommentsSidebarRuntime({
			initialUrl: "https://example.com/posts/demo/",
		});
		try {
			const anchor = createMockAnchor("/posts/demo/#comment-42");
			const res = await hNoQuery.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(res.defaultPrevented, true);
			assert.equal(res.propagationStopped, false);
			assert.equal(
				res.swupIgnored,
				true,
				"Swup ignoreVisit after microtask checkpoint MUST still see [data-no-swup] on non-queried same-page click to prevent link:anchor double scroll",
			);
			assert.equal(res.documentOverlayDismissed, true);
			assert.equal(hNoQuery.historyEntries.length, 2);
			assert.equal(
				hNoQuery.historyEntries[1].url,
				"https://example.com/posts/demo/#comment-42",
			);
			assert.deepEqual(hNoQuery.scrolledIds, ["comment-42"]);

			await new Promise((resolve) => setTimeout(resolve, 0));
			assert.equal(anchor.hasAttribute("data-no-swup"), false);
		} finally {
			hNoQuery.cleanup();
		}
	});

	it("renews per-anchor timer on rapid repeat same-page clicks without pushing duplicate history, and cancels/clears temp mark immediately on cross-page, uncommitted visit, or modifier clicks", async () => {
		const h = createCommentsSidebarRuntime({
			initialUrl: "https://example.com/posts/demo/?page=2",
			useFakeTimers: true,
		});
		try {
			const anchor = createMockAnchor("/posts/demo/#comment-42");

			// 1. First click schedules timer #1
			const r1 = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(r1.swupIgnored, true);
			assert.equal(h.pendingTimers.size, 1);
			const [firstTimerId, firstTimerCb] = Array.from(
				h.pendingTimers.entries(),
			)[0];
			assert.equal(h.historyEntries.length, 2);
			assert.deepEqual(h.scrolledIds, ["comment-42"]);

			// 2. Rapid second click on SAME hash before timer #1 fires:
			// cancels timer #1, schedules timer #2, does NOT push duplicate history, still scrolls
			const r2 = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(r2.swupIgnored, true);
			assert.equal(h.clearedTimerIds.includes(firstTimerId), true);
			assert.equal(h.pendingTimers.size, 1);
			assert.equal(h.historyEntries.length, 2);
			assert.deepEqual(h.scrolledIds, ["comment-42", "comment-42"]);

			// Even if stale timer #1 callback were ever invoked late, it must NOT strip timer #2's active mark
			firstTimerCb();
			assert.equal(
				anchor.hasAttribute("data-no-swup"),
				true,
				"stale timer callback must not clear renewed [data-no-swup]",
			);

			// Running active timer #2 clears temporary mark cleanly
			h.runAllFakeTimers();
			assert.equal(anchor.hasAttribute("data-no-swup"), false);
			assert.equal(h.pendingTimers.size, 0);

			// 3. Same-page click followed immediately (before macrotask) by route change -> cross-page click on SAME anchor
			const r3 = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(r3.swupIgnored, true);
			assert.equal(h.pendingTimers.size, 1);

			h.setUrlAndCommitted("https://example.com/posts/other/");
			const rCross = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(rCross.defaultPrevented, false);
			assert.equal(
				rCross.swupIgnored,
				false,
				"cross-page click must immediately cancel pending temp timer and strip temp [data-no-swup] so Swup handles SPA navigation",
			);
			assert.equal(h.pendingTimers.size, 0);
			assert.equal(anchor.hasAttribute("data-no-swup"), false);

			// 4. Same-page click followed immediately by uncommitted Swup visit window -> cancels temp mark so Swup is not blocked
			h.setUrlAndCommitted("https://example.com/posts/demo/?page=2");
			const r4 = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(r4.swupIgnored, true);
			selectionStoreMod.markSwupVisitUncommitted(99);
			const rUncommitted = await h.dispatchTrustedBubbleClick(anchor, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			assert.equal(rUncommitted.defaultPrevented, false);
			assert.equal(rUncommitted.swupIgnored, false);
			assert.equal(h.pendingTimers.size, 0);
			selectionStoreMod.clearSwupVisitUncommitted(99);

			// 5. Same-page click followed immediately by modifier (Ctrl/Meta/Shift/Alt) or middle-button click -> cancels temp mark and passes through
			for (const mod of [
				{ ctrlKey: true },
				{ metaKey: true },
				{ shiftKey: true },
				{ altKey: true },
				{ button: 1 },
			]) {
				await h.dispatchTrustedBubbleClick(anchor, {
					id: "comment-42",
					url: "/posts/demo/",
				});
				assert.equal(anchor.hasAttribute("data-no-swup"), true);
				const scrollsBefore = h.scrolledIds.length;
				const rMod = await h.dispatchTrustedBubbleClick(
					anchor,
					{ id: "comment-42", url: "/posts/demo/" },
					mod,
				);
				assert.equal(rMod.defaultPrevented, false);
				assert.equal(rMod.swupIgnored, false);
				assert.equal(h.scrolledIds.length, scrollsBefore);
				assert.equal(h.pendingTimers.size, 0);
				assert.equal(anchor.hasAttribute("data-no-swup"), false);
			}
		} finally {
			h.cleanup();
		}
	});

	it("preserves pre-existing external persistent [data-no-swup] across all branches and cleans up component-owned timers/marks on unmount", async () => {
		const h = createCommentsSidebarRuntime({
			initialUrl: "https://example.com/posts/demo/?page=2",
			useFakeTimers: true,
		});
		try {
			const persistentAnchor = createMockAnchor("/posts/demo/#comment-43", {
				"data-no-swup": "persistent",
			});
			const tempAnchorA = createMockAnchor("/posts/demo/#comment-42");
			const tempAnchorB = createMockAnchor("/posts/demo/#comment-44");

			// 1. External persistent data-no-swup is never tracked or removed on same-page, repeat, modifier, cross-page, or timer flush
			const rPersist1 = await h.dispatchTrustedBubbleClick(persistentAnchor, {
				id: "comment-43",
				url: "/posts/demo/",
			});
			assert.equal(rPersist1.defaultPrevented, true);
			assert.equal(rPersist1.swupIgnored, true);
			assert.equal(
				h.pendingTimers.size,
				0,
				"external persistent [data-no-swup] must NOT schedule a component cleanup timer",
			);
			assert.equal(persistentAnchor.getAttribute("data-no-swup"), "persistent");

			// Modifier click on persistent anchor preserves external attribute
			const rPersistMod = await h.dispatchTrustedBubbleClick(
				persistentAnchor,
				{ id: "comment-43", url: "/posts/demo/" },
				{ ctrlKey: true },
			);
			assert.equal(rPersistMod.defaultPrevented, false);
			assert.equal(persistentAnchor.getAttribute("data-no-swup"), "persistent");

			// Cross-page click on persistent anchor preserves external attribute
			const rPersistCross = await h.dispatchTrustedBubbleClick(
				persistentAnchor,
				{ id: "comment-99", url: "/posts/other/" },
			);
			assert.equal(rPersistCross.defaultPrevented, false);
			assert.equal(persistentAnchor.getAttribute("data-no-swup"), "persistent");

			// 2. Component unmount (onDestroy) clears all pending timers & component-owned marks while leaving external persistent mark intact
			assert.equal(
				h.destroyCallbacks.length > 0,
				true,
				"CommentsSidebar must register an onDestroy cleanup hook",
			);
			await h.dispatchTrustedBubbleClick(tempAnchorA, {
				id: "comment-42",
				url: "/posts/demo/",
			});
			await h.dispatchTrustedBubbleClick(tempAnchorB, {
				id: "comment-44",
				url: "/posts/demo/",
			});
			assert.equal(h.pendingTimers.size, 2);
			assert.equal(tempAnchorA.hasAttribute("data-no-swup"), true);
			assert.equal(tempAnchorB.hasAttribute("data-no-swup"), true);

			h.unmount();

			assert.equal(
				h.pendingTimers.size,
				0,
				"onDestroy must cancel all pending temp [data-no-swup] timers",
			);
			assert.equal(
				tempAnchorA.hasAttribute("data-no-swup"),
				false,
				"onDestroy must remove component-added [data-no-swup] from anchor A",
			);
			assert.equal(
				tempAnchorB.hasAttribute("data-no-swup"),
				false,
				"onDestroy must remove component-added [data-no-swup] from anchor B",
			);
			assert.equal(
				persistentAnchor.getAttribute("data-no-swup"),
				"persistent",
				"onDestroy must NEVER remove external persistent [data-no-swup]",
			);
		} finally {
			h.cleanup();
		}
	});
});
