import {
	buildHomeFeedFilterSig,
	findPageIndexForPostId,
	type HomeFeedHistoryEntry,
	type HomeFeedStateSnapshot,
	type PendingThemeSwitchAnchor,
} from "../../../core/homeFeedState";

export const MACARON_FEED_PAGE_SIZE = 6;

export interface ClassicRoutePageMappingParams {
	classicRoutePage: number;
	classicPageSize: number;
	customPageSize: number;
	totalPosts: number;
}

export interface MacaronFeedPostLike {
	id: string;
	category?: string | null;
	tags: readonly string[];
	words: number;
}

export interface MacaronFeedAlignTarget {
	postId: string;
	relativeOffsetPx: number;
	source: "history" | "theme-switch";
}

export interface MacaronFeedRestoreInput {
	posts: readonly MacaronFeedPostLike[];
	feed: Pick<
		HomeFeedStateSnapshot,
		"selectedCategory" | "selectedTag" | "sortBy"
	>;
	storedFamilyPage: number;
	initialRoutePage: number;
	classicPageSize: number;
	customPageSize?: number;
	pendingAnchor: PendingThemeSwitchAnchor | null;
	restoredHistoryEntry: HomeFeedHistoryEntry | null;
	currentPageInstanceId: number;
}

export interface MacaronFeedRestoreDecision {
	page: number;
	matchedPendingAnchor: PendingThemeSwitchAnchor | null;
	usedHistoryEntry: boolean;
	alignTarget: MacaronFeedAlignTarget | null;
}

export type InterruptibleAlignEventListener = (event: Event) => void;

export interface InterruptibleAlignEventTarget {
	addEventListener: (
		type: string,
		listener: InterruptibleAlignEventListener,
		options?: AddEventListenerOptions,
	) => void;
	removeEventListener: (
		type: string,
		listener: InterruptibleAlignEventListener,
	) => void;
}

export interface InterruptibleAlignHost {
	eventTarget: InterruptibleAlignEventTarget;
	requestAnimationFrame: (callback: FrameRequestCallback) => number;
	cancelAnimationFrame: (handle: number) => void;
}

export interface InterruptibleAlignScheduleOptions {
	shouldAlign: () => boolean;
	onAlign: () => void;
	host?: InterruptibleAlignHost | null;
}

export interface InterruptibleAlignScheduler {
	schedule: (options: InterruptibleAlignScheduleOptions) => void;
	cancel: () => void;
	isPending: () => boolean;
}

export const INTERRUPTIBLE_ALIGN_POINTER_EVENTS: readonly string[] = [
	"wheel",
	"touchmove",
	"touchstart",
	"pointerdown",
];

export const INTERRUPTIBLE_ALIGN_SCROLL_KEYS: ReadonlySet<string> = new Set([
	"ArrowUp",
	"ArrowDown",
	"PageUp",
	"PageDown",
	"Home",
	"End",
	" ",
	"Spacebar",
]);

/**
 * 统一文章筛选与排序纯函数（供 `resolveMacaronFeedRestore` 与 `MacaronCenterFeed.svelte` 共用，消除重复实现）。
 */
export function filterAndSortFeedPosts<T extends MacaronFeedPostLike>(
	posts: readonly T[],
	selectedCategory: string | null | undefined,
	selectedTag: string | null | undefined,
	sortBy: HomeFeedStateSnapshot["sortBy"],
): readonly T[] {
	let list: readonly T[] = posts;
	if (selectedCategory) {
		list = list.filter((p) => p.category === selectedCategory);
	}
	if (selectedTag) {
		list = list.filter((p) => p.tags.includes(selectedTag));
	}
	if (sortBy === "words") {
		return [...list].sort((a, b) => b.words - a.words);
	}
	return list;
}

function resolveDefaultAlignHost(): InterruptibleAlignHost | null {
	if (
		typeof window === "undefined" ||
		typeof window.requestAnimationFrame !== "function" ||
		typeof window.cancelAnimationFrame !== "function" ||
		typeof window.addEventListener !== "function" ||
		typeof window.removeEventListener !== "function"
	) {
		return null;
	}
	return {
		eventTarget: window,
		requestAnimationFrame: (cb) => window.requestAnimationFrame(cb),
		cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
	};
}

/**
 * F10 可打断用户滚动的 rAF 对齐调度器（零泄漏，支持单测直接注入虚拟宿主进行行为证伪）：
 * - 在 rAF 执行前监听真实滚动意图（`wheel`/`touchmove`/`touchstart`/`pointerdown` + 翻页键 `keydown`），一旦触发立即取消 rAF 并解绑全部监听；
 * - rAF 回调第一步先解绑全部临时监听，再复核 `shouldAlign()` 通过后才执行 `onAlign()`；
 * - 重复 `schedule()` 或卸载 `cancel()` 自动作废旧句柄并清理全部监听。
 */
export function createInterruptibleAlignScheduler(
	defaultHost?: InterruptibleAlignHost | null,
): InterruptibleAlignScheduler {
	let pendingRafId: number | null = null;
	let activeHost: InterruptibleAlignHost | null = null;
	let cleanupListeners: (() => void) | null = null;
	let activeToken = 0;

	const cancel = (): void => {
		activeToken += 1;
		if (pendingRafId !== null && activeHost !== null) {
			const rafId = pendingRafId;
			const host = activeHost;
			pendingRafId = null;
			activeHost = null;
			host.cancelAnimationFrame(rafId);
		} else {
			pendingRafId = null;
			activeHost = null;
		}
		if (cleanupListeners !== null) {
			const detach = cleanupListeners;
			cleanupListeners = null;
			detach();
		}
	};

	const schedule = (options: InterruptibleAlignScheduleOptions): void => {
		cancel();
		const host =
			options.host !== undefined
				? options.host
				: defaultHost !== undefined
					? defaultHost
					: resolveDefaultAlignHost();
		if (!host) return;

		const token = ++activeToken;
		let interrupted = false;
		let listenersRemoved = false;
		let completed = false;

		const onUserScrollIntent: InterruptibleAlignEventListener = () => {
			interrupted = true;
			cancel();
		};

		const onKeyDown: InterruptibleAlignEventListener = (event) => {
			const key = (event as { key?: unknown })?.key;
			if (typeof key === "string" && INTERRUPTIBLE_ALIGN_SCROLL_KEYS.has(key)) {
				interrupted = true;
				cancel();
			}
		};

		const detachListeners = (): void => {
			if (listenersRemoved) return;
			listenersRemoved = true;
			for (const eventName of INTERRUPTIBLE_ALIGN_POINTER_EVENTS) {
				host.eventTarget.removeEventListener(eventName, onUserScrollIntent);
			}
			host.eventTarget.removeEventListener("keydown", onKeyDown);
		};

		cleanupListeners = detachListeners;
		activeHost = host;

		for (const eventName of INTERRUPTIBLE_ALIGN_POINTER_EVENTS) {
			host.eventTarget.addEventListener(eventName, onUserScrollIntent, {
				passive: true,
			});
		}
		host.eventTarget.addEventListener("keydown", onKeyDown);

		const rafId = host.requestAnimationFrame(() => {
			completed = true;
			if (token === activeToken) {
				pendingRafId = null;
				activeHost = null;
				cleanupListeners = null;
			}
			// 第一步先解绑全部临时中断监听，确保任意早退或异常分支均零泄漏
			detachListeners();
			if (interrupted || token !== activeToken) return;
			if (!options.shouldAlign()) return;
			options.onAlign();
		});
		if (!completed && !interrupted && token === activeToken) {
			pendingRafId = rafId;
		}
	};

	return {
		schedule,
		cancel,
		isPending: () => pendingRafId !== null,
	};
}

/**
 * 解析经典静态分页（如 Astro paginate）使用的每页文章数。
 * 无效或非正数值时安全回退至 fallbackPageSize（默认 8）。
 */
export function resolveClassicPageSize(
	configuredPostsPerPage?: number,
	fallbackPageSize = 8,
): number {
	if (
		typeof configuredPostsPerPage === "number" &&
		Number.isFinite(configuredPostsPerPage) &&
		configuredPostsPerPage >= 1
	) {
		return Math.floor(configuredPostsPerPage);
	}
	if (
		typeof fallbackPageSize === "number" &&
		Number.isFinite(fallbackPageSize) &&
		fallbackPageSize >= 1
	) {
		return Math.floor(fallbackPageSize);
	}
	return 8;
}

/**
 * 容量感知分页换算：将经典静态分页路由页码（如 /2/、/3/）换算至目标自定义分页容量下的 1-based 页码。
 * 按经典该页首篇文章的 0-based 索引落点计算，避免不同页容量（例如 10 篇/页 vs 6 篇/页）被硬等价导致内容漂移。
 */
export function mapClassicRoutePageToCustomPage(
	params: ClassicRoutePageMappingParams,
): number {
	const { classicRoutePage, classicPageSize, customPageSize, totalPosts } =
		params;
	const safeTotal =
		typeof totalPosts === "number" && Number.isFinite(totalPosts)
			? Math.floor(totalPosts)
			: 0;
	if (safeTotal <= 0) return 1;

	const safeCustomSize =
		typeof customPageSize === "number" &&
		Number.isFinite(customPageSize) &&
		customPageSize >= 1
			? Math.floor(customPageSize)
			: MACARON_FEED_PAGE_SIZE;
	const maxPages = Math.max(1, Math.ceil(safeTotal / safeCustomSize));

	const safeRoutePage =
		typeof classicRoutePage === "number" && Number.isFinite(classicRoutePage)
			? Math.floor(classicRoutePage)
			: 1;
	if (safeRoutePage <= 1) return 1;

	const safeClassicSize = resolveClassicPageSize(classicPageSize);
	const startIndex = (safeRoutePage - 1) * safeClassicSize;
	if (startIndex >= safeTotal) {
		return maxPages;
	}
	return Math.max(
		1,
		Math.min(maxPages, Math.floor(startIndex / safeCustomSize) + 1),
	);
}

/**
 * 零副作用手账首页分页与对齐决策纯函数（供 `MacaronCenterFeed.svelte` 与单测直接共用）：
 * 严格优先级：
 * 1. 同一历史项恢复（`restoredHistoryEntry !== null`）；
 * 2. 一次性换肤交接锚点（匹配 `targetFamily === "macaron"` + `pageInstanceId` + `filterSig`）；
 * 3. 活跃筛选或自定义排序；
 * 4. 显式静态分页（`initialRoutePage > 1`，无条件按容量换算压过旧锚点与家族记忆）；
 * 5. 默认 `/`（取 `storedFamilyPage` 钳位值）。
 */
export function resolveMacaronFeedRestore(
	input: MacaronFeedRestoreInput,
): MacaronFeedRestoreDecision {
	const pageSize =
		typeof input.customPageSize === "number" &&
		Number.isFinite(input.customPageSize) &&
		input.customPageSize >= 1
			? Math.floor(input.customPageSize)
			: MACARON_FEED_PAGE_SIZE;
	const safeRoutePage =
		typeof input.initialRoutePage === "number" &&
		Number.isFinite(input.initialRoutePage) &&
		input.initialRoutePage >= 1
			? Math.floor(input.initialRoutePage)
			: 1;
	const safeStoredFamilyPage =
		typeof input.storedFamilyPage === "number" &&
		Number.isFinite(input.storedFamilyPage) &&
		input.storedFamilyPage >= 1
			? Math.floor(input.storedFamilyPage)
			: 1;

	// 1. 历史恢复（同一历史项返回）
	if (input.restoredHistoryEntry !== null) {
		const hist = input.restoredHistoryEntry;
		const histList = filterAndSortFeedPosts(
			input.posts,
			hist.selectedCategory,
			hist.selectedTag,
			hist.sortBy,
		);
		const histMaxPages = Math.max(1, Math.ceil(histList.length / pageSize));
		const anchoredPage = hist.anchorPostId
			? findPageIndexForPostId(
					histList.map((p) => p.id),
					hist.anchorPostId,
					pageSize,
				)
			: null;
		const rawHistPage =
			anchoredPage !== null
				? anchoredPage
				: typeof hist.page === "number" && Number.isFinite(hist.page)
					? Math.floor(hist.page)
					: 1;
		const page = Math.max(1, Math.min(histMaxPages, rawHistPage));
		const hasValidOffset =
			typeof hist.anchorOffsetPx === "number" &&
			Number.isFinite(hist.anchorOffsetPx);
		const alignTarget: MacaronFeedAlignTarget | null =
			hist.anchorPostId && anchoredPage !== null && hasValidOffset
				? {
						postId: hist.anchorPostId,
						relativeOffsetPx: hist.anchorOffsetPx as number,
						source: "history",
					}
				: null;
		return {
			page,
			matchedPendingAnchor: null,
			usedHistoryEntry: true,
			alignTarget,
		};
	}

	const list = filterAndSortFeedPosts(
		input.posts,
		input.feed.selectedCategory,
		input.feed.selectedTag,
		input.feed.sortBy,
	);
	const maxPages = Math.max(1, Math.ceil(list.length / pageSize));
	const filterSig = buildHomeFeedFilterSig(
		input.feed.selectedCategory,
		input.feed.selectedTag,
		input.feed.sortBy,
	);

	// 2. 一次性换肤交接锚点（严格匹配目标家族、页面实例与筛选签名）
	const pendingAnchor = input.pendingAnchor;
	if (
		pendingAnchor &&
		pendingAnchor.targetFamily === "macaron" &&
		pendingAnchor.pageInstanceId === input.currentPageInstanceId &&
		pendingAnchor.filterSig === filterSig
	) {
		const anchoredPage = findPageIndexForPostId(
			list.map((p) => p.id),
			pendingAnchor.postId,
			pageSize,
		);
		if (anchoredPage !== null) {
			const hasValidOffset =
				typeof pendingAnchor.relativeOffsetPx === "number" &&
				Number.isFinite(pendingAnchor.relativeOffsetPx);
			return {
				page: Math.max(1, Math.min(maxPages, anchoredPage)),
				matchedPendingAnchor: pendingAnchor,
				usedHistoryEntry: false,
				alignTarget: hasValidOffset
					? {
							postId: pendingAnchor.postId,
							relativeOffsetPx: pendingAnchor.relativeOffsetPx as number,
							source: "theme-switch",
						}
					: null,
			};
		}
	}

	// 3. 活跃筛选或自定义排序
	const hasActiveFilterOrCustomSort = Boolean(
		input.feed.selectedCategory ||
			input.feed.selectedTag ||
			input.feed.sortBy !== "latest",
	);
	if (hasActiveFilterOrCustomSort) {
		const targetPage =
			safeStoredFamilyPage > 1
				? safeStoredFamilyPage
				: safeRoutePage > 1
					? mapClassicRoutePageToCustomPage({
							classicRoutePage: safeRoutePage,
							classicPageSize: input.classicPageSize,
							customPageSize: pageSize,
							totalPosts: list.length,
						})
					: 1;
		return {
			page: Math.max(1, Math.min(maxPages, targetPage)),
			matchedPendingAnchor: null,
			usedHistoryEntry: false,
			alignTarget: null,
		};
	}

	// 4. 显式静态分页（initialRoutePage > 1）无条件按容量换算优先
	if (safeRoutePage > 1) {
		return {
			page: mapClassicRoutePageToCustomPage({
				classicRoutePage: safeRoutePage,
				classicPageSize: input.classicPageSize,
				customPageSize: pageSize,
				totalPosts: list.length,
			}),
			matchedPendingAnchor: null,
			usedHistoryEntry: false,
			alignTarget: null,
		};
	}

	// 5. 默认 `/`
	return {
		page: Math.max(1, Math.min(maxPages, safeStoredFamilyPage)),
		matchedPendingAnchor: null,
		usedHistoryEntry: false,
		alignTarget: null,
	};
}
