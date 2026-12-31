import {
	alignViewportToPostAnchor,
	captureVisibleHomePostAnchorId,
	getHomeFeedState,
	setHomeFeedAnchorPostId,
} from "@/core/homeFeedState";
import {
	extractDeclaredPageHint,
	resolvePageDescriptor,
} from "@/core/pageDescriptor";
import {
	acquireThemeSwitchVisualLock,
	beginSelectionIntent,
	getCommittedThemeId,
	isCurrentPageInstance,
	isLatestSelectionIntent,
	isRealBrowserRuntime,
	setCommittedThemeId,
	setCommittedWallpaperId,
} from "@/core/selectionStore";
import {
	buildThemeDocumentAttributes,
	resolveFamilyPresentation,
	resolveInitialThemeSelection,
	resolveThemeId,
} from "@/core/themeResolver";
import type {
	FamilyChromeHost,
	PageDescriptorHint,
	PageScrollOwner,
} from "@/themes/contracts";
import {
	DEV_THEMES_STORAGE_KEY,
	getDevExtensionDeclarations,
} from "@/themes/dev/runtimeRegistry";
import {
	DEFAULT_PUBLIC_THEME_ID,
	getThemeCatalog,
	SITE_THEME_ROUTE_SYNC_EVENT,
	SITE_THEME_WALLPAPER_MAP_KEY,
} from "@/themes/registry";
import { getRuntimeSiteWallpaperAssets } from "@/themes/wallpaperCatalog";
import { revealClassicNavbarAndSyncScroll } from "@/utils/scroll-utils";
import {
	getHomeThemeMeta,
	getRuntimeFamilyDefinitions,
	getRuntimeThemeCatalog,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEME_STORAGE_KEY,
	type HomeThemeId,
	loadFamilyChromeSlot,
	loadThemeComponent,
	loadThemeSkin,
	resolveHomeThemeId,
	type ThemeFamilyId,
	type ThemeSkinId,
} from "./registry";
import { isCustomThemeRoute } from "./routes";
import { ensureShellDataLoaded } from "./services/shellDataStore.svelte";

/** 向后兼容别名：统一指向 routes.ts / pageDescriptor.ts 单一路由事实源 */
export const isStyledHomeRoute: (pathname: string) => boolean =
	isCustomThemeRoute;

export interface ThemeChangeEventDetail {
	themeId: HomeThemeId;
	family: ThemeFamilyId;
	skin?: ThemeSkinId;
	/** 原子跨主题选图时携带的同步目标壁纸 ID */
	wallpaperId?: string;
	chromeHost: FamilyChromeHost;
	/** 真实家族是否一致（不再与聊天工作区混用） */
	sameFamily: boolean;
	/** 当前页面实例是否跨切换保持挂载（如工作区 /chat/） */
	preservesPageInstance: boolean;
	/** 当前有效滚动负责人 */
	scrollOwner: PageScrollOwner;
}

export interface ThemeSwitchOptions {
	/** 若通过站点壁纸入口触发跨主题切换，传入目标壁纸 ID 以在同一原子提交中一并落盘与广播 */
	wallpaperId?: string;
}

export type ThemeSwitchStatus =
	| "switched"
	| "unchanged"
	| "cancelled"
	| "failed";

/**
 * 读取当前页面显式声明的页面语义：
 * - 当 #swup-container 存在时严格只读取该容器属性，绝不回落读取 <html> 上残留的旧 404 声明；
 * - 仅在不含 #swup-container 的独立页（如 iframe 嵌入页）才读取 <html> 声明。
 */
export function readDeclaredPageHintFromDom(): PageDescriptorHint | undefined {
	if (typeof document === "undefined") return undefined;
	const container = document.getElementById("swup-container");
	return extractDeclaredPageHint(
		container
			? {
					kind: container.getAttribute("data-page-kind-declared"),
					layout: container.getAttribute("data-page-layout-declared"),
				}
			: null,
		{
			kind: document.documentElement.getAttribute("data-page-kind-declared"),
			layout: document.documentElement.getAttribute(
				"data-page-layout-declared",
			),
		},
	);
}

/**
 * 纯读取当前已提交的站点主题 ID（严格只读，绝不作为读取副作用写盘）：
 * 1. 若会话内已通过切换或显式初始化提交过选择，直接返回会话真源（隐私模式写盘失败时仍保住当前选择）；
 * 2. 否则读取首帧 `HomeThemeInit.astro` 已提交到 `<html>` 的 `data-site-theme` / `data-home-theme`（当 `?devThemes=0` 时过滤 dev 主题）；
 * 3. 若均未就绪则按同源纯解析函数从环境只读计算默认值。
 */
export function getStoredHomeTheme(): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;

	let devDisabledByQuery = false;
	let queryTheme: string | null = null;
	try {
		const params = new URLSearchParams(window.location.search);
		devDisabledByQuery = params.get("devThemes") === "0";
		queryTheme = params.get("theme");
	} catch {
		queryTheme = null;
	}

	const activeCatalog = devDisabledByQuery
		? getThemeCatalog()
		: getRuntimeThemeCatalog();

	// 1. 若会话内已提交选择且当前目录允许（非 devThemes=0 强制退回），以会话真源为准
	const committed = getCommittedThemeId();
	if (committed) {
		const validCommitted = resolveThemeId(committed, activeCatalog);
		if (validCommitted) {
			return validCommitted.theme.id as HomeThemeId;
		}
	}

	// 2. 文档已提交属性（由首帧 HomeThemeInit.astro 唯一写入）作为初始化真源，避免重复解析打架
	if (typeof document !== "undefined") {
		const docAttr =
			document.documentElement.getAttribute("data-site-theme") ||
			document.documentElement.getAttribute("data-home-theme");
		const validDoc = resolveThemeId(docAttr, activeCatalog);
		if (validDoc) {
			return validDoc.theme.id as HomeThemeId;
		}
	}

	// 3. 兜底只读解析（不写盘）
	let storedTheme: string | null = null;
	let legacyWallpaperId: string | null = null;
	try {
		storedTheme = window.localStorage.getItem(HOME_THEME_STORAGE_KEY);
		legacyWallpaperId = window.localStorage.getItem("lengxi-hero-wallpaper-v2");
	} catch {
		// ignore storage restriction
	}

	const resolved = resolveInitialThemeSelection({
		queryTheme,
		storedTheme,
		legacyWallpaperId,
		defaultThemeId: DEFAULT_PUBLIC_THEME_ID,
		catalog: activeCatalog,
		wallpapers: getRuntimeSiteWallpaperAssets(),
	});

	return resolved.themeId as HomeThemeId;
}

/**
 * 仅在明确边界（首帧后首次水合、历史前进后退或外部 URL 参数变更）调用，
 * 将 URL 显式 `?theme=` / `?devThemes=0` 同步至会话真源与本地存储。
 */
export function syncThemeSelectionFromExternalBoundary(): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;

	let devDisabledByQuery = false;
	let queryTheme: string | null = null;
	try {
		const params = new URLSearchParams(window.location.search);
		devDisabledByQuery = params.get("devThemes") === "0";
		queryTheme = params.get("theme");
	} catch {
		queryTheme = null;
	}

	if (devDisabledByQuery) {
		try {
			window.localStorage.removeItem(DEV_THEMES_STORAGE_KEY);
			const prevStored = (
				window.localStorage.getItem(HOME_THEME_STORAGE_KEY) || ""
			).trim();
			if (
				import.meta.env.DEV &&
				getDevExtensionDeclarations().some((d) => d.id === prevStored)
			) {
				window.localStorage.setItem(
					HOME_THEME_STORAGE_KEY,
					DEFAULT_PUBLIC_THEME_ID,
				);
			}
		} catch {
			// ignore storage restriction
		}
	}

	const activeCatalog = devDisabledByQuery
		? getThemeCatalog()
		: getRuntimeThemeCatalog();

	// 优先处理显式 URL 参数
	if (queryTheme) {
		const queryResolved = resolveThemeId(queryTheme, activeCatalog);
		if (queryResolved) {
			setCommittedThemeId(queryResolved.theme.id);
			try {
				window.localStorage.setItem(
					HOME_THEME_STORAGE_KEY,
					queryResolved.theme.id,
				);
			} catch {
				// ignore storage restriction
			}
			return queryResolved.theme.id as HomeThemeId;
		}
	}

	const current = getStoredHomeTheme();
	setCommittedThemeId(current);
	return current;
}

/**
 * 显式处理跨标签页 / 同源 iframe（如 `/dynamic/comments/`）的 `storage` 事件外部边界：
 * 直接解析新写入的主题 ID，更新会话真源并同步文档属性与主题变更事件，避免读取旧文档属性导致同步失效。
 */
export function syncThemeSelectionFromStorageEvent(
	rawValue: string | null,
): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;
	const catalog = getRuntimeThemeCatalog();
	const resolved = resolveThemeId(rawValue, catalog);
	const nextId = (resolved?.theme.id ?? DEFAULT_PUBLIC_THEME_ID) as HomeThemeId;
	const prevId = getCommittedThemeId() ?? getStoredHomeTheme();
	setCommittedThemeId(nextId);
	applyHomeThemeToDocument(nextId);

	if (prevId !== nextId) {
		const prevMeta = getHomeThemeMeta(prevId);
		const nextMeta = getHomeThemeMeta(nextId);
		const currentPage = resolvePageDescriptor(
			window.location.pathname,
			readDeclaredPageHintFromDom(),
		);
		const presentation = resolveFamilyPresentation(
			nextMeta,
			currentPage,
			getRuntimeFamilyDefinitions(),
		);
		window.dispatchEvent(
			new CustomEvent<ThemeChangeEventDetail>(HOME_THEME_CHANGE_EVENT, {
				detail: {
					themeId: nextId,
					family: nextMeta.family,
					skin: nextMeta.skin,
					chromeHost: presentation.chromeHost,
					sameFamily: prevMeta.family === nextMeta.family,
					preservesPageInstance: presentation.scrollOwner === "workspace",
					scrollOwner: presentation.scrollOwner,
				},
			}),
		);
	}
	return nextId;
}

const GLOBAL_STORAGE_SYNC_KEY = Symbol.for("lengxi.themeStorageSync.v1");

/**
 * 显式幂等注册跨标签页 / 同源 iframe（如 `/dynamic/comments/`）的 `storage` 主题同步监听：
 * - 不再在模块顶层执行副作用，彻底免疫 Astro Dev SSR 残缺 `window` 垫片崩溃；
 * - 仅在真实浏览器注册成功后置位幂等标记，全文档唯一订阅。
 */
export function ensureThemeStorageSyncListener(): void {
	if (!isRealBrowserRuntime()) return;
	const g = globalThis as unknown as Record<symbol, boolean | undefined>;
	if (g[GLOBAL_STORAGE_SYNC_KEY]) return;
	window.addEventListener("storage", (event) => {
		if (event.key === HOME_THEME_STORAGE_KEY) {
			syncThemeSelectionFromStorageEvent(event.newValue);
		}
	});
	g[GLOBAL_STORAGE_SYNC_KEY] = true;
}

export function applyHomeThemeToDocument(
	themeId: HomeThemeId,
	pathname?: string,
	pageHint?: PageDescriptorHint,
): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	const currentPath =
		pathname ??
		(typeof window !== "undefined" ? window.location.pathname : "/");
	const catalog = getRuntimeThemeCatalog();
	const canonicalId = resolveHomeThemeId(themeId) ?? DEFAULT_PUBLIC_THEME_ID;
	const decl = catalog.find((item) => item.id === canonicalId) ?? catalog[0];
	const resolvedHint = pageHint ?? readDeclaredPageHintFromDom();
	const page = resolvePageDescriptor(currentPath, resolvedHint);
	const snapshot = buildThemeDocumentAttributes(
		decl,
		page,
		getRuntimeFamilyDefinitions(),
	);

	if (resolvedHint?.kind) {
		root.setAttribute("data-page-kind-declared", resolvedHint.kind);
	} else {
		root.removeAttribute("data-page-kind-declared");
	}
	if (resolvedHint?.layout) {
		root.setAttribute("data-page-layout-declared", resolvedHint.layout);
	} else {
		root.removeAttribute("data-page-layout-declared");
	}

	for (const [attr, value] of Object.entries(snapshot.set)) {
		if (root.getAttribute(attr) !== value) {
			root.setAttribute(attr, value);
		}
	}
	for (const attr of snapshot.remove) {
		if (root.hasAttribute(attr)) {
			root.removeAttribute(attr);
		}
	}
}

function commitThemeWallpaperRecord(
	themeId: HomeThemeId,
	wallpaperId: string,
): void {
	setCommittedWallpaperId(themeId, wallpaperId);
	if (!isRealBrowserRuntime()) return;
	const win = window as Window & {
		__lengxiSessionWallpapers?: Record<string, string>;
	};
	win.__lengxiSessionWallpapers = {
		...(win.__lengxiSessionWallpapers ?? {}),
		[themeId]: wallpaperId,
	};
	try {
		const raw = window.localStorage.getItem(SITE_THEME_WALLPAPER_MAP_KEY);
		let map: Record<string, string> = {};
		if (raw) {
			const parsed: unknown = JSON.parse(raw);
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
				map = { ...(parsed as Record<string, string>) };
			}
		}
		map[themeId] = wallpaperId;
		window.localStorage.setItem(
			SITE_THEME_WALLPAPER_MAP_KEY,
			JSON.stringify(map),
		);
	} catch {
		// 隐私模式或存储配额受限时保留会话内存态，绝不抛错
	}
}

export function setHomeTheme(
	themeId: HomeThemeId,
	sameFamily = false,
	opts?: {
		preservesPageInstance?: boolean;
		scrollOwner?: PageScrollOwner;
		wallpaperId?: string;
	},
): void {
	if (!isRealBrowserRuntime()) return;
	const canonicalId = resolveHomeThemeId(themeId) ?? DEFAULT_PUBLIC_THEME_ID;
	const meta = getHomeThemeMeta(canonicalId);

	// 1. 原子更新会话内主题与壁纸真源（必须在派发事件前全部落位，杜绝「新主题 + 旧壁纸」中间态）
	setCommittedThemeId(canonicalId);
	if (opts?.wallpaperId) {
		commitThemeWallpaperRecord(canonicalId, opts.wallpaperId);
	}

	try {
		window.localStorage.setItem(HOME_THEME_STORAGE_KEY, canonicalId);
	} catch {
		// ignore storage restriction
	}
	try {
		const url = new URL(window.location.href);
		if (
			url.searchParams.has("theme") &&
			resolveHomeThemeId(url.searchParams.get("theme")) !== canonicalId
		) {
			url.searchParams.delete("theme");
			window.history.replaceState(window.history.state, "", url.toString());
		}
	} catch {
		// ignore history errors
	}
	applyHomeThemeToDocument(canonicalId);

	const currentPage = resolvePageDescriptor(
		window.location.pathname,
		readDeclaredPageHintFromDom(),
	);
	const presentation = resolveFamilyPresentation(
		meta,
		currentPage,
		getRuntimeFamilyDefinitions(),
	);

	window.dispatchEvent(
		new CustomEvent<ThemeChangeEventDetail>(HOME_THEME_CHANGE_EVENT, {
			detail: {
				themeId: canonicalId,
				family: meta.family,
				skin: meta.skin,
				wallpaperId: opts?.wallpaperId,
				chromeHost: presentation.chromeHost,
				sameFamily,
				preservesPageInstance:
					opts?.preservesPageInstance ??
					presentation.scrollOwner === "workspace",
				scrollOwner: opts?.scrollOwner ?? presentation.scrollOwner,
			},
		}),
	);
	if (opts?.wallpaperId) {
		window.dispatchEvent(
			new CustomEvent("lengxi:site-wallpaper-change", {
				detail: {
					themeId: canonicalId,
					wallpaperId: opts.wallpaperId,
					source: "wallpaper-picker",
				},
			}),
		);
	}
}

/**
 * 丝滑切换主题（带明确状态返回值，区分 switched / unchanged / cancelled / failed）：
 * 1. 通过全局 selectionStore 递增共享意图序号并记录当前页面实例 ID；
 * 2. 先准备目标皮肤/主体/壳数据，任一必需资源准备失败即中止并返回 "failed"，保留旧界面与旧偏好；
 * 3. 提交前再次核对最新意图序号；恢复滚动前额外核对页面实例未切换，杜绝跨页恢复旧节点与旧滚动位；
 * 4. 严格区分真实 `sameFamily`、`preservesPageInstance` 与 `scrollOwner`。
 */
export async function switchHomeThemeWithStatus(
	themeId: HomeThemeId,
	options?: ThemeSwitchOptions,
): Promise<ThemeSwitchStatus> {
	if (!isRealBrowserRuntime()) {
		return "failed";
	}

	const canonicalId = resolveHomeThemeId(themeId);
	if (!canonicalId) return "failed";

	// 与选图动作共享单调递增意图序号，并捕获发起时的页面实例 ID
	const { intentSeq: transitionId, pageInstanceId: startPageId } =
		beginSelectionIntent();

	const prevThemeId = getStoredHomeTheme();
	const currentDocTheme =
		document.documentElement.getAttribute("data-home-theme");
	if (canonicalId === prevThemeId && currentDocTheme === canonicalId) {
		setCommittedThemeId(canonicalId);
		if (options?.wallpaperId) {
			commitThemeWallpaperRecord(canonicalId, options.wallpaperId);
			window.dispatchEvent(
				new CustomEvent("lengxi:site-wallpaper-change", {
					detail: {
						themeId: canonicalId,
						wallpaperId: options.wallpaperId,
						source: "wallpaper-picker",
					},
				}),
			);
			return "switched";
		}
		return "unchanged";
	}

	const prevMeta = getHomeThemeMeta(prevThemeId);
	const nextMeta = getHomeThemeMeta(canonicalId);
	const sameFamily = prevMeta.family === nextMeta.family;

	const currentPath = window.location.pathname;
	const page = resolvePageDescriptor(
		currentPath,
		readDeclaredPageHintFromDom(),
	);
	const families = getRuntimeFamilyDefinitions();
	const nextPresentation = resolveFamilyPresentation(nextMeta, page, families);
	const onAdaptedRoute = page.isAdapted;
	const onHomeRoute = page.isHome;
	const preservesPageInstance =
		nextPresentation.scrollOwner === "workspace" || page.kind === "chat";

	const savedScrollY = window.scrollY;
	const currentHomeFeed =
		!sameFamily && onHomeRoute ? getHomeFeedState() : null;
	const hasLocalFilterOrCustomSort = Boolean(
		currentHomeFeed &&
			(currentHomeFeed.selectedCategory ||
				currentHomeFeed.selectedTag ||
				currentHomeFeed.sortBy !== "latest"),
	);
	// 当离开不承接本地筛选/排序的原生首页家族且用户已持有筛选或字数排序时，不以未筛选卡片覆写 anchorPostId
	const shouldCaptureHomeAnchor =
		!sameFamily &&
		onHomeRoute &&
		savedScrollY > 40 &&
		(prevMeta.hasCustomHomeFeed || !hasLocalFilterOrCustomSort);
	const capturedHomeAnchorId = shouldCaptureHomeAnchor
		? captureVisibleHomePostAnchorId(
				document,
				currentHomeFeed?.anchorPostId ?? null,
			)
		: null;
	if (capturedHomeAnchorId) {
		setHomeFeedAnchorPostId(capturedHomeAnchorId);
	}
	const contentCol = preservesPageInstance
		? null
		: document.getElementById("content-column");
	const prevContentViewportTop = contentCol
		? contentCol.getBoundingClientRect().top
		: null;

	const targetNeedsShellData =
		nextPresentation.chromeHost === "persistent-slots" &&
		(nextPresentation.regions.hero ||
			nextPresentation.regions.topbar ||
			nextPresentation.regions.leftRail ||
			nextPresentation.regions.rightRail ||
			nextPresentation.regions.footer);

	if (nextPresentation.chromeHost === "persistent-slots") {
		const chromeSlotPromise = nextMeta.chromeSlotLoader
			? loadFamilyChromeSlot(nextMeta.family)
			: Promise.resolve(null);
		if (sameFamily || preservesPageInstance) {
			const [skin] = await Promise.all([
				nextMeta.skinLoader
					? loadThemeSkin(canonicalId)
					: Promise.resolve({ skinId: nextMeta.skin ?? "" }),
				chromeSlotPromise,
			]);
			if (!isLatestSelectionIntent(transitionId)) return "cancelled";
			if (nextMeta.skinLoader && !skin) return "failed";
		} else if (onHomeRoute && nextPresentation.hasCustomHomeFeed) {
			const [comp, shell] = await Promise.all([
				loadThemeComponent(canonicalId),
				targetNeedsShellData ? ensureShellDataLoaded() : Promise.resolve(true),
				chromeSlotPromise,
			]);
			if (!isLatestSelectionIntent(transitionId)) return "cancelled";
			if (!comp || (targetNeedsShellData && !shell)) return "failed";
		} else if (onAdaptedRoute) {
			const [skin, shell] = await Promise.all([
				nextMeta.skinLoader
					? loadThemeSkin(canonicalId)
					: Promise.resolve({ skinId: nextMeta.skin ?? "" }),
				targetNeedsShellData ? ensureShellDataLoaded() : Promise.resolve(true),
				chromeSlotPromise,
			]);
			if (!isLatestSelectionIntent(transitionId)) return "cancelled";
			if ((nextMeta.skinLoader && !skin) || (targetNeedsShellData && !shell)) {
				return "failed";
			}
		}
	} else if (nextMeta.skinLoader) {
		// 静态宿主家族分支（如流萤分支）同样先准备皮肤样式，失败不提交
		const skin = await loadThemeSkin(canonicalId);
		if (!isLatestSelectionIntent(transitionId)) return "cancelled";
		if (!skin) return "failed";
	}

	if (!isLatestSelectionIntent(transitionId)) return "cancelled";

	const restoreScrollPositionIfValid = () => {
		// 严格先校验最新意图序号且仍处于同一页面实例，绝不跨页恢复旧节点与旧滚动位！
		if (
			!isLatestSelectionIntent(transitionId) ||
			!isCurrentPageInstance(startPageId)
		) {
			return;
		}
		if (preservesPageInstance) return;
		if (
			!sameFamily &&
			onHomeRoute &&
			capturedHomeAnchorId &&
			alignViewportToPostAnchor(capturedHomeAnchorId)
		) {
			if (nextPresentation.chromeHost === "astro-static") {
				revealClassicNavbarAndSyncScroll();
			}
			return;
		}
		const maxScroll = Math.max(
			0,
			document.documentElement.scrollHeight - window.innerHeight,
		);
		let targetY: number;
		if (sameFamily) {
			targetY = Math.min(savedScrollY, maxScroll);
		} else if (onHomeRoute && savedScrollY <= 40) {
			targetY = 0;
		} else if (contentCol?.isConnected && prevContentViewportTop !== null) {
			const postDocTop =
				contentCol.getBoundingClientRect().top + window.scrollY;
			const rawTarget = postDocTop - prevContentViewportTop;
			targetY = Math.max(0, Math.min(Math.round(rawTarget), maxScroll));
		} else {
			targetY = Math.min(savedScrollY, maxScroll);
		}
		if (Math.abs(window.scrollY - targetY) > 1) {
			window.scrollTo({ top: targetY, behavior: "instant" });
		}
		if (nextPresentation.chromeHost === "astro-static") {
			revealClassicNavbarAndSyncScroll();
		}
	};

	const commit = () => {
		// 始终按提交时刻的真实当前页面重算 presentation，绝不将 await 前旧页的 scrollOwner/preservesPageInstance 透传污染事件
		const atCommitPage = resolvePageDescriptor(
			window.location.pathname,
			readDeclaredPageHintFromDom(),
		);
		const atCommitPres = resolveFamilyPresentation(
			nextMeta,
			atCommitPage,
			getRuntimeFamilyDefinitions(),
		);
		if (atCommitPres.chromeHost === "astro-static") {
			revealClassicNavbarAndSyncScroll();
		}
		setHomeTheme(canonicalId, sameFamily, {
			wallpaperId: options?.wallpaperId,
		});
		if (
			!sameFamily &&
			atCommitPres.scrollOwner !== "workspace" &&
			isCurrentPageInstance(startPageId)
		) {
			restoreScrollPositionIfValid();
		}
	};

	// 使用成对引用计数锁管理 is-theme-switching：无论同帧后续请求是否早退/取消/失败，或 commit 异常，均保证释锁绝不残留
	const releaseVisualLock = acquireThemeSwitchVisualLock();
	try {
		commit();
	} catch (err) {
		releaseVisualLock();
		throw err;
	}
	requestAnimationFrame(() => {
		try {
			restoreScrollPositionIfValid();
		} finally {
			releaseVisualLock();
		}
	});
	return "switched";
}

export async function switchHomeThemeSmoothly(
	themeId: HomeThemeId,
): Promise<boolean> {
	const status = await switchHomeThemeWithStatus(themeId);
	return status === "switched" || status === "unchanged";
}

export const HOME_THEME_ROUTE_SYNC_EVENT: string = SITE_THEME_ROUTE_SYNC_EVENT;

export function syncHomeThemeForRoute(pathname: string): void {
	const hint = readDeclaredPageHintFromDom();
	applyHomeThemeToDocument(getStoredHomeTheme(), pathname, hint);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent<{ pathname: string }>(HOME_THEME_ROUTE_SYNC_EVENT, {
				detail: { pathname },
			}),
		);
	}
}
