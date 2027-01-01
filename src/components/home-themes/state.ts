import {
	alignViewportToPostAnchor,
	buildHomeFeedFilterSig,
	captureFirstHomePostId,
	captureVisibleHomePostAnchor,
	clearPendingThemeSwitchAnchor,
	getHomeFeedState,
	markHomeFeedHistoryEntryConsumed,
	setHomeFeedAnchorPostId,
	setPendingThemeSwitchAnchor,
} from "@/core/homeFeedState";
import {
	extractDeclaredPageHint,
	normalizeRoutePathname,
	resolvePageDescriptor,
} from "@/core/pageDescriptor";
import {
	acquireThemeSwitchVisualLock,
	beginSelectionIntent,
	type CommittedThemeMeta,
	clearLocalThemeIntentActive,
	getActiveLocalThemeIntentSeq,
	getCommittedPathname,
	getCommittedSearch,
	getCommittedThemeId,
	getCommittedThemeMeta,
	getCurrentPageInstanceId,
	getSelectionCoordinator,
	isCurrentPageInstance,
	isLatestSelectionIntent,
	isRealBrowserRuntime,
	markLocalThemeIntentActive,
	markRouteThemeSynced,
	parseCommittedRouteParts,
	setCommittedPathname,
	setCommittedThemeId,
	setCommittedWallpaperId,
	type ThemeCommitSource,
} from "@/core/selectionStore";
import {
	buildThemeDocumentAttributes,
	resolveFamilyPresentation,
	resolveInitialThemeSelection,
	resolveThemeId,
} from "@/core/themeResolver";
import type {
	FamilyChromeHost,
	PageDescriptor,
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
	getCachedFamilyChromeSlot,
	getCachedThemeComponent,
	getCachedThemeSkin,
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
import {
	ensureShellDataLoaded,
	shellDataStore,
} from "./services/shellDataStore.svelte";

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
	/** 本次提交是否属于在途跨页后延迟落地（避免掐断新页 Swup 滚顶） */
	fromCrossPageCommit?: boolean;
}

export interface ThemeSwitchOptions {
	/** 若通过站点壁纸入口触发跨主题切换，传入目标壁纸 ID 以在同一原子提交中一并落盘与广播 */
	wallpaperId?: string;
	/** 来自跨标签页 storage 同步时跳过回写 localStorage，避免双向写回风暴 */
	skipPersist?: boolean;
	/** 是否保留切换前的滚动位与首页文章锚点（新页面路由进入触发的异步换肤传 false，绝不回拽旧页 scrollY） */
	preserveScrollPosition?: boolean;
	/** 本次换肤是否由路由同步边界发起（避免提交时掐断新页 Swup 平滑滚顶） */
	fromRouteSync?: boolean;
	/** 显式标注是否属于本地用户主动选择（与 fromRouteSync 解耦，避免外部异步边界误标本地提交） */
	isLocalUserSelection?: boolean;
}

export type ExternalBoundaryDecision =
	| "apply-external"
	| "keep-local-and-strip"
	| "defer-to-pending-local"
	| "noop";

/**
 * 外部主题边界裁决纯函数（统一胜出判据与剥参判据，彻底消除 URL-DOM 分裂）：
 * - 若软导航期间仍有在途本地主动切换（activeLocalThemeIntentSeq > S0），暂缓外链覆盖且不提前剥参；
 * - 若最新已提交主题本身是软导航期间落地的本地主动选择（source === "local-user" && intentSeq > S0），
 *   保留本地主题并在路由同步时剥离冲突 ?theme=；
 * - 失败/取消的切换或跨标签被动 storage-sync 绝不会既压过合法外链 ?theme= 又残留矛盾 URL。
 */
export function resolveExternalBoundaryDecision(input: {
	hasExternalTarget: boolean;
	intentSeqAtVisitStart?: number;
	fromRouteSync?: boolean;
	committedMeta: CommittedThemeMeta;
	activeLocalThemeIntentSeq: number | null;
}): ExternalBoundaryDecision {
	const s0 = input.intentSeqAtVisitStart;
	if (typeof s0 === "number") {
		if (
			input.activeLocalThemeIntentSeq !== null &&
			input.activeLocalThemeIntentSeq > s0
		) {
			return "defer-to-pending-local";
		}
		if (
			input.committedMeta.source === "local-user" &&
			input.committedMeta.intentSeq > s0
		) {
			return input.fromRouteSync ? "keep-local-and-strip" : "noop";
		}
	}
	return input.hasExternalTarget ? "apply-external" : "noop";
}

export interface ExternalThemeBoundaryOptions {
	/** 发起本次软导航时捕获的选择意图序号；若期间用户主动触发更新选择，则用户意图优先 */
	intentSeqAtVisitStart?: number;
	/** 无显式 ?theme= 时是否重读 localStorage（例如 BFCache pageshow(e.persisted) 同步离页变更） */
	recheckStorage?: boolean;
	/** 是否跳过回写 localStorage 与改写 URL */
	skipPersist?: boolean;
	/** 是否由路由提交边界（syncHomeThemeForRoute）触发 */
	fromRouteSync?: boolean;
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
		const params = new URLSearchParams(getCommittedSearch());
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

function areTargetThemeResourcesReadyInMemory(
	targetId: HomeThemeId,
	pathname: string,
	pageHint?: PageDescriptorHint,
): boolean {
	const nextMeta = getHomeThemeMeta(targetId);
	const page = resolvePageDescriptor(pathname, pageHint);
	const pres = resolveFamilyPresentation(
		nextMeta,
		page,
		getRuntimeFamilyDefinitions(),
	);
	if (nextMeta.skinLoader && !getCachedThemeSkin(targetId)) {
		return false;
	}
	if (pres.chromeHost === "persistent-slots") {
		if (
			nextMeta.chromeSlotLoader &&
			!getCachedFamilyChromeSlot(nextMeta.family)
		) {
			return false;
		}
		const needsShellData =
			pres.regions.hero ||
			pres.regions.topbar ||
			pres.regions.leftRail ||
			pres.regions.rightRail ||
			pres.regions.footer;
		const targetPreserves =
			pres.scrollOwner === "workspace" || page.kind === "chat";
		if (
			!targetPreserves &&
			needsShellData &&
			(page.isHome || page.isAdapted) &&
			!(shellDataStore.data && shellDataStore.hasFullSlices)
		) {
			return false;
		}
	}
	if (
		page.isHome &&
		pres.hasCustomHomeFeed &&
		!getCachedThemeComponent(targetId)
	) {
		return false;
	}
	return true;
}

/**
 * 唯一外部主题边界提交入口：
 * 统一服务 ① Swup `content:replace`、② 同路径 `popstate`、③ BFCache `pageshow(e.persisted)` 与冷启动初始化。
 * - 解析 `rawUrl` 中的显式 `?theme=` 与 `?devThemes=0`；若软导航在途期间用户发起了更新选择意图，用户选择优先；
 * - 仅当目标页所需的皮肤/槽位/壳切片/首页组件全部已在内存就绪时才同步提交（且先调 `beginSelectionIntent()` 作废在途旧换肤）；
 * - 否则不预写存储或提交态，委托 `switchHomeThemeWithStatus` 异步准备后原子提交（失败保留旧主题）。
 */
export function applyExternalThemeBoundary(
	rawUrl: string,
	opts?: ExternalThemeBoundaryOptions,
): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;

	const { pathname, search } = parseCommittedRouteParts(rawUrl);
	let devDisabledByQuery = false;
	let queryTheme: string | null = null;
	try {
		const params = new URLSearchParams(search);
		devDisabledByQuery = params.get("devThemes") === "0";
		queryTheme = params.get("theme");
	} catch {
		queryTheme = null;
	}

	const persistDevThemesDisabledIfNeeded = () => {
		if (!devDisabledByQuery || opts?.skipPersist) return;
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
	};

	const activeCatalog = devDisabledByQuery
		? getThemeCatalog()
		: getRuntimeThemeCatalog();

	const currentThemeId = getCommittedThemeId() ?? getStoredHomeTheme();
	const currentDocTheme =
		typeof document !== "undefined"
			? document.documentElement.getAttribute("data-home-theme")
			: null;

	const queryResolved = queryTheme
		? resolveThemeId(queryTheme, activeCatalog)
		: null;

	let externalCandidateId: HomeThemeId | null = null;
	let fromExplicitQuery = false;
	let isForcedDevFallback = false;

	if (queryResolved) {
		externalCandidateId = queryResolved.theme.id as HomeThemeId;
		fromExplicitQuery = true;
	} else if (
		devDisabledByQuery &&
		!resolveThemeId(currentThemeId, activeCatalog)
	) {
		externalCandidateId = DEFAULT_PUBLIC_THEME_ID;
		isForcedDevFallback = true;
	} else if (opts?.recheckStorage) {
		let storedTheme: string | null = null;
		try {
			storedTheme = window.localStorage.getItem(HOME_THEME_STORAGE_KEY);
		} catch {
			storedTheme = null;
		}
		if (storedTheme !== null) {
			const storageResolved = resolveThemeId(storedTheme, activeCatalog);
			if (storageResolved) {
				externalCandidateId = storageResolved.theme.id as HomeThemeId;
			}
		}
	}

	const decision: ExternalBoundaryDecision = isForcedDevFallback
		? "apply-external"
		: resolveExternalBoundaryDecision({
				hasExternalTarget: externalCandidateId !== null,
				intentSeqAtVisitStart: opts?.intentSeqAtVisitStart,
				fromRouteSync: opts?.fromRouteSync,
				committedMeta: getCommittedThemeMeta(),
				activeLocalThemeIntentSeq: getActiveLocalThemeIntentSeq(),
			});

	const targetThemeId =
		decision === "apply-external" ? externalCandidateId : null;

	if (!targetThemeId) {
		persistDevThemesDisabledIfNeeded();
		if (getCommittedThemeId() === null) {
			setCommittedThemeId(currentThemeId, "init", 0);
		}
		if (decision === "keep-local-and-strip") {
			stripConflictingThemeParamFromCommittedHistory(currentThemeId);
		}
		return currentThemeId;
	}

	const externalCommitSource: ThemeCommitSource = opts?.skipPersist
		? "storage-sync"
		: "external-url";

	if (targetThemeId === currentThemeId && currentDocTheme === targetThemeId) {
		// 显式外部边界目标虽与当前已提交主题一致，仍必须推进意图序号作废更早发起的在途异步换肤（防旧异步反劫持）
		const { intentSeq: boundarySeq } = beginSelectionIntent();
		persistDevThemesDisabledIfNeeded();
		setCommittedThemeId(targetThemeId, externalCommitSource, boundarySeq);
		if (fromExplicitQuery && !opts?.skipPersist) {
			try {
				window.localStorage.setItem(HOME_THEME_STORAGE_KEY, targetThemeId);
			} catch {
				// ignore storage restriction
			}
		}
		return targetThemeId;
	}

	const hint = readDeclaredPageHintFromDom();
	if (areTargetThemeResourcesReadyInMemory(targetThemeId, pathname, hint)) {
		const prevMeta = getHomeThemeMeta(currentThemeId);
		const nextMeta = getHomeThemeMeta(targetThemeId);
		const { intentSeq: boundarySeq } = beginSelectionIntent();
		persistDevThemesDisabledIfNeeded();
		setHomeTheme(targetThemeId, prevMeta.family === nextMeta.family, {
			skipPersist: opts?.skipPersist,
			fromCrossPageCommit: Boolean(opts?.fromRouteSync),
			isLocalUserSelection: false,
			intentSeq: boundarySeq,
		});
		return targetThemeId;
	}

	// 目标资源尚未在内存就绪：严禁先写存储或污染 committedThemeId，走异步准备后原子提交；
	// 路由同步边界触发的异步换肤必须禁用旧页滚动/锚点回拽并保留新页 Swup 滚顶，且显式标记 isLocalUserSelection: false (C-7)。
	const routeSyncPageId = opts?.fromRouteSync
		? getCurrentPageInstanceId()
		: null;
	void switchHomeThemeWithStatus(targetThemeId, {
		skipPersist: opts?.skipPersist,
		preserveScrollPosition: !opts?.fromRouteSync,
		fromRouteSync: opts?.fromRouteSync,
		isLocalUserSelection: false,
	})
		.then((status) => {
			if (
				(status === "switched" || status === "unchanged") &&
				devDisabledByQuery &&
				!opts?.skipPersist
			) {
				persistDevThemesDisabledIfNeeded();
			}
		})
		.finally(() => {
			if (routeSyncPageId !== null && isCurrentPageInstance(routeSyncPageId)) {
				markRouteThemeSynced(routeSyncPageId);
				if (typeof window !== "undefined") {
					window.dispatchEvent(
						new CustomEvent<{ pathname: string }>(HOME_THEME_ROUTE_SYNC_EVENT, {
							detail: { pathname: getCommittedPathname() },
						}),
					);
				}
			}
		});
	return currentThemeId;
}

/**
 * 仅在明确边界（首帧后首次水合、历史前进后退或外部 URL 参数变更）调用，
 * 将 URL 显式 `?theme=` / `?devThemes=0` 同步至会话真源与本地存储。
 */
export function syncThemeSelectionFromExternalBoundary(): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;
	const fullUrl = `${window.location.pathname || "/"}${window.location.search || ""}`;
	return applyExternalThemeBoundary(fullUrl);
}

/**
 * 显式处理跨标签页 / 同源 iframe（如 `/dynamic/comments/`）的 `storage` 事件外部边界：
 * 经同一 `switchHomeThemeWithStatus(..., { skipPersist: true })` 管线推进 `intentSeq`、
 * 作废在途旧切换并准备缺失皮肤/首页组件/壳数据后再原子提交，绝不回写 `localStorage`。
 */
export function syncThemeSelectionFromStorageEvent(
	rawValue: string | null,
): HomeThemeId {
	if (!isRealBrowserRuntime()) return DEFAULT_PUBLIC_THEME_ID;
	const catalog = getRuntimeThemeCatalog();
	const resolved = resolveThemeId(rawValue, catalog);
	// 仅在显式清除存储（rawValue === null）时回落默认主题；非空损坏串直接忽略，不冲掉当前页有效主题
	if (!resolved && rawValue !== null) {
		return getCommittedThemeId() ?? getStoredHomeTheme();
	}
	const nextId = (resolved?.theme.id ?? DEFAULT_PUBLIC_THEME_ID) as HomeThemeId;
	void switchHomeThemeWithStatus(nextId, { skipPersist: true });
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
		(isRealBrowserRuntime()
			? getCommittedPathname()
			: typeof window !== "undefined"
				? window.location.pathname
				: "/");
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

/**
 * 安全剥离当前已提交历史项上与已生效主题冲突的 `?theme=` 查询参数（F08 + C-7）：
 * - 严格校验当前 `window.location` 同时匹配 `committedPathname` 与 `committedSearch`，绝不改写未提交的投机历史项；
 * - 保留所有其他查询参数、`#hash` 及 `window.history.state` 中的全部字段（`random`/`source`/`index`/插件数据）；
 * - 浅拷贝 Swup 历史状态并同步重写 `state.url`（含 `#hash`）以及安全更新只读 `swup.location`（通过 `URL.href`），
 *   彻底杜绝跨路径后退时 Swup 4.9.2 从旧 `state.url` 复活被改掉的 `?theme=`。
 */
export function stripConflictingThemeParamFromCommittedHistory(
	canonicalId: HomeThemeId,
): boolean {
	if (!isRealBrowserRuntime()) return false;
	try {
		const currentWindowPath = normalizeRoutePathname(
			window.location.pathname || "/",
		);
		const committedPathNorm = normalizeRoutePathname(getCommittedPathname());
		const currentWindowSearch = window.location.search || "";
		const committedSearch = getCommittedSearch();
		if (
			currentWindowPath !== committedPathNorm ||
			currentWindowSearch !== committedSearch
		) {
			return false;
		}
		const url = new URL(window.location.href);
		if (
			!url.searchParams.has("theme") ||
			resolveHomeThemeId(url.searchParams.get("theme")) === canonicalId
		) {
			return false;
		}
		const oldSwupUrl = `${url.pathname}${url.search}`;
		const oldSwupUrlWithHash = `${url.pathname}${url.search}${url.hash}`;
		url.searchParams.delete("theme");
		const nextSwupUrlWithHash = `${url.pathname}${url.search}${url.hash}`;
		const rawState = window.history.state;
		let nextState: unknown = rawState;
		if (rawState && typeof rawState === "object" && !Array.isArray(rawState)) {
			const stateRecord = rawState as Record<string, unknown>;
			if (stateRecord.source === "swup" || "url" in stateRecord) {
				nextState = {
					...stateRecord,
					url: nextSwupUrlWithHash,
				};
			}
		}
		window.history.replaceState(nextState, "", url.toString());
		setCommittedPathname(`${url.pathname}${url.search}`);

		const swupLoc = (
			window as Window & {
				swup?: { location?: URL | { url?: string; href?: string } };
			}
		).swup?.location;
		if (swupLoc) {
			const locUrl =
				"url" in swupLoc && typeof swupLoc.url === "string" ? swupLoc.url : "";
			if (locUrl === oldSwupUrl || locUrl === oldSwupUrlWithHash) {
				if (swupLoc instanceof URL) {
					swupLoc.href = url.toString();
				} else if ("href" in swupLoc && typeof swupLoc.href === "string") {
					swupLoc.href = url.toString();
				} else if ("url" in swupLoc) {
					swupLoc.url = `${url.pathname}${url.search}`;
				}
			}
		}
		return true;
	} catch {
		return false;
	}
}

export function setHomeTheme(
	themeId: HomeThemeId,
	sameFamily = false,
	opts?: {
		preservesPageInstance?: boolean;
		scrollOwner?: PageScrollOwner;
		wallpaperId?: string;
		skipPersist?: boolean;
		fromCrossPageCommit?: boolean;
		/** 显式标注本次提交是否属于本地主动主题选择（与 fromCrossPageCommit 解耦，用于安全推进 F08 剥参门控） */
		isLocalUserSelection?: boolean;
		/** 本次提交关联的意图序号（直接调用 setHomeTheme 时自动分配） */
		intentSeq?: number;
	},
): void {
	if (!isRealBrowserRuntime()) return;
	const canonicalId = resolveHomeThemeId(themeId) ?? DEFAULT_PUBLIC_THEME_ID;
	const meta = getHomeThemeMeta(canonicalId);

	const isLocalUser = opts?.isLocalUserSelection ?? !opts?.skipPersist;
	const commitSource: ThemeCommitSource = opts?.skipPersist
		? "storage-sync"
		: isLocalUser
			? "local-user"
			: "external-url";
	const commitSeq =
		typeof opts?.intentSeq === "number"
			? opts.intentSeq
			: isLocalUser
				? beginSelectionIntent().intentSeq
				: undefined;

	// 1. 原子更新会话内主题与壁纸真源（必须在派发事件前全部落位，杜绝「新主题 + 旧壁纸」中间态）
	setCommittedThemeId(canonicalId, commitSource, commitSeq);
	if (opts?.wallpaperId) {
		commitThemeWallpaperRecord(canonicalId, opts.wallpaperId);
	}

	if (!opts?.skipPersist) {
		try {
			window.localStorage.setItem(HOME_THEME_STORAGE_KEY, canonicalId);
		} catch {
			// ignore storage restriction
		}
		stripConflictingThemeParamFromCommittedHistory(canonicalId);
	}
	const committedPath = getCommittedPathname();
	applyHomeThemeToDocument(canonicalId, committedPath);

	const currentPage = resolvePageDescriptor(
		committedPath,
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
				fromCrossPageCommit: Boolean(opts?.fromCrossPageCommit),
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
	const isLocalUser =
		options?.isLocalUserSelection ??
		(!options?.skipPersist && !options?.fromRouteSync);

	const prevThemeId = getStoredHomeTheme();
	const currentDocTheme =
		document.documentElement.getAttribute("data-home-theme");
	if (canonicalId === prevThemeId && currentDocTheme === canonicalId) {
		const unchangedSource: ThemeCommitSource = options?.skipPersist
			? "storage-sync"
			: isLocalUser
				? "local-user"
				: "external-url";
		setCommittedThemeId(canonicalId, unchangedSource, transitionId);
		if (isLocalUser) {
			stripConflictingThemeParamFromCommittedHistory(canonicalId);
		}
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

	if (isLocalUser) {
		markLocalThemeIntentActive(transitionId);
	}
	try {
		return await executeHomeThemeSwitch(
			canonicalId,
			prevThemeId,
			transitionId,
			startPageId,
			isLocalUser,
			options,
		);
	} finally {
		if (isLocalUser) {
			clearLocalThemeIntentActive(transitionId);
		}
	}
}

async function executeHomeThemeSwitch(
	canonicalId: HomeThemeId,
	prevThemeId: HomeThemeId,
	transitionId: number,
	startPageId: number,
	isLocalUser: boolean,
	options?: ThemeSwitchOptions,
): Promise<ThemeSwitchStatus> {
	// 开始新一轮真实换肤前清理任何残留的一次性跨族交接锚点
	clearPendingThemeSwitchAnchor();

	const prevMeta = getHomeThemeMeta(prevThemeId);
	const nextMeta = getHomeThemeMeta(canonicalId);
	const sameFamily = prevMeta.family === nextMeta.family;

	const currentPath = getCommittedPathname();
	const page = resolvePageDescriptor(
		currentPath,
		readDeclaredPageHintFromDom(),
	);
	const families = getRuntimeFamilyDefinitions();
	const nextPresentation = resolveFamilyPresentation(nextMeta, page, families);
	const onHomeRoute = page.isHome;
	const preservesPageInstance =
		nextPresentation.scrollOwner === "workspace" || page.kind === "chat";

	const preserveScrollPosition = options?.preserveScrollPosition !== false;
	const savedScrollY = preserveScrollPosition ? window.scrollY : 0;
	const currentHomeFeed =
		preserveScrollPosition && !sameFamily && onHomeRoute
			? getHomeFeedState()
			: null;
	const capturedFilterSig = buildHomeFeedFilterSig(
		currentHomeFeed?.selectedCategory,
		currentHomeFeed?.selectedTag,
		currentHomeFeed?.sortBy,
	);
	const hasLocalFilterOrCustomSort = Boolean(
		currentHomeFeed &&
			(currentHomeFeed.selectedCategory ||
				currentHomeFeed.selectedTag ||
				currentHomeFeed.sortBy !== "latest"),
	);
	// 当离开不承接本地筛选/排序的原生首页家族且用户已持有筛选或字数排序时，不以未筛选卡片覆写 anchorPostId；
	// 当处于静态分页第 2 页及以上（pageNumber > 1）时，即便位于页面顶部（scrollY <= 40）也捕获首篇稳定 ID 避免页码等价。
	const isPaginatedHomeRoute =
		typeof page.pageNumber === "number" && page.pageNumber > 1;
	const shouldCaptureHomeAnchor =
		preserveScrollPosition &&
		!sameFamily &&
		onHomeRoute &&
		(savedScrollY > 40 || isPaginatedHomeRoute) &&
		(prevMeta.hasCustomHomeFeed || !hasLocalFilterOrCustomSort);
	// 仅留在本次切换请求局部，绝不在 await 前污染全局 homeFeedState，待提交瞬间再落位：
	// 1. 优先捕获真实在视口内的文章及相对偏移；
	// 2. 若所有卡片均在屏外（例如停留在 Hero 首屏内），常规首页返 null 零误滚；
	//    静态分页路由（pageNumber > 1）仅捕获首篇稳定 ID 搭配 relativeOffsetPx: null 用于页码换算，同样绝不触发滚动。
	let capturedHomeAnchor: {
		postId: string;
		relativeOffsetPx: number | null;
	} | null = null;
	if (shouldCaptureHomeAnchor) {
		const visibleAnchor = captureVisibleHomePostAnchor(
			document,
			currentHomeFeed?.anchorPostId ?? null,
		);
		if (visibleAnchor) {
			capturedHomeAnchor = visibleAnchor;
		} else if (isPaginatedHomeRoute) {
			const firstPostId = captureFirstHomePostId(document);
			if (firstPostId) {
				capturedHomeAnchor = { postId: firstPostId, relativeOffsetPx: null };
			}
		}
	}
	const contentCol =
		preservesPageInstance || !preserveScrollPosition
			? null
			: document.getElementById("content-column");
	const prevContentViewportTop = contentCol
		? contentCol.getBoundingClientRect().top
		: null;

	const prepareResourcesForTarget = async (
		targetPage: PageDescriptor,
		targetPres: ReturnType<typeof resolveFamilyPresentation>,
		isSameFamily: boolean,
	): Promise<"ready" | "cancelled" | "failed"> => {
		const targetNeedsShellData =
			targetPres.chromeHost === "persistent-slots" &&
			(targetPres.regions.hero ||
				targetPres.regions.topbar ||
				targetPres.regions.leftRail ||
				targetPres.regions.rightRail ||
				targetPres.regions.footer);
		const targetPreserves =
			targetPres.scrollOwner === "workspace" || targetPage.kind === "chat";

		if (targetPres.chromeHost === "persistent-slots") {
			const chromeSlotPromise = nextMeta.chromeSlotLoader
				? loadFamilyChromeSlot(nextMeta.family)
				: Promise.resolve(true);
			const needsMissingShellData =
				targetNeedsShellData &&
				!targetPreserves &&
				!(shellDataStore.data && shellDataStore.hasFullSlices);
			if (isSameFamily || targetPreserves) {
				const [skin, slot, shell] = await Promise.all([
					nextMeta.skinLoader
						? loadThemeSkin(canonicalId)
						: Promise.resolve({ skinId: nextMeta.skin ?? "" }),
					chromeSlotPromise,
					needsMissingShellData
						? ensureShellDataLoaded()
						: Promise.resolve(true),
				]);
				if (!isLatestSelectionIntent(transitionId)) return "cancelled";
				if (
					(nextMeta.skinLoader && !skin) ||
					(nextMeta.chromeSlotLoader && !slot) ||
					(needsMissingShellData && !shell)
				) {
					return "failed";
				}
			} else if (targetPage.isHome && targetPres.hasCustomHomeFeed) {
				const [comp, shell, slot] = await Promise.all([
					loadThemeComponent(canonicalId),
					targetNeedsShellData
						? ensureShellDataLoaded()
						: Promise.resolve(true),
					chromeSlotPromise,
				]);
				if (!isLatestSelectionIntent(transitionId)) return "cancelled";
				if (
					!comp ||
					(targetNeedsShellData && !shell) ||
					(nextMeta.chromeSlotLoader && !slot)
				) {
					return "failed";
				}
			} else if (targetPage.isAdapted) {
				const [skin, shell, slot] = await Promise.all([
					nextMeta.skinLoader
						? loadThemeSkin(canonicalId)
						: Promise.resolve({ skinId: nextMeta.skin ?? "" }),
					targetNeedsShellData
						? ensureShellDataLoaded()
						: Promise.resolve(true),
					chromeSlotPromise,
				]);
				if (!isLatestSelectionIntent(transitionId)) return "cancelled";
				if (
					(nextMeta.skinLoader && !skin) ||
					(targetNeedsShellData && !shell) ||
					(nextMeta.chromeSlotLoader && !slot)
				) {
					return "failed";
				}
			} else if (nextMeta.skinLoader) {
				// 豁免页（如 /dynamic/comments/）切至懒加载皮肤时仍确保皮肤样式就绪
				const skin = await loadThemeSkin(canonicalId);
				if (!isLatestSelectionIntent(transitionId)) return "cancelled";
				if (!skin) return "failed";
			}
		} else if (nextMeta.skinLoader) {
			// 静态宿主家族分支（如流萤分支）同样先准备皮肤样式，失败不提交
			const skin = await loadThemeSkin(canonicalId);
			if (!isLatestSelectionIntent(transitionId)) return "cancelled";
			if (!skin) return "failed";
		}
		return isLatestSelectionIntent(transitionId) ? "ready" : "cancelled";
	};

	let preparedPageId = startPageId;
	const initialPrep = await prepareResourcesForTarget(
		page,
		nextPresentation,
		sameFamily,
	);
	if (initialPrep !== "ready") return initialPrep;

	// 若 await 期间 Swup 发生一次或多次跨页切换，循环按最新已提交页面重检并补齐目标页必需资源，严禁半成品提交
	let recheckAttempts = 0;
	while (
		!isCurrentPageInstance(preparedPageId) &&
		isLatestSelectionIntent(transitionId) &&
		recheckAttempts < 4
	) {
		recheckAttempts += 1;
		preparedPageId = getSelectionCoordinator().getCurrentPageInstanceId();
		const latestPage = resolvePageDescriptor(
			getCommittedPathname(),
			readDeclaredPageHintFromDom(),
		);
		const latestPres = resolveFamilyPresentation(
			nextMeta,
			latestPage,
			getRuntimeFamilyDefinitions(),
		);
		const latestPrevMeta = getHomeThemeMeta(getStoredHomeTheme());
		const recheckPrep = await prepareResourcesForTarget(
			latestPage,
			latestPres,
			latestPrevMeta.family === nextMeta.family,
		);
		if (recheckPrep !== "ready") return recheckPrep;
	}

	if (
		!isLatestSelectionIntent(transitionId) ||
		!isCurrentPageInstance(preparedPageId)
	) {
		return "cancelled";
	}

	const restoreScrollPositionIfValid = () => {
		// 严格先校验最新意图序号且仍处于同一页面实例，绝不跨页恢复旧节点与旧滚动位！
		if (
			!preserveScrollPosition ||
			!isLatestSelectionIntent(transitionId) ||
			!isCurrentPageInstance(startPageId)
		) {
			return;
		}
		if (preservesPageInstance) return;
		if (!sameFamily && onHomeRoute && capturedHomeAnchor) {
			// F10 唯一对齐权：目标为自定义首页流且持有带有效偏移的交接锚点时，由自定义首页组件挂载翻页后单次对齐，跳过竞态滚动
			if (
				nextPresentation.hasCustomHomeFeed &&
				capturedHomeAnchor.relativeOffsetPx !== null
			) {
				return;
			}
			if (
				!nextPresentation.hasCustomHomeFeed &&
				capturedHomeAnchor.relativeOffsetPx !== null &&
				alignViewportToPostAnchor(
					capturedHomeAnchor.postId,
					document,
					capturedHomeAnchor.relativeOffsetPx,
				)
			) {
				if (nextPresentation.chromeHost === "astro-static") {
					clearPendingThemeSwitchAnchor();
					revealClassicNavbarAndSyncScroll();
				}
				return;
			}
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
			clearPendingThemeSwitchAnchor();
			revealClassicNavbarAndSyncScroll();
		}
	};

	const commit = () => {
		// 始终按提交时刻的真实已提交页面重算 presentation，绝不将 await 前旧页的 scrollOwner/preservesPageInstance 透传污染事件
		const atCommitPage = resolvePageDescriptor(
			getCommittedPathname(),
			readDeclaredPageHintFromDom(),
		);
		const atCommitPres = resolveFamilyPresentation(
			nextMeta,
			atCommitPage,
			getRuntimeFamilyDefinitions(),
		);
		const stillOnStartPage = isCurrentPageInstance(startPageId);
		const atCommitSameFamily =
			getHomeThemeMeta(getStoredHomeTheme()).family === nextMeta.family;
		// C-8a：同页主动换肤立即将当前页面实例的历史恢复标记置为已消费，杜绝换肤后复发旧历史页码与旧滚动位；
		// 排除 fromRouteSync 路由边界异步换肤，避免误消当前新页自身的历史恢复（R-C03-B3B-CORE-R2 P2-2b）
		if (stillOnStartPage && !options?.fromRouteSync) {
			markHomeFeedHistoryEntryConsumed(startPageId);
		}
		if (
			stillOnStartPage &&
			!atCommitSameFamily &&
			atCommitPage.isHome &&
			capturedHomeAnchor
		) {
			setHomeFeedAnchorPostId(capturedHomeAnchor.postId);
			setPendingThemeSwitchAnchor({
				postId: capturedHomeAnchor.postId,
				relativeOffsetPx: capturedHomeAnchor.relativeOffsetPx,
				filterSig: capturedFilterSig,
				targetFamily: nextMeta.family,
				pageInstanceId: startPageId,
			});
		} else {
			clearPendingThemeSwitchAnchor();
		}
		if (atCommitPres.chromeHost === "astro-static") {
			revealClassicNavbarAndSyncScroll();
		}
		setHomeTheme(canonicalId, atCommitSameFamily, {
			wallpaperId: options?.wallpaperId,
			skipPersist: options?.skipPersist,
			fromCrossPageCommit: !stillOnStartPage || Boolean(options?.fromRouteSync),
			isLocalUserSelection: isLocalUser,
			intentSeq: transitionId,
		});
		if (
			preserveScrollPosition &&
			!atCommitSameFamily &&
			atCommitPres.scrollOwner !== "workspace" &&
			stillOnStartPage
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
			if (preserveScrollPosition) {
				restoreScrollPositionIfValid();
			}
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

export function syncHomeThemeForRoute(
	pathname: string,
	opts?: ExternalThemeBoundaryOptions,
): void {
	clearPendingThemeSwitchAnchor();
	setCommittedPathname(pathname);
	const committedPath = getCommittedPathname();
	const beforeIntentSeq = getSelectionCoordinator().getCurrentIntentSeq();
	const activeThemeId = applyExternalThemeBoundary(pathname, {
		...opts,
		fromRouteSync: true,
	});
	const hint = readDeclaredPageHintFromDom();
	applyHomeThemeToDocument(activeThemeId, committedPath, hint);
	// 若 applyExternalThemeBoundary 走同步分支（或无需切肤），立即标记本页路由主题已就绪并广播；
	// 若触发了异步资源拉取（intentSeq 已推进且目标尚未落位），则由上方 .finally() 在落定后标记并广播，防止旧家族首页瞬态抢写历史桶（R-C03-B3B-UI P1-2）
	const pendingAsyncRouteSwitch =
		getSelectionCoordinator().getCurrentIntentSeq() !== beforeIntentSeq &&
		getSelectionCoordinator().getCommittedThemeMeta().intentSeq !==
			getSelectionCoordinator().getCurrentIntentSeq();
	if (!pendingAsyncRouteSwitch) {
		markRouteThemeSynced();
		if (typeof window !== "undefined") {
			window.dispatchEvent(
				new CustomEvent<{ pathname: string }>(HOME_THEME_ROUTE_SYNC_EVENT, {
					detail: { pathname: committedPath },
				}),
			);
		}
	}
}
