import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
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
			stateSrc.includes("while (\n\t\t!isCurrentPageInstance(preparedPageId)"),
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

function createStateRuntimeHarness(initialHref: string) {
	const attrs = new Map<string, string>();
	const classes = new Set<string>();
	const storage = new Map<string, string>();
	let storageWriteCount = 0;
	let currentHref = initialHref;
	const replaceStateCalls: string[] = [];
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
		history: {
			state: null,
			replaceState: (_state: unknown, _title: string, nextUrl: string) => {
				replaceStateCalls.push(nextUrl);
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
				opts?: { skipPersist?: boolean },
			) => void;
			switchHomeThemeWithStatus: (
				themeId: string,
				options?: {
					skipPersist?: boolean;
					preserveScrollPosition?: boolean;
					fromRouteSync?: boolean;
				},
			) => Promise<string>;
			getStoredHomeTheme: () => string;
		},
		attrs,
		storage,
		getStorageWriteCount: () => storageWriteCount,
		resetStorageWriteCount: () => {
			storageWriteCount = 0;
		},
		replaceStateCalls,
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
				filterSig: "||latest",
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
				"syncHomeThemeForRoute(targetUrl, { intentSeqAtVisitStart })",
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
