import {
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
} from "@/components/home-themes/registry";
import { isCustomThemeRoute } from "@/components/home-themes/routes";
import {
	getStoredHomeTheme,
	readDeclaredPageHintFromDom,
	syncHomeThemeForRoute,
} from "@/components/home-themes/state";
import {
	applyChatAppearanceToDocument,
	clearChatAppearanceFromDocument,
	loadChatAppearanceSettings,
} from "@/components/pages/chat/chatAppearance";
import { expressiveCodeConfig, navbarMode, siteConfig } from "@/config";
import {
	captureVisibleHomePostAnchor,
	clearPendingThemeSwitchAnchor,
	getCurrentHomeFeedNavigation,
	patchHomeFeedHistoryAnchor,
	setCurrentHomeFeedNavigation,
	syncInitialHomeFeedHistoryIndex,
} from "@/core/homeFeedState";
import {
	normalizeRoutePathname,
	resolvePageDescriptor,
} from "@/core/pageDescriptor";
import {
	bumpPageInstance,
	clearSwupVisitUncommitted,
	getCommittedPathname,
	getCommittedSearch,
	getCommittedUrl,
	getCurrentPageInstanceId,
	getSelectionIntentSeq,
	hasCommittedPathname,
	markSwupVisitUncommitted,
	parseCommittedRouteParts,
	pushCommittedPageHash,
	replaceCommittedPageUrl,
	resetThemeSwitchVisualLock,
	setCommittedPathname,
} from "@/core/selectionStore";
import {
	closeAllSiteOverlays,
	reclaimDisconnectedSiteModalHandles,
} from "@/core/siteActions";
import {
	createSwupVisitTracker,
	SWUP_VISIT_ROLLBACK_EVENT,
	type SwupPageDataLike,
	type SwupPageLoadArgsLike,
	type SwupVisitLike,
} from "@/core/swupVisitGuard";
import type { FamilyChromeHost, PageScrollOwner } from "@/themes/contracts";
import type { WALLPAPER_MODE } from "@/types/config";
import {
	cancelWorkspaceTransitionAnimations,
	captureWorkspaceTransitionSnapshot,
	playWorkspaceEnterTransition,
	playWorkspaceLeaveAnimation,
	type WorkspaceTransitionSnapshot,
} from "@/utils/chat-workspace-transition";
import { applyCurrentWallpaperHue } from "@/utils/color-extract-utils";
import { scheduleContentOverflowEnhancements } from "@/utils/content-overflow-utils";
import { initializeFloatingPanels } from "@/utils/floating-panel-utils";
import {
	syncFullscreenBlur,
	syncFullscreenOverlays,
	updateFullscreenTitleParallax,
} from "@/utils/fullscreen-wallpaper-utils";
import {
	updateMainGridCols,
	updateSidebarComponentsVisibility,
} from "@/utils/grid-layout-utils";
import {
	revealClassicNavbarAndSyncScroll,
	scrollFunction,
	syncLastScrollTop,
} from "@/utils/scroll-utils";
import {
	getDefaultHue,
	getPresetHueForWallpaper,
	getStoredBannerCarouselEnabled,
	getThemeHueMode,
	normalizeWallpaperKey,
	safeGetStorageItem,
	setHue,
	syncBannerHomeTextVisibility,
	updateNavbarTransparency,
} from "@/utils/setting-utils";
import {
	cancelCenterContentLeaveAnimation,
	cancelHeroFlipTransition,
	cancelSwupNavScroll,
	captureSwupPreSwapSnapshot,
	playCenterContentEnterAnimation,
	playCenterContentLeaveAnimation,
	runSwupPostSwapScroll,
	type SwupPreSwapScrollSnapshot,
	smoothScrollCurrentPageToTop,
} from "@/utils/swup-scroll-transition";
import { pathsEqual, url } from "@/utils/url-utils";

/**
 * 进度条：WAAPI 驱动 transform/opacity（合成线程动画）。
 * 替代原 width 关键帧 + `void offsetWidth` 强制回流方案——后者在大型文章 DOM 上
 * 会触发整棵布局树同步重排，正是切页卡顿来源之一。
 */
function startProgressBar(): void {
	const bar = document.getElementById("progress-bar");
	if (!bar) return;
	bar.getAnimations().forEach((a) => {
		a.cancel();
	});
	bar.animate(
		[
			{ transform: "scaleX(0)", opacity: 1 },
			{ transform: "scaleX(0.95)", opacity: 1 },
		],
		{
			duration: 8000,
			easing: "cubic-bezier(0.1, 0.05, 0.1, 1)",
			fill: "forwards",
		},
	);
}

function finishProgressBar(): void {
	const bar = document.getElementById("progress-bar");
	if (!bar) return;
	bar.getAnimations().forEach((a) => {
		a.cancel();
	});
	bar.animate(
		[
			{ transform: "scaleX(1)", opacity: 1 },
			{ transform: "scaleX(1)", opacity: 0 },
		],
		{ duration: 500, easing: "ease-out", fill: "forwards" },
	);
}

let lastRouteIsChatPage =
	typeof document !== "undefined" &&
	document.documentElement.hasAttribute("data-chat-page");

function resolveStoredBlogHue(): number {
	const fallback = getDefaultHue();
	if (typeof window === "undefined") {
		return fallback;
	}
	const mode = getThemeHueMode();
	if (mode === "custom") {
		const rawCustom = safeGetStorageItem("customHue");
		const parsedCustom = rawCustom
			? Number.parseInt(rawCustom, 10)
			: Number.NaN;
		if (Number.isFinite(parsedCustom)) return parsedCustom;
	} else {
		const win = window as unknown as { __currentWallpaperSrc?: string };
		const wpSrc = win.__currentWallpaperSrc || "";
		if (mode === "preset" && wpSrc) {
			const preset = getPresetHueForWallpaper(wpSrc);
			if (typeof preset === "number") return preset;
		}
		if (mode === "auto" && wpSrc) {
			try {
				const clean = normalizeWallpaperKey(wpSrc);
				const file = clean.split("/").pop() || "";
				const name = file.replace(/\.[^.]+$/, "");
				const extracted = JSON.parse(
					safeGetStorageItem("extractedWallpaperHues") || "{}",
				) as Record<string, unknown>;
				const cached = extracted[clean] ?? extracted[file] ?? extracted[name];
				if (typeof cached === "number" && Number.isFinite(cached)) {
					return cached;
				}
			} catch {
				// 忽略损坏缓存
			}
		}
	}
	const storedHue = safeGetStorageItem("hue");
	if (storedHue && storedHue !== "165") {
		const parsed = Number.parseInt(storedHue, 10);
		if (Number.isFinite(parsed)) return parsed;
	}
	return fallback;
}

/** Swup 软切换进/出聊天室时同步或清理聊天室专属隔离状态 */
function syncChatPageRuntimeState(isChatPage: boolean): void {
	const root = document.documentElement;
	if (!isChatPage) {
		clearChatAppearanceFromDocument();
		const blogHue = resolveStoredBlogHue();
		setHue(blogHue);
		const browserThemeMeta = document.querySelector('meta[name="theme-color"]');
		if (browserThemeMeta) {
			browserThemeMeta.setAttribute(
				"content",
				`hsl(${blogHue} 12% ${root.classList.contains("dark") ? "10%" : "96%"})`,
			);
		}
		window.dispatchEvent(
			new CustomEvent("hueChange", { detail: { hue: blogHue } }),
		);
		void applyCurrentWallpaperHue(false);
		window.dispatchEvent(
			new CustomEvent("bannerCarouselChange", {
				detail: { enabled: getStoredBannerCarouselEnabled() },
			}),
		);
		window.dispatchEvent(
			new CustomEvent("chatPageChange", { detail: { isChatPage: false } }),
		);
		return;
	}

	root.setAttribute("data-chat-page", "true");
	if (
		typeof navigator !== "undefined" &&
		/iPhone|iPod/.test(navigator.userAgent)
	) {
		root.setAttribute("data-is-iphone", "true");
	}
	applyChatAppearanceToDocument(loadChatAppearanceSettings(), false);
	window.dispatchEvent(
		new CustomEvent("bannerCarouselChange", { detail: { enabled: false } }),
	);
	window.dispatchEvent(
		new CustomEvent("chatPageChange", { detail: { isChatPage: true } }),
	);
}

let chatWallpaperRaf = 0;
let chatWallpaperCleanupTimer: number | null = null;
let chatWallpaperCurtainEl: HTMLElement | null = null;

function getVisibleWallpaperImage(
	wrapper: HTMLElement,
): HTMLImageElement | null {
	const imgs = Array.from(wrapper.querySelectorAll<HTMLImageElement>("img"));
	return (
		imgs.find((img) => {
			const rect = img.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return false;
			const slide = img.closest(".slide-item");
			if (slide && !slide.classList.contains("active")) return false;
			return Number.parseFloat(getComputedStyle(img).opacity || "1") > 0;
		}) ?? null
	);
}

function getOverlayDimBackground(wrapper: HTMLElement): string | null {
	const dimEl = wrapper.querySelector<HTMLElement>(".banner-dim-overlay");
	if (!dimEl) return null;
	const cs = getComputedStyle(dimEl);
	if (cs.backgroundImage && cs.backgroundImage !== "none") {
		return cs.backgroundImage;
	}
	if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") {
		return cs.backgroundColor;
	}
	return null;
}

function buildSnapshotLayer(
	imgSrc: string,
	rect: DOMRect,
	filter: string,
	transform: string,
	objectPosition: string,
	dimBackground: string | null,
): HTMLDivElement {
	const box = document.createElement("div");
	box.style.cssText = [
		"position:fixed",
		"left:0",
		"width:100%",
		`top:${rect.top}px`,
		`height:${rect.height}px`,
		"overflow:hidden",
		"opacity:1",
		"will-change:opacity",
		"pointer-events:none",
	].join(";");

	const img = document.createElement("img");
	img.src = imgSrc;
	img.alt = "";
	img.style.cssText = [
		"width:100%",
		"height:100%",
		"display:block",
		"object-fit:cover",
		`object-position:${objectPosition || "center"}`,
		`filter:${filter}`,
		`transform:${transform}`,
		"pointer-events:none",
	].join(";");
	box.appendChild(img);

	if (dimBackground) {
		const dim = document.createElement("div");
		dim.style.cssText = `position:absolute;inset:0;background:${dimBackground};pointer-events:none;`;
		box.appendChild(dim);
	}

	return box;
}

function buildPageBgCurtainSheet(startTopPx: number): HTMLDivElement {
	const sheet = document.createElement("div");
	sheet.style.cssText = [
		"position:fixed",
		"left:0",
		"right:0",
		"top:0",
		"height:100vh",
		"background:var(--page-bg)",
		`transform:translate3d(0, ${startTopPx}px, 0)`,
		"will-change:transform",
		"pointer-events:none",
	].join(";");

	const lip = document.createElement("div");
	lip.style.cssText = [
		"position:absolute",
		"left:0",
		"right:0",
		"top:-72px",
		"height:72px",
		"background:linear-gradient(to bottom, transparent, var(--page-bg))",
		"pointer-events:none",
	].join(";");
	sheet.appendChild(lip);

	return sheet;
}

function cleanupChatWallpaperTransition(): void {
	if (chatWallpaperRaf) {
		cancelAnimationFrame(chatWallpaperRaf);
		chatWallpaperRaf = 0;
	}
	if (chatWallpaperCleanupTimer !== null) {
		window.clearTimeout(chatWallpaperCleanupTimer);
		chatWallpaperCleanupTimer = null;
	}
	if (chatWallpaperCurtainEl) {
		chatWallpaperCurtainEl.remove();
		chatWallpaperCurtainEl = null;
	}
}

/**
 * 进出聊天室时用纯 GPU 合成层幕布（仅 transform + opacity）完成壁纸展开/收起，
 * 避免对全屏壁纸做逐帧 height 重排或动态 blur 半径重栅格化造成掉帧。
 */
function transitionChatPageWithWallpaper(visitToUrl?: string): void {
	const root = document.documentElement;
	const wasChatPage = lastRouteIsChatPage;
	const isChatPage = Boolean(document.getElementById("chat-page"));
	lastRouteIsChatPage = isChatPage;
	const targetPathOnly = parseCommittedRouteParts(
		visitToUrl || getCommittedPathname(),
	).pathname;
	const targetIsHome = !isChatPage && pathsEqual(targetPathOnly, url("/"));

	if (wasChatPage === isChatPage) {
		document.body.classList.toggle("is-home", targetIsHome);
		if (isChatPage) {
			syncChatPageRuntimeState(true);
		}
		return;
	}

	cleanupChatWallpaperTransition();

	const wrapper = document.getElementById("wallpaper-wrapper");
	const wallpaperMode = root.getAttribute("data-wallpaper-mode");
	const reducedMotion =
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches;

	if (!wrapper || wallpaperMode === "none" || reducedMotion) {
		document.body.classList.toggle("is-home", targetIsHome);
		syncChatPageRuntimeState(isChatPage);
		syncBannerHomeTextVisibility();
		return;
	}

	// FIRST：采样旧页壁纸位置与静态滤镜/缩放状态
	const prevComputed = getComputedStyle(wrapper);
	const prevVisible =
		prevComputed.display !== "none" &&
		Number.parseFloat(prevComputed.opacity || "1") > 0;
	const prevRect = prevVisible ? wrapper.getBoundingClientRect() : null;
	const prevImg = prevVisible ? getVisibleWallpaperImage(wrapper) : null;
	const prevImgSrc = prevImg ? prevImg.currentSrc || prevImg.src : "";
	const prevImgStyle = prevImg ? getComputedStyle(prevImg) : null;
	const prevDimBg = prevVisible ? getOverlayDimBackground(wrapper) : null;

	// LAST：一次性切换至最终目标壁纸布局，不再对 #wallpaper-wrapper 本身做逐帧变形
	document.body.classList.toggle("is-home", targetIsHome);
	syncChatPageRuntimeState(isChatPage);
	syncBannerHomeTextVisibility();

	const nextComputed = getComputedStyle(wrapper);
	const nextVisible = nextComputed.display !== "none";
	const nextRect = nextVisible ? wrapper.getBoundingClientRect() : null;

	const viewportH = window.innerHeight;
	const prevBottom =
		prevVisible && prevRect
			? Math.max(0, Math.min(viewportH, prevRect.bottom))
			: 0;
	const nextBottom =
		nextVisible && nextRect
			? Math.max(0, Math.min(viewportH, nextRect.bottom))
			: 0;

	const curtain = document.createElement("div");
	curtain.id = "chat-wallpaper-curtain";
	curtain.style.cssText =
		"position:fixed;inset:0;z-index:20;pointer-events:none;overflow:hidden;";

	let snapshotBox: HTMLDivElement | null = null;
	if (prevVisible && prevRect && prevImgSrc && prevImgStyle) {
		snapshotBox = buildSnapshotLayer(
			prevImgSrc,
			prevRect,
			prevImgStyle.filter,
			prevImgStyle.transform,
			prevImgStyle.objectPosition,
			prevDimBg,
		);
		curtain.appendChild(snapshotBox);
	}

	let sheet: HTMLDivElement | null = null;
	if (Math.abs(prevBottom - nextBottom) > 2) {
		sheet = buildPageBgCurtainSheet(isChatPage ? prevBottom : viewportH);
		curtain.appendChild(sheet);
	}

	if (!snapshotBox && !sheet) {
		return;
	}

	document.body.appendChild(curtain);
	chatWallpaperCurtainEl = curtain;
	void curtain.offsetHeight;

	chatWallpaperRaf = requestAnimationFrame(() => {
		chatWallpaperRaf = 0;
		if (snapshotBox) {
			snapshotBox.style.transition =
				"opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)";
			snapshotBox.style.opacity = "0";
		}
		if (sheet) {
			sheet.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
			sheet.style.transform = `translate3d(0, ${
				isChatPage ? viewportH : nextBottom
			}px, 0)`;
		}
	});

	chatWallpaperCleanupTimer = window.setTimeout(() => {
		cleanupChatWallpaperTransition();
	}, 250);
}

function resolveLiveHashTarget(
	hash?: string,
	rawUrl?: string,
): HTMLElement | null {
	const rawHash =
		hash ||
		(rawUrl?.includes("#") ? `#${rawUrl.split("#").slice(1).join("#")}` : "");
	const id = rawHash.replace(/^#/, "").trim();
	if (!id) return null;
	try {
		return document.getElementById(decodeURIComponent(id));
	} catch {
		return document.getElementById(id);
	}
}

let pendingPreSwapSnapshot: SwupPreSwapScrollSnapshot | null = null;
let pendingWorkspaceSnapshot: WorkspaceTransitionSnapshot | null = null;
const swupVisitTracker = createSwupVisitTracker();
const visitIntentSeqMap = new WeakMap<object, number>();
const committedSwapVisits = new WeakSet<object>();

interface SwupContentReplaceVisitLike {
	to?: { url?: string; hash?: string };
	history?: { popstate?: boolean; action?: "push" | "replace" };
	scroll?: { target?: string | false };
}

function readWindowHistoryIndex(): number | null {
	if (typeof window === "undefined") return null;
	const rawIndex = (window.history?.state as { index?: unknown } | null)?.index;
	return typeof rawIndex === "number" && Number.isFinite(rawIndex)
		? Math.max(0, Math.floor(rawIndex))
		: null;
}

function readSwupCurrentHistoryIndex(): number | null {
	if (typeof window === "undefined") return null;
	const rawIndex = (
		window as Window & { swup?: { currentHistoryIndex?: unknown } }
	).swup?.currentHistoryIndex;
	return typeof rawIndex === "number" && Number.isFinite(rawIndex)
		? Math.max(0, Math.floor(rawIndex))
		: null;
}

/**
 * 在 Swup `content:replace` 同步替换 DOM 返回的同一调用栈（0 microtask 间隙）立即推进页面实例号、
 * 中立首页导航态与已提交路径真源，确保新插入的已缓存 `<astro-island>` 在任何 microtask 水合前
 * 均读取到最新 `pageInstanceId`、`committedPathname` 与 `historyIndex`（闭合 R-C03-B3B-CORE P0-1）。
 */
function commitSwapNavigationState(visit?: SwupContentReplaceVisitLike): {
	targetUrl: string;
	targetPathOnly: string;
	isPopState: boolean;
} {
	const targetUrl =
		visit?.to?.url ||
		`${window.location.pathname || "/"}${window.location.search || ""}`;
	const targetPathOnly = parseCommittedRouteParts(targetUrl).pathname;
	const isPopState = Boolean(visit?.history?.popstate);

	if (visit && typeof visit === "object" && committedSwapVisits.has(visit)) {
		return { targetUrl, targetPathOnly, isPopState };
	}

	const nextPageInstanceId = bumpPageInstance();
	resetThemeSwitchVisualLock();
	clearPendingThemeSwitchAnchor();

	const prevHomeNav = getCurrentHomeFeedNavigation();
	const stateHistoryIndex =
		readWindowHistoryIndex() ?? readSwupCurrentHistoryIndex();
	const historyAction =
		visit?.history?.action === "replace" ||
		(!isPopState &&
			stateHistoryIndex !== null &&
			stateHistoryIndex === prevHomeNav.historyIndex)
			? "replace"
			: "push";
	const nextHistoryIndex =
		stateHistoryIndex !== null
			? stateHistoryIndex
			: isPopState
				? Math.max(1, prevHomeNav.historyIndex - 1)
				: historyAction === "replace"
					? prevHomeNav.historyIndex
					: prevHomeNav.historyIndex + 1;

	setCurrentHomeFeedNavigation({
		pageInstanceId: nextPageInstanceId,
		entryReason: isPopState ? "history" : "explicit",
		historyIndex: nextHistoryIndex,
		historyAction,
	});
	setCommittedPathname(targetUrl);
	// P1-4：新页在 content:replace 已正式提交，立即清零未提交访问窗口，确保 animatePageIn 期间新页 onMount 可安全清理 ?token= 与同步查询串
	clearSwupVisitUncommitted();

	if (visit && typeof visit === "object") {
		committedSwapVisits.add(visit);
	}
	return { targetUrl, targetPathOnly, isPopState };
}
let pageLoadedTimer: number | null = null;
let visitEndTimer: number | null = null;
let sidebarRefreshTimer: number | null = null;
let mobilePostListTimer: number | null = null;
let themeChangeSidebarTimer: number | null = null;

function clearScheduledVisitTimers(): void {
	if (pageLoadedTimer !== null) {
		window.clearTimeout(pageLoadedTimer);
		pageLoadedTimer = null;
	}
	if (visitEndTimer !== null) {
		window.clearTimeout(visitEndTimer);
		visitEndTimer = null;
	}
	if (sidebarRefreshTimer !== null) {
		window.clearTimeout(sidebarRefreshTimer);
		sidebarRefreshTimer = null;
	}
	if (mobilePostListTimer !== null) {
		window.clearTimeout(mobilePostListTimer);
		mobilePostListTimer = null;
	}
	if (themeChangeSidebarTimer !== null) {
		window.clearTimeout(themeChangeSidebarTimer);
		themeChangeSidebarTimer = null;
	}
}

/**
 * Swup 页面切换编排（从 Layout.astro 迁出）。
 * 注册 link:click / page:load / content:replace / visit:start / page:view / visit:end 钩子。
 */
function registerSwupHooks(): void {
	// P1-1：若 setupSwupTransitions() 早于 new Swup() 执行，swup:enable 注册钩子时立即按真实 Swup 初始索引校准并迁移首屏历史桶
	const liveInitialHistoryIndex =
		readWindowHistoryIndex() ?? readSwupCurrentHistoryIndex();
	if (liveInitialHistoryIndex !== null) {
		syncInitialHomeFeedHistoryIndex(liveInitialHistoryIndex);
	}

	window.swup.hooks.before("content:replace", () => {
		pendingPreSwapSnapshot = captureSwupPreSwapSnapshot();
		pendingWorkspaceSnapshot = captureWorkspaceTransitionSnapshot();
	});

	window.swup.hooks.replace(
		"content:replace",
		(
			visit: SwupContentReplaceVisitLike,
			args: unknown,
			defaultHandler: (v: SwupContentReplaceVisitLike, a: unknown) => unknown,
		) => {
			const result = defaultHandler(visit, args);
			commitSwapNavigationState(visit);
			return result;
		},
	);

	const cleanupOwnedActiveVisit = (visitSeq: number) => {
		pendingPreSwapSnapshot = null;
		pendingWorkspaceSnapshot = null;
		clearScheduledVisitTimers();
		cancelSwupNavScroll();
		cancelCenterContentLeaveAnimation();
		cancelWorkspaceTransitionAnimations();
		// 清理 Swup 在 VisitState.LEAVING 阶段挂上的 html.is-animating / is-leaving，避免旧页锁在 opacity: 0
		const swupWithClasses = window.swup as unknown as {
			classes?: { clear?: () => void };
		};
		swupWithClasses?.classes?.clear?.();
		finishProgressBar();
		document.documentElement.classList.remove("is-page-transitioning");
		// 流萤模式下若中止于 animation:out:start 后，按真实已提交路径恢复 body.is-home 与 #navbar[data-is-home]
		if (!document.documentElement.hasAttribute("data-home-theme-active")) {
			const committedPath = getCommittedPathname();
			const isWorkspace =
				document.documentElement.getAttribute("data-scroll-owner") ===
					"workspace" ||
				document.documentElement.hasAttribute("data-chat-page");
			const restoredHome = !isWorkspace && pathsEqual(committedPath, url("/"));
			document.body.classList.toggle("is-home", restoredHome);
			const navbar = document.getElementById("navbar");
			if (navbar) {
				navbar.setAttribute("data-is-home", String(restoredHome));
			}
			syncBannerHomeTextVisibility();
			updateNavbarTransparency(
				document.documentElement.getAttribute(
					"data-wallpaper-mode",
				) as WALLPAPER_MODE,
			);
		}
		window.dispatchEvent(
			new CustomEvent(SWUP_VISIT_ROLLBACK_EVENT, {
				detail: { visitSeq },
			}),
		);
		clearSwupVisitUncommitted(visitSeq);
	};

	const cleanupInterruptedVisit = (visit?: unknown) => {
		swupVisitTracker.handleFailure(visit, cleanupOwnedActiveVisit);
	};

	window.swup.hooks.on("visit:abort", cleanupInterruptedVisit);
	window.swup.hooks.on("fetch:error", cleanupInterruptedVisit);
	window.swup.hooks.on("fetch:timeout", cleanupInterruptedVisit);

	// 外层透传 page:load：守卫 @swup/preload-plugin 吞错返回 undefined 与离线 TypeError，
	// 仅清理匹配当前活动 visit 的自有资源，绝不误伤背景预取失败时的模态框或另一条导航，也不改 Swup 内部 navigating。
	window.swup.hooks.replace(
		"page:load",
		(
			visit: SwupVisitLike,
			args: SwupPageLoadArgsLike,
			defaultHandler: (
				v: unknown,
				a: SwupPageLoadArgsLike,
			) => Promise<SwupPageDataLike | undefined> | SwupPageDataLike | undefined,
		) => {
			const rawSwup = window.swup as unknown as {
				fetchPage?: (
					url: string,
					options?: unknown,
				) => Promise<SwupPageDataLike | undefined>;
			};
			const fallbackFetch =
				typeof rawSwup?.fetchPage === "function"
					? (url: string, options?: unknown) =>
							rawSwup.fetchPage?.(url, options)
					: null;
			return swupVisitTracker.guardPageLoad(
				visit,
				args,
				defaultHandler,
				fallbackFetch,
				cleanupOwnedActiveVisit,
			);
		},
	);

	window.swup.hooks.replace(
		"scroll:top",
		(
			visit: unknown,
			args: unknown,
			defaultHandler: (v: unknown, a: unknown) => unknown,
		) => {
			if (document.documentElement.hasAttribute("data-home-theme-active")) {
				smoothScrollCurrentPageToTop();
				return;
			}
			return defaultHandler(visit, args);
		},
	);

	// 非首页全屏模式与 overlay 一致（内容在最上面），首页 hero 结构回顶即可，
	// 均无需自定义 swup 回顶行为，保留默认滚动到顶部
	// TODO: temp solution to change the height of the banner
	window.swup.hooks.on(
		"link:click",
		(_visit: unknown, { el }: { el: HTMLAnchorElement }) => {
			// Remove the delay for the first time page load
			document.documentElement.style.setProperty("--content-delay", "0ms");

			// 同页链接点击不需要过渡保护（必须同时比对 pathname 与 search，防止 /archive/?category=A -> ?category=B 误判同页）；
			// 非同页的 is-page-transitioning 统一在 visit:start 添加（晚于前一条 visit:abort，避免微任务竞态被误删）。
			const targetHref = el.getAttribute("href") || "";
			let targetPathname = targetHref;
			let targetSearch = "";
			try {
				const parsed = new URL(targetHref, window.location.href);
				targetPathname = parsed.pathname;
				targetSearch = parsed.search;
			} catch {}
			const isSamePage =
				pathsEqual(targetPathname, getCommittedPathname()) &&
				targetSearch === getCommittedSearch();
			if (isSamePage) {
				document.documentElement.classList.remove("is-page-transitioning");
			}

			const navbar = document.getElementById("navbar-wrapper");
			if (navbar && navbarMode === "dynamic") {
				// 切页时先显示导航栏，避免新页从隐藏态开始；滚动逻辑会随滚动位置重新判断
				navbar.classList.remove("navbar-hidden");
				document.body.classList.remove("dynamic-navbar-hidden");
			} else if (navbar) {
				// fixed / static：切页时先显示导航栏，避免残留上一页（如滚到底部时隐藏）的 navbar-hidden，
				// 否则从其它页面切回首页时导航栏会保持隐藏、不再跨壁纸显示
				navbar.classList.remove("navbar-hidden");
			}
		},
	);
	window.swup.hooks.on(
		"content:replace",
		(visit?: SwupContentReplaceVisitLike) => {
			const snapshot = pendingPreSwapSnapshot;
			pendingPreSwapSnapshot = null;
			const workspaceSnapshot = pendingWorkspaceSnapshot;
			pendingWorkspaceSnapshot = null;
			const rootEl = document.documentElement;
			const wasCustomActive =
				snapshot?.wasCustomActive ??
				rootEl.getAttribute("data-theme-chrome") === "persistent";
			const wasWorkspace =
				snapshot?.wasChatPage ??
				rootEl.getAttribute("data-scroll-owner") === "workspace";

			// 主路径已由 hooks.replace("content:replace") 在 DOM 替换后 0 microtask 间隙原子推进；
			// 此处幂等复用（并在未经过 replace 钩子的测试场景下自动兜底提交）；
			// R-C03-B3B-CORE-R2 P1-1：若微任务间隙中在途本地换肤已完成并剥离 ?theme=，严禁用陈旧 visit.to.url 倒写污染 committedSearch
			const alreadyCommittedByReplace = Boolean(
				visit && typeof visit === "object" && committedSwapVisits.has(visit),
			);
			const { targetUrl, targetPathOnly, isPopState } =
				commitSwapNavigationState(visit);
			const routeSyncUrl =
				alreadyCommittedByReplace &&
				normalizeRoutePathname(getCommittedPathname()) ===
					normalizeRoutePathname(targetPathOnly)
					? getCommittedUrl()
					: targetUrl;
			const intentSeqAtVisitStart =
				visit && typeof visit === "object"
					? visitIntentSeqMap.get(visit)
					: undefined;

			// 先清理上一页残留的全站浮层，并仅回收断连或离页聊天工作区遗留的模态隔离句柄（闭合 D-2，不无差别误清外部活跃模态）
			closeAllSiteOverlays();
			const hasChatPage = Boolean(document.getElementById("chat-page"));
			reclaimDisconnectedSiteModalHandles(
				(entry) =>
					Boolean(entry.panelEl && !entry.panelEl.isConnected) ||
					(entry.role === "workspace-modal" && !hasChatPage),
			);

			// 先执行聊天室运行时与原版壁纸幕布切换（隔离存储或外部辅助异常，绝不阻断核心主题路由同步）
			try {
				transitionChatPageWithWallpaper(visit?.to?.url);
			} catch (err) {
				console.error("[Swup] transitionChatPageWithWallpaper failed:", err);
			}
			syncHomeThemeForRoute(routeSyncUrl, { intentSeqAtVisitStart });

			const nowCustomActive =
				rootEl.getAttribute("data-theme-chrome") === "persistent";
			const nowWorkspace =
				rootEl.getAttribute("data-scroll-owner") === "workspace";
			const classicIsHome =
				!nowWorkspace && pathsEqual(targetPathOnly, url("/"));

			// 补齐浏览器前进/后退（popstate 跳过 link:click 与 animation:out:start）下的原版顶栏与 body.is-home 同步
			document.body.classList.toggle("is-home", classicIsHome);
			const classicNavbarWrapper = document.getElementById("navbar-wrapper");
			classicNavbarWrapper?.classList.remove("navbar-hidden");
			document.body.classList.remove("dynamic-navbar-hidden");
			syncLastScrollTop();

			const navbar = document.getElementById("navbar");
			if (navbar) {
				navbar.setAttribute("data-is-home", String(classicIsHome));
			}

			// 流萤模式下在 content:replace 与 data-theme-layout 同拍立即刷新列几何与侧栏显隐（早于 content:scroll 与入场动画，避免 /404/ ↔ / 二次跳变）
			if (!nowCustomActive) {
				updateMainGridCols();
				updateSidebarComponentsVisibility();
			}

			if (
				!nowCustomActive &&
				(wasWorkspace !== nowWorkspace || (!isPopState && wasCustomActive))
			) {
				window.scrollTo({ top: 0, behavior: "instant" });
			}

			// 自定义主题切页滚屏编排：新页 HTML/DOM 已就绪并同步 data-mj-is-home 后，
			// 按左右双侧栏底边吸附的视觉解吸距离截断起点，再平滑可打断地滚回顶部 0
			if (nowCustomActive) {
				const hasHash = Boolean(visit?.to?.hash || targetUrl?.includes("#"));
				const liveHashTarget = hasHash
					? resolveLiveHashTarget(visit?.to?.hash, targetUrl)
					: null;
				const hasLiveHashAnchor = Boolean(liveHashTarget);

				runSwupPostSwapScroll(snapshot, {
					nowCustomActive,
					nowChatPage: nowWorkspace,
					isPopState,
					hasLiveHashAnchor,
					liveHashTarget,
					visit,
				});
			}

			// 全站主题切页动效：进出聊天室走专属双向导航栏靠边 FLIP + 工作区展开/收拢动画，普通页走统一下移淡入
			if (wasWorkspace !== nowWorkspace) {
				playWorkspaceEnterTransition(workspaceSnapshot, {
					wasWorkspace,
					nowWorkspace,
					nowCustomActive,
					isPopState,
				});
			} else if (!isPopState && !nowWorkspace) {
				playCenterContentEnterAnimation();
			}

			initializeFloatingPanels();

			// 将非首屏 DOM 扫描延后一拍，避免在切页滚顶动画首帧争抢主线程导致掉帧
			const runDeferredEnhancements = () => {
				scheduleContentOverflowEnhancements();
				import("@/utils/icon-loader").then(({ initIconLoader }) => {
					initIconLoader();
				});
			};
			if (nowCustomActive && !isPopState && !nowWorkspace) {
				window.setTimeout(runDeferredEnhancements, 220);
			} else {
				runDeferredEnhancements();
			}

			// 重新初始化原版流萤 semifull 模式的滚动检测
			if (navbar && !nowCustomActive) {
				const transparentMode = navbar.getAttribute("data-transparent-mode");
				const navWallpaperMode = document.documentElement.getAttribute(
					"data-wallpaper-mode",
				);

				if (
					transparentMode === "semifull" &&
					navWallpaperMode !== "fullscreen"
				) {
					if (typeof window.initSemifullScrollDetection === "function") {
						window.initSemifullScrollDetection();
					}
				}
			}
		},
	);

	window.swup.hooks.on(
		"visit:start",
		(visit: {
			from?: { url?: string };
			to: { url: string };
			animation?: { wait?: boolean };
			scroll?: { reset?: boolean };
		}) => {
			if (!hasCommittedPathname()) {
				setCommittedPathname(
					visit?.from?.url ||
						`${window.location.pathname || "/"}${window.location.search || ""}`,
				);
			}
			// F09 / C-2：离页前补采当前首页可见文章锚点，严格写入 homeFeedState 记录的当前页 historyIndex（严禁读已被 popstate 切换的 window.history.state.index）
			const leavingPath = getCommittedPathname();
			const leavingPage = resolvePageDescriptor(
				leavingPath,
				readDeclaredPageHintFromDom(),
			);
			if (leavingPage.isHome) {
				const leavingNav = getCurrentHomeFeedNavigation();
				const visibleAnchor = captureVisibleHomePostAnchor(document);
				const leavingMeta = getHomeThemeMeta(getStoredHomeTheme());
				patchHomeFeedHistoryAnchor({
					historyIndex: leavingNav.historyIndex,
					pathname: leavingPath,
					familyId: leavingMeta.family,
					anchorPostId: visibleAnchor?.postId ?? null,
					anchorOffsetPx: visibleAnchor?.relativeOffsetPx ?? null,
					preserveFilters: leavingMeta.hasCustomHomeFeed,
				});
			}
			if (visit && typeof visit === "object") {
				const startedSeq = swupVisitTracker.beginVisit(visit);
				markSwupVisitUncommitted(startedSeq);
				visitIntentSeqMap.set(visit, getSelectionIntentSeq());
			}
			clearScheduledVisitTimers();
			cancelSwupNavScroll();
			// 在 visit:start（严格晚于前一条 visit:abort）统一添加页面切换保护，覆盖链接点击与 swup.navigate()
			document.documentElement.classList.add("is-page-transitioning");
			// 新页 HTML 未拉取完之前绝不隐藏当前页面（Swup 4 官方 wait 选项，顶部进度条照常即时反馈）
			if (visit.animation) {
				visit.animation.wait = true;
			}
			// 自定义主题下由 content:replace 在 syncHomeThemeForRoute 切换 data-mj-is-home 后统一归零或恢复历史位置
			const customOnSource = document.documentElement.hasAttribute(
				"data-home-theme-active",
			);
			const customOnTarget =
				getHomeThemeMeta(getStoredHomeTheme()).chromeHost ===
					"persistent-slots" && isCustomThemeRoute(visit.to?.url || "/");
			if ((customOnSource || customOnTarget) && visit.scroll) {
				visit.scroll.reset = false;
			}
			document.documentElement.style.removeProperty(
				"--measured-scrollbar-gutter",
			);
			const navbarWrapper = document.getElementById("navbar-wrapper");
			navbarWrapper?.classList.remove("navbar-hidden");
			document.body.classList.remove("dynamic-navbar-hidden");
			// Start progress bar（WAAPI 合成线程动画，不强制回流）
			startProgressBar();
		},
	);
	window.swup.hooks.on(
		"animation:out:start",
		(visit: { to: { url: string } }) => {
			const isCustomActive = document.documentElement.hasAttribute(
				"data-home-theme-active",
			);
			const fromChatPage =
				document.documentElement.hasAttribute("data-chat-page");
			const toPathOnly = parseCommittedRouteParts(visit.to.url).pathname;
			const toChatPage = pathsEqual(toPathOnly, url("/chat/"));

			// 自定义主题博客页间切页：先播统一下移淡出动画，再保留滚动位置交由 content:replace 平滑滚顶衔接
			if (isCustomActive && !fromChatPage && !toChatPage) {
				playCenterContentLeaveAnimation();
				return;
			}

			// 博客页 ↔ 聊天室双向切页：离场前先播柔和淡出动画，保留当前视口位置避免先跳顶再切换的割裂感
			if (fromChatPage !== toChatPage) {
				playWorkspaceLeaveAnimation(fromChatPage ? "from-chat" : "to-chat");
				if (isCustomActive) {
					return;
				}
			}

			const bodyElement = document.querySelector("body") as HTMLElement;
			const isHomePage = pathsEqual(toPathOnly, url("/"));

			// 仅在新页 HTML 已拉取就绪（animation:out:start）时才执行回顶与 FLIP，
			// 避免慢速页面（如 /fcircle/）拉取期间提前跳顶；进出聊天室时延后到 content:replace 归零
			if (window.innerWidth >= 768 && !fromChatPage && !toChatPage) {
				window.scrollTo({ top: 0, behavior: "instant" });
			}

			// 更新首页状态（body.is-home 驱动 CSS --content-top 等）；
			// 进出聊天室时延后至 content:replace 与 data-chat-page 原子同步，避免提前触发横幅/边距二次跳变
			const wasHome = bodyElement.classList.contains("is-home");
			const contentPanel = document.querySelector(
				".content-panel",
			) as HTMLElement | null;
			// FLIP 只在 is-home 状态变化（首页↔非首页）时才有意义；进出独立全屏聊天室跳过内容面板 FLIP，避免垂直错位
			if (
				isHomePage !== wasHome &&
				!fromChatPage &&
				!toChatPage &&
				contentPanel
			) {
				const oldTop = contentPanel.getBoundingClientRect().top; // 类切换前读
				bodyElement.classList.toggle("is-home", isHomePage);
				const newTop = contentPanel.getBoundingClientRect().top; // 类切换后读
				const delta = oldTop - newTop;
				// 全屏首页↔非首页 delta ≈ 92vh，总是超过 0.75 视口，此前被跳过导致内容区瞬间跳变；
				// 现在放行，改用与移动端横幅模式完全一致的标准 FLIP（强制回流提交 invert + CSS 过渡），
				// 让内容区整屏丝滑上移/下移（非全屏仍受 0.75 视口阈值保护）
				const isFullscreen =
					document.documentElement.getAttribute("data-wallpaper-mode") ===
					"fullscreen";
				if (
					delta !== 0 &&
					(isFullscreen || Math.abs(delta) <= window.innerHeight * 0.75)
				) {
					// 标准 FLIP：禁用过渡→设 invert transform→回流提交→启用过渡→移除 transform（触发合成动画）
					// 不再设置 will-change:transform——它把整个 .content-panel（含全页文字）预先且持续地提升为
					// 独立合成层，软导航结束后的旧光栅贴图因该提示而保留，导致残留发糊（#615）。
					// transform 过渡本身会在动画期间由浏览器自动提升到合成层（compositor 驱动，丝滑不减），
					// 动画结束后自动降级并按普通路径重光栅，文字恢复清晰。
					contentPanel.style.transition = "none";
					contentPanel.style.transform = `translateY(${delta}px)`;
					void contentPanel.offsetWidth;
					contentPanel.style.transition = "";
					contentPanel.style.transform = "";
				}
			}

			// Control navbar transparency based on page
			const navbar = document.getElementById("navbar");
			if (navbar) {
				navbar.setAttribute("data-is-home", isHomePage.toString());

				// 重新初始化semifull模式的滚动检测
				// （全屏模式跳过：导航栏状态由 updateNavbarTransparency 统一管理，
				//   避免切换页面时 initSemifullScrollDetection 重置 scrolled 导致背景闪烁）
				const transparentMode = navbar.getAttribute("data-transparent-mode");
				const navWallpaperMode = document.documentElement.getAttribute(
					"data-wallpaper-mode",
				);
				if (
					transparentMode === "semifull" &&
					navWallpaperMode !== "fullscreen"
				) {
					// 重新调用初始化函数来重新绑定滚动事件
					if (typeof window.initSemifullScrollDetection === "function") {
						window.initSemifullScrollDetection();
					}
				}
			}

			// 在移动端禁用文章列表容器的过渡动画，防止与主内容区位置变化冲突
			if (window.innerWidth < 1024) {
				const postListContainer = document.getElementById(
					"post-list-container",
				);
				if (postListContainer) {
					postListContainer.style.transition = "none";
				}
			}
		},
	);
	window.swup.hooks.on("page:view", () => {
		const viewVisitSeq = swupVisitTracker.getCurrentVisitSeq();
		const isCustomActive = document.documentElement.hasAttribute(
			"data-home-theme-active",
		);
		if (!isCustomActive) {
			// 更新网格列数和侧边栏组件可见性
			updateMainGridCols();
			updateSidebarComponentsVisibility();

			// 过渡结束后再量一次，避免顶部组件未就绪时读到 offsetHeight=0 而误删 mb-4
			if (sidebarRefreshTimer !== null) {
				window.clearTimeout(sidebarRefreshTimer);
			}
			sidebarRefreshTimer = window.setTimeout(() => {
				sidebarRefreshTimer = null;
				if (swupVisitTracker.getCurrentVisitSeq() !== viewVisitSeq) return;
				updateSidebarComponentsVisibility();
			}, 300);

			// 页面切换完成后，同步全屏模式的标题视差位移（Swup 已替换容器内容）
			updateFullscreenTitleParallax();
			syncFullscreenOverlays();
			syncFullscreenBlur();
			// 页面切换后同步首页标题显隐（body.is-home 已更新，按新页面重算 hidden 类）
			syncBannerHomeTextVisibility();
			// 页面切换后按新页面刷新导航栏透明状态（全屏首页动态透明 / 非首页完全透明）
			updateNavbarTransparency(
				document.documentElement.getAttribute(
					"data-wallpaper-mode",
				) as WALLPAPER_MODE,
			);

			// 在移动端恢复文章列表容器的过渡动画（在主内容区位置动画完成后）
			const isMobile = window.innerWidth < 1024;
			if (isMobile) {
				if (mobilePostListTimer !== null) {
					window.clearTimeout(mobilePostListTimer);
				}
				mobilePostListTimer = window.setTimeout(() => {
					mobilePostListTimer = null;
					if (swupVisitTracker.getCurrentVisitSeq() !== viewVisitSeq) return;
					const postListContainer = document.getElementById(
						"post-list-container",
					);
					if (postListContainer) {
						postListContainer.style.transition = "";
					}
				}, 600); // 等待主内容区动画完成（0.4s + 0.1s delay + 100ms buffer）
			}
		}

		// 同步主题状态 - 解决跨标签页切明暗或从首页进入文章页面时 html.dark 与代码块主题撕裂问题
		const storedTheme =
			safeGetStorageItem("theme") ||
			siteConfig.themeColor.defaultMode ||
			"light";
		let isDark = false;

		// 处理 system 模式
		if (storedTheme === "system") {
			isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
		} else {
			isDark = storedTheme === "dark";
		}

		if (document.documentElement.classList.contains("dark") !== isDark) {
			document.documentElement.classList.toggle("dark", isDark);
		}

		const expectedTheme = isDark
			? expressiveCodeConfig.darkTheme
			: expressiveCodeConfig.lightTheme;
		const currentTheme = document.documentElement.getAttribute("data-theme");

		// 如果主题不匹配，静默更新（不触发事件，避免重新加载效果）
		if (currentTheme !== expectedTheme) {
			document.documentElement.setAttribute("data-theme", expectedTheme);
		}

		// 检查当前页面是否包含评论区，如果是则触发自定义事件用于初始化评论系统（绑定 visitSeq 防止旧访问定时器污染新页）
		const scheduledSeq = swupVisitTracker.getCurrentVisitSeq();
		if (pageLoadedTimer !== null) {
			window.clearTimeout(pageLoadedTimer);
		}
		pageLoadedTimer = window.setTimeout(() => {
			pageLoadedTimer = null;
			if (swupVisitTracker.getCurrentVisitSeq() !== scheduledSeq) return;
			if (
				document.getElementById("tcomment") ||
				document.getElementById("waline") ||
				document.getElementById("post-comments")
			) {
				// 触发自定义事件，通知评论系统页面已完全加载
				const committedPath = getCommittedPathname();
				const pageLoadedEvent = new CustomEvent("firefly:page:loaded", {
					detail: {
						path: committedPath,
						timestamp: Date.now(),
					},
				});
				document.dispatchEvent(pageLoadedEvent);
				console.log(
					"Layout: 触发 firefly:page:loaded 事件，路径:",
					committedPath,
				);
			}
		}, 300);
	});
	window.swup.hooks.on("visit:end", (visit: { to: { url: string } }) => {
		// P2-1：校验归属当前活动访问，杜绝乱序旧 visit:end 误清较新在途访问的未提交窗口与 is-page-transitioning
		if (visit && !swupVisitTracker.isActiveVisit(visit)) {
			return;
		}
		const completedSeq = swupVisitTracker.getCurrentVisitSeq();
		swupVisitTracker.completeVisit(visit);
		clearSwupVisitUncommitted(completedSeq);
		// Finish progress bar（WAAPI：快速填满后淡出）
		finishProgressBar();

		if (visitEndTimer !== null) {
			window.clearTimeout(visitEndTimer);
		}
		visitEndTimer = window.setTimeout(() => {
			visitEndTimer = null;
			if (swupVisitTracker.getCurrentVisitSeq() !== completedSeq) return;
			// 移除页面切换保护，恢复过渡动画
			document.documentElement.classList.remove("is-page-transitioning");
			if (!document.documentElement.hasAttribute("data-home-theme-active")) {
				scrollFunction();
			}
		}, 200);
	});
}

/** 注册 Swup 钩子（swup 就绪时立即执行，否则等待 swup:enable 事件） */
export function setupSwupTransitions(): void {
	if (typeof window !== "undefined") {
		const win = window as Window & {
			__lengxiReplaceCommittedUrl?: typeof replaceCommittedPageUrl;
			__lengxiPushCommittedHash?: typeof pushCommittedPageHash;
			__lengxiGetCurrentPageInstanceId?: typeof getCurrentPageInstanceId;
		};
		win.__lengxiReplaceCommittedUrl = replaceCommittedPageUrl;
		win.__lengxiPushCommittedHash = pushCommittedPageHash;
		win.__lengxiGetCurrentPageInstanceId = getCurrentPageInstanceId;

		if (!hasCommittedPathname()) {
			setCommittedPathname(
				`${window.location.pathname || "/"}${window.location.search || ""}`,
			);
		}
		syncInitialHomeFeedHistoryIndex(
			readWindowHistoryIndex() ?? readSwupCurrentHistoryIndex() ?? 1,
		);
		window.addEventListener(HOME_THEME_CHANGE_EVENT, (e) => {
			const detail = (
				e as CustomEvent<{
					themeId?: string;
					family?: string;
					chromeHost?: FamilyChromeHost;
					sameFamily?: boolean;
					scrollOwner?: PageScrollOwner;
					fromCrossPageCommit?: boolean;
				}>
			).detail;
			// 跨页延迟提交的换肤不掐断新页正在进行的 Swup 滚顶；但若已切离常驻 Hero 家族或目标无 Hero，立即中止在途 Hero FLIP
			if (!detail?.fromCrossPageCommit) {
				cancelSwupNavScroll();
			} else if (
				detail.chromeHost !== "persistent-slots" ||
				!detail.sameFamily ||
				document.documentElement.getAttribute("data-region-hero") !== "on"
			) {
				cancelHeroFlipTransition();
			}
			// 按中立 chromeHost === "astro-static" 判定静态宿主刷新，不再硬编码具体家族名
			if (detail?.chromeHost !== "astro-static") return;
			const isWorkspace =
				detail?.scrollOwner === "workspace" ||
				document.documentElement.getAttribute("data-scroll-owner") ===
					"workspace";
			revealClassicNavbarAndSyncScroll();
			document.body.classList.toggle(
				"is-home",
				!isWorkspace && pathsEqual(getCommittedPathname(), url("/")),
			);
			const themeChangeVisitSeq = swupVisitTracker.getCurrentVisitSeq();
			if (themeChangeSidebarTimer !== null) {
				window.clearTimeout(themeChangeSidebarTimer);
				themeChangeSidebarTimer = null;
			}
			requestAnimationFrame(() => {
				if (document.documentElement.hasAttribute("data-home-theme-active")) {
					return;
				}
				revealClassicNavbarAndSyncScroll();
				updateMainGridCols();
				updateSidebarComponentsVisibility();
				updateFullscreenTitleParallax();
				syncFullscreenOverlays();
				syncFullscreenBlur();
				syncBannerHomeTextVisibility();
				updateNavbarTransparency(
					document.documentElement.getAttribute(
						"data-wallpaper-mode",
					) as WALLPAPER_MODE,
				);
				syncLastScrollTop();
				scrollFunction();
				if (typeof window.initSemifullScrollDetection === "function") {
					window.initSemifullScrollDetection();
				}
				if (themeChangeSidebarTimer !== null) {
					window.clearTimeout(themeChangeSidebarTimer);
				}
				themeChangeSidebarTimer = window.setTimeout(() => {
					themeChangeSidebarTimer = null;
					if (
						swupVisitTracker.getCurrentVisitSeq() !== themeChangeVisitSeq ||
						document.documentElement.hasAttribute("data-home-theme-active")
					) {
						return;
					}
					updateSidebarComponentsVisibility();
				}, 260);
			});
		});
	}

	if (window?.swup?.hooks) {
		registerSwupHooks();
	} else {
		document.addEventListener("swup:enable", registerSwupHooks);
	}
}
