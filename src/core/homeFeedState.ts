import { normalizeRoutePathname } from "./pageDescriptor";
import { isRealBrowserRuntime } from "./selectionStore";

export type HomeFeedSortMode = "latest" | "words";
export type HomeFeedViewMode = "list" | "grid";
export type HomeFeedNavigationEntryReason = "initial" | "explicit" | "history";
export type HomeFeedHistoryAction = "push" | "replace";

export const MAX_HOME_FEED_HISTORY_ENTRIES = 32;

export interface PendingThemeSwitchAnchor {
	postId: string;
	relativeOffsetPx: number | null;
	filterSig: string;
	targetFamily: string;
	pageInstanceId: number;
}

export interface PendingThemeSwitchAnchorMatch {
	targetFamily: string;
	pageInstanceId: number;
	filterSig: string;
}

export interface CapturedHomePostAnchor {
	postId: string;
	relativeOffsetPx: number;
}

export interface HomeFeedHistoryEntry {
	historyIndex: number;
	pathname: string;
	familyId: string;
	page: number;
	selectedCategory: string | null;
	selectedTag: string | null;
	sortBy: HomeFeedSortMode;
	viewMode: HomeFeedViewMode;
	anchorPostId: string | null;
	anchorOffsetPx: number | null;
	filterSig: string;
}

export interface HomeFeedHistoryEntryInput {
	historyIndex: number;
	pathname: string;
	familyId: string;
	page: number;
	selectedCategory: string | null;
	selectedTag: string | null;
	sortBy: HomeFeedSortMode;
	viewMode: HomeFeedViewMode;
	anchorPostId: string | null;
	anchorOffsetPx: number | null;
	filterSig?: string;
}

export interface HomeFeedHistoryAnchorPatch {
	historyIndex: number;
	pathname: string;
	familyId: string;
	anchorPostId: string | null;
	anchorOffsetPx: number | null;
	/** 仅在自定义首页流家族（承载筛选/排序）离页新建或跨族覆写时沿用全局筛选态；原生静态流传 false 保持中立无筛选 */
	preserveFilters?: boolean;
}

export interface HomeFeedNavigationState {
	pageInstanceId: number;
	entryReason: HomeFeedNavigationEntryReason;
	historyIndex: number;
	historyEntryConsumed: boolean;
}

export interface HomeFeedStateSnapshot {
	selectedCategory: string | null;
	selectedTag: string | null;
	sortBy: HomeFeedSortMode;
	viewMode: HomeFeedViewMode;
	/** 跨家族交接使用的稳定文章 ID 锚点（绝不直接把不同页容量的页码强行等价） */
	anchorPostId: string | null;
	/** 绑定目标家族、页面实例与筛选签名的一次性换肤交接锚点（避免浏览记忆压过显式路由分页） */
	pendingSwitchAnchor: PendingThemeSwitchAnchor | null;
	/** 按家族各自独立记忆的分页页码（例如 macaron=6/页，firefly 沿用 URL 10/页） */
	familyPages: Record<string, number>;
}

export interface HomeFeedStateStore {
	getSnapshot: () => HomeFeedStateSnapshot;
	update: (
		patch: Partial<
			Pick<
				HomeFeedStateSnapshot,
				| "selectedCategory"
				| "selectedTag"
				| "sortBy"
				| "viewMode"
				| "anchorPostId"
			>
		>,
	) => HomeFeedStateSnapshot;
	setFamilyPage: (familyId: string, page: number) => void;
	getFamilyPage: (familyId: string, fallbackPage?: number) => number;
	setAnchorPostId: (postId: string | null) => void;
	setPendingSwitchAnchor: (anchor: PendingThemeSwitchAnchor | null) => void;
	peekPendingSwitchAnchor: () => PendingThemeSwitchAnchor | null;
	consumePendingSwitchAnchor: (
		match: PendingThemeSwitchAnchorMatch,
	) => PendingThemeSwitchAnchor | null;
	clearPendingSwitchAnchor: () => void;
	getCurrentNavigation: () => HomeFeedNavigationState;
	setCurrentNavigation: (nav: {
		pageInstanceId: number;
		entryReason: HomeFeedNavigationEntryReason;
		historyIndex: number;
		historyAction?: HomeFeedHistoryAction;
	}) => void;
	syncInitialHistoryIndex: (realIndex: number) => void;
	markHistoryEntryConsumed: (pageInstanceId?: number) => void;
	saveHistoryEntry: (entry: HomeFeedHistoryEntryInput) => void;
	patchHistoryEntryAnchor: (patch: HomeFeedHistoryAnchorPatch) => void;
	getHistoryEntry: (historyIndex: number) => HomeFeedHistoryEntry | null;
	getHistoryEntryCount: () => number;
	truncateHistoryForwardBranches: (fromIndex: number) => void;
	consumeHistoryEntryForPage: (
		pageInstanceId: number,
		pathname: string,
		familyId: string,
	) => HomeFeedHistoryEntry | null;
	reset: () => void;
}

/**
 * 构造无碰撞的首页筛选/排序签名：
 * 使用 JSON 数组序列化，避免分类名或标签名包含 `|` 时与分隔符碰撞。
 */
export function buildHomeFeedFilterSig(
	selectedCategory: string | null | undefined,
	selectedTag: string | null | undefined,
	sortBy: HomeFeedSortMode | string | null | undefined,
): string {
	return JSON.stringify([
		selectedCategory ?? null,
		selectedTag ?? null,
		sortBy || "latest",
	]);
}

function createInitialSnapshot(): HomeFeedStateSnapshot {
	return {
		selectedCategory: null,
		selectedTag: null,
		sortBy: "latest",
		viewMode: "list",
		anchorPostId: null,
		pendingSwitchAnchor: null,
		familyPages: {},
	};
}

function createInitialNavigation(): HomeFeedNavigationState {
	// 对齐 Swup 4.9.2 初始历史序号（this.currentHistoryIndex = window.history.state?.index ?? 1）
	return {
		pageInstanceId: 1,
		entryReason: "initial",
		historyIndex: 1,
		historyEntryConsumed: false,
	};
}

function normalizeAnchorOffset(
	offsetPx: number | null | undefined,
): number | null {
	return typeof offsetPx === "number" && Number.isFinite(offsetPx)
		? Math.round(offsetPx)
		: null;
}

function normalizePostId(postId: string | null | undefined): string | null {
	return typeof postId === "string" && postId.trim() ? postId.trim() : null;
}

/**
 * 创建与具体视觉家族无关的首页状态存储（纯核心，可独立单测）：
 * 保留筛选、排序、视图偏好、稳定文章 ID 锚点、一次性换肤交接锚点、每家族独立页码记忆，
 * 以及按历史索引分桶的有界历史恢复快照（支持单次消费与正向分叉截断），
 * 避免跨家族卸载/重建首页视图时丢失阅读上下文，同时防止陈旧浏览记忆覆盖显式静态分页（如 /3/）。
 */
export function createHomeFeedStateStore(): HomeFeedStateStore {
	let state = createInitialSnapshot();
	let currentNavigation = createInitialNavigation();
	const historyEntries = new Map<number, HomeFeedHistoryEntry>();

	const writeBoundedHistoryEntry = (entry: HomeFeedHistoryEntry): void => {
		if (historyEntries.has(entry.historyIndex)) {
			historyEntries.delete(entry.historyIndex);
		}
		while (historyEntries.size >= MAX_HOME_FEED_HISTORY_ENTRIES) {
			const oldestKey = historyEntries.keys().next().value;
			if (oldestKey === undefined) break;
			historyEntries.delete(oldestKey);
		}
		historyEntries.set(entry.historyIndex, entry);
	};

	const truncateForward = (fromIndex: number): void => {
		const safeFrom = Math.max(0, Math.floor(Number(fromIndex) || 0));
		for (const key of Array.from(historyEntries.keys())) {
			if (key >= safeFrom) {
				historyEntries.delete(key);
			}
		}
	};

	return {
		getSnapshot() {
			return {
				...state,
				pendingSwitchAnchor: state.pendingSwitchAnchor
					? { ...state.pendingSwitchAnchor }
					: null,
				familyPages: { ...state.familyPages },
			};
		},
		update(patch) {
			state = {
				...state,
				...(patch.selectedCategory !== undefined
					? { selectedCategory: patch.selectedCategory }
					: {}),
				...(patch.selectedTag !== undefined
					? { selectedTag: patch.selectedTag }
					: {}),
				...(patch.sortBy !== undefined ? { sortBy: patch.sortBy } : {}),
				...(patch.viewMode !== undefined ? { viewMode: patch.viewMode } : {}),
				...(patch.anchorPostId !== undefined
					? { anchorPostId: patch.anchorPostId }
					: {}),
			};
			return this.getSnapshot();
		},
		setFamilyPage(familyId, page) {
			if (!familyId) return;
			const safe = Math.max(1, Math.floor(Number(page) || 1));
			state = {
				...state,
				familyPages: {
					...state.familyPages,
					[familyId]: safe,
				},
			};
		},
		getFamilyPage(familyId, fallbackPage = 1) {
			const stored = familyId ? state.familyPages[familyId] : undefined;
			if (
				typeof stored === "number" &&
				Number.isFinite(stored) &&
				stored >= 1
			) {
				return Math.floor(stored);
			}
			return Math.max(1, Math.floor(Number(fallbackPage) || 1));
		},
		setAnchorPostId(postId) {
			state = {
				...state,
				anchorPostId: normalizePostId(postId),
			};
		},
		setPendingSwitchAnchor(anchor) {
			if (!anchor?.postId.trim()) {
				state = { ...state, pendingSwitchAnchor: null };
				return;
			}
			state = {
				...state,
				pendingSwitchAnchor: {
					postId: anchor.postId.trim(),
					relativeOffsetPx: normalizeAnchorOffset(anchor.relativeOffsetPx),
					filterSig: anchor.filterSig,
					targetFamily: anchor.targetFamily,
					pageInstanceId: anchor.pageInstanceId,
				},
			};
		},
		peekPendingSwitchAnchor() {
			return state.pendingSwitchAnchor
				? { ...state.pendingSwitchAnchor }
				: null;
		},
		consumePendingSwitchAnchor(match) {
			const cur = state.pendingSwitchAnchor;
			if (!cur) return null;
			if (
				cur.targetFamily !== match.targetFamily ||
				cur.pageInstanceId !== match.pageInstanceId ||
				cur.filterSig !== match.filterSig
			) {
				return null;
			}
			state = { ...state, pendingSwitchAnchor: null };
			return { ...cur };
		},
		clearPendingSwitchAnchor() {
			if (state.pendingSwitchAnchor !== null) {
				state = { ...state, pendingSwitchAnchor: null };
			}
		},
		getCurrentNavigation() {
			return { ...currentNavigation };
		},
		setCurrentNavigation(nav) {
			const safeIndex = Math.max(0, Math.floor(Number(nav.historyIndex) || 0));
			if (nav.entryReason === "explicit") {
				if (nav.historyAction === "replace") {
					// Swup history.action === "replace" 仅替换当前槽，保留浏览器仍存活的 Forward 历史分叉
					historyEntries.delete(safeIndex);
				} else {
					// R-C03-B3B-CORE-R3 P2-1：若此前存在 visit:abort 跨槽 push 跳跃（如 prev=1 -> safeIndex=3），
					// 同步截断 >= min(safeIndex, prev + 1) 以清理被中止访问 pushState 销毁的中间废弃前向桶
					truncateForward(
						Math.min(safeIndex, currentNavigation.historyIndex + 1),
					);
				}
			}
			currentNavigation = {
				pageInstanceId: nav.pageInstanceId,
				entryReason: nav.entryReason,
				historyIndex: safeIndex,
				historyEntryConsumed: false,
			};
		},
		syncInitialHistoryIndex(realIndex) {
			if (currentNavigation.entryReason !== "initial") return;
			const safeReal = Math.max(0, Math.floor(Number(realIndex) || 0));
			const oldIndex = currentNavigation.historyIndex;
			if (safeReal === oldIndex) return;
			const existingInitial = historyEntries.get(oldIndex);
			if (existingInitial && !historyEntries.has(safeReal)) {
				historyEntries.delete(oldIndex);
				writeBoundedHistoryEntry({
					...existingInitial,
					historyIndex: safeReal,
				});
			}
			currentNavigation = {
				...currentNavigation,
				historyIndex: safeReal,
			};
		},
		markHistoryEntryConsumed(pageInstanceId) {
			if (
				pageInstanceId === undefined ||
				pageInstanceId === currentNavigation.pageInstanceId
			) {
				currentNavigation = {
					...currentNavigation,
					historyEntryConsumed: true,
				};
			}
		},
		saveHistoryEntry(entry) {
			if (!entry.familyId) return;
			const safeIndex = Math.max(
				0,
				Math.floor(Number(entry.historyIndex) || 0),
			);
			const safePage = Math.max(1, Math.floor(Number(entry.page) || 1));
			const normalizedPath = normalizeRoutePathname(entry.pathname);
			const sortBy: HomeFeedSortMode =
				entry.sortBy === "words" ? "words" : "latest";
			const viewMode: HomeFeedViewMode =
				entry.viewMode === "grid" ? "grid" : "list";
			writeBoundedHistoryEntry({
				historyIndex: safeIndex,
				pathname: normalizedPath,
				familyId: entry.familyId,
				page: safePage,
				selectedCategory: entry.selectedCategory ?? null,
				selectedTag: entry.selectedTag ?? null,
				sortBy,
				viewMode,
				anchorPostId: normalizePostId(entry.anchorPostId),
				anchorOffsetPx: normalizeAnchorOffset(entry.anchorOffsetPx),
				filterSig:
					entry.filterSig ??
					buildHomeFeedFilterSig(
						entry.selectedCategory,
						entry.selectedTag,
						sortBy,
					),
			});
		},
		patchHistoryEntryAnchor(patch) {
			if (!patch.familyId) return;
			const safeIndex = Math.max(
				0,
				Math.floor(Number(patch.historyIndex) || 0),
			);
			const normalizedPath = normalizeRoutePathname(patch.pathname);
			const existing = historyEntries.get(safeIndex);
			const nextAnchorPostId = normalizePostId(patch.anchorPostId);
			const nextAnchorOffsetPx =
				nextAnchorPostId !== null
					? normalizeAnchorOffset(patch.anchorOffsetPx)
					: null;
			if (
				existing &&
				existing.pathname === normalizedPath &&
				existing.familyId === patch.familyId
			) {
				writeBoundedHistoryEntry({
					...existing,
					anchorPostId: nextAnchorPostId,
					anchorOffsetPx: nextAnchorOffsetPx,
				});
				return;
			}
			// P1-2：同路径跨家族换肤后离页，必须清除旧家族僵尸快照并按当前家族落位新锚点（无可见锚点则删除旧桶）
			if (
				existing &&
				existing.pathname === normalizedPath &&
				existing.familyId !== patch.familyId
			) {
				if (nextAnchorPostId === null) {
					historyEntries.delete(safeIndex);
					return;
				}
				const keepFilters = patch.preserveFilters !== false;
				const cat = keepFilters ? state.selectedCategory : null;
				const tag = keepFilters ? state.selectedTag : null;
				const sort: HomeFeedSortMode = keepFilters ? state.sortBy : "latest";
				const view: HomeFeedViewMode = keepFilters ? state.viewMode : "list";
				writeBoundedHistoryEntry({
					historyIndex: safeIndex,
					pathname: normalizedPath,
					familyId: patch.familyId,
					page: this.getFamilyPage(patch.familyId, 1),
					selectedCategory: cat,
					selectedTag: tag,
					sortBy: sort,
					viewMode: view,
					anchorPostId: nextAnchorPostId,
					anchorOffsetPx: nextAnchorOffsetPx,
					filterSig: buildHomeFeedFilterSig(cat, tag, sort),
				});
				return;
			}
			// P2-2：无既有快照且无可见锚点时不凭空捏造空条目；存在可见锚点时按 preserveFilters 隔离筛选态新建
			if (!existing && nextAnchorPostId !== null) {
				const keepFilters = patch.preserveFilters !== false;
				const cat = keepFilters ? state.selectedCategory : null;
				const tag = keepFilters ? state.selectedTag : null;
				const sort: HomeFeedSortMode = keepFilters ? state.sortBy : "latest";
				const view: HomeFeedViewMode = keepFilters ? state.viewMode : "list";
				writeBoundedHistoryEntry({
					historyIndex: safeIndex,
					pathname: normalizedPath,
					familyId: patch.familyId,
					page: this.getFamilyPage(patch.familyId, 1),
					selectedCategory: cat,
					selectedTag: tag,
					sortBy: sort,
					viewMode: view,
					anchorPostId: nextAnchorPostId,
					anchorOffsetPx: nextAnchorOffsetPx,
					filterSig: buildHomeFeedFilterSig(cat, tag, sort),
				});
			}
		},
		getHistoryEntry(historyIndex) {
			const hit = historyEntries.get(historyIndex);
			return hit ? { ...hit } : null;
		},
		getHistoryEntryCount() {
			return historyEntries.size;
		},
		truncateHistoryForwardBranches(fromIndex) {
			truncateForward(fromIndex);
		},
		consumeHistoryEntryForPage(pageInstanceId, pathname, familyId) {
			if (
				currentNavigation.pageInstanceId !== pageInstanceId ||
				currentNavigation.entryReason !== "history" ||
				currentNavigation.historyEntryConsumed
			) {
				return null;
			}
			const entry = historyEntries.get(currentNavigation.historyIndex);
			if (!entry) return null;
			const normalizedPath = normalizeRoutePathname(pathname);
			if (entry.pathname !== normalizedPath || entry.familyId !== familyId) {
				return null;
			}
			currentNavigation = {
				...currentNavigation,
				historyEntryConsumed: true,
			};
			return { ...entry };
		},
		reset() {
			state = createInitialSnapshot();
			currentNavigation = createInitialNavigation();
			historyEntries.clear();
		},
	};
}

const GLOBAL_HOME_FEED_STATE_KEY = Symbol.for("lengxi.homeFeedState.v1");

export function getHomeFeedStateStore(): HomeFeedStateStore {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			HomeFeedStateStore | undefined
		>;
		if (!g[GLOBAL_HOME_FEED_STATE_KEY]) {
			g[GLOBAL_HOME_FEED_STATE_KEY] = createHomeFeedStateStore();
		}
		return g[GLOBAL_HOME_FEED_STATE_KEY];
	}
	return createHomeFeedStateStore();
}

export function getHomeFeedState(): HomeFeedStateSnapshot {
	return getHomeFeedStateStore().getSnapshot();
}

export function updateHomeFeedState(
	patch: Partial<
		Pick<
			HomeFeedStateSnapshot,
			| "selectedCategory"
			| "selectedTag"
			| "sortBy"
			| "viewMode"
			| "anchorPostId"
		>
	>,
): HomeFeedStateSnapshot {
	return getHomeFeedStateStore().update(patch);
}

export function setHomeFeedFamilyPage(familyId: string, page: number): void {
	getHomeFeedStateStore().setFamilyPage(familyId, page);
}

export function getHomeFeedFamilyPage(
	familyId: string,
	fallbackPage = 1,
): number {
	return getHomeFeedStateStore().getFamilyPage(familyId, fallbackPage);
}

export function setHomeFeedAnchorPostId(postId: string | null): void {
	getHomeFeedStateStore().setAnchorPostId(postId);
}

export function setPendingThemeSwitchAnchor(
	anchor: PendingThemeSwitchAnchor | null,
): void {
	getHomeFeedStateStore().setPendingSwitchAnchor(anchor);
}

export function peekPendingThemeSwitchAnchor(): PendingThemeSwitchAnchor | null {
	return getHomeFeedStateStore().peekPendingSwitchAnchor();
}

export function consumePendingThemeSwitchAnchor(
	match: PendingThemeSwitchAnchorMatch,
): PendingThemeSwitchAnchor | null {
	return getHomeFeedStateStore().consumePendingSwitchAnchor(match);
}

export function clearPendingThemeSwitchAnchor(): void {
	getHomeFeedStateStore().clearPendingSwitchAnchor();
}

export function getCurrentHomeFeedNavigation(): HomeFeedNavigationState {
	return getHomeFeedStateStore().getCurrentNavigation();
}

export function setCurrentHomeFeedNavigation(nav: {
	pageInstanceId: number;
	entryReason: HomeFeedNavigationEntryReason;
	historyIndex: number;
	historyAction?: HomeFeedHistoryAction;
}): void {
	getHomeFeedStateStore().setCurrentNavigation(nav);
}

export function syncInitialHomeFeedHistoryIndex(realIndex: number): void {
	getHomeFeedStateStore().syncInitialHistoryIndex(realIndex);
}

export function markHomeFeedHistoryEntryConsumed(
	pageInstanceId?: number,
): void {
	getHomeFeedStateStore().markHistoryEntryConsumed(pageInstanceId);
}

export function saveHomeFeedHistoryEntry(
	entry: HomeFeedHistoryEntryInput,
): void {
	getHomeFeedStateStore().saveHistoryEntry(entry);
}

export function patchHomeFeedHistoryAnchor(
	patch: HomeFeedHistoryAnchorPatch,
): void {
	getHomeFeedStateStore().patchHistoryEntryAnchor(patch);
}

export function getHomeFeedHistoryEntry(
	historyIndex: number,
): HomeFeedHistoryEntry | null {
	return getHomeFeedStateStore().getHistoryEntry(historyIndex);
}

export function truncateHomeFeedHistoryForwardBranches(
	fromIndex: number,
): void {
	getHomeFeedStateStore().truncateHistoryForwardBranches(fromIndex);
}

export function consumeHomeFeedHistoryEntryForPage(
	pageInstanceId: number,
	pathname: string,
	familyId: string,
): HomeFeedHistoryEntry | null {
	return getHomeFeedStateStore().consumeHistoryEntryForPage(
		pageInstanceId,
		pathname,
		familyId,
	);
}

export function resetHomeFeedState(): void {
	getHomeFeedStateStore().reset();
}

/**
 * 根据稳定文章 ID 与目标家族单页容量计算所在 1-based 页码：
 * 跨家族容量不同（如手账 6 篇/页 vs 流萤 10 篇/页）时按文章 ID 交接位置，
 * 绝不把两种容量的页码强行视作同一段内容。
 */
export function findPageIndexForPostId(
	orderedPostIds: readonly string[],
	anchorPostId: string | null,
	pageSize: number,
): number | null {
	if (!anchorPostId || pageSize <= 0) return null;
	const idx = orderedPostIds.indexOf(anchorPostId);
	if (idx < 0) return null;
	return Math.floor(idx / pageSize) + 1;
}

function resolveVisibleTopbarOffsetPx(): number {
	if (
		typeof document === "undefined" ||
		typeof window === "undefined" ||
		typeof document.getElementById !== "function"
	) {
		return 92;
	}
	const candidates = [
		document.getElementById("theme-chrome-top"),
		document.getElementById("navbar"),
	];
	for (const el of candidates) {
		if (!el) continue;
		if (typeof window.getComputedStyle === "function") {
			const style = window.getComputedStyle(el);
			if (style.display === "none" || style.visibility === "hidden") continue;
		}
		const h = el.offsetHeight || Math.round(el.getBoundingClientRect().height);
		if (h > 0) {
			return Math.max(56, Math.round(h + 18));
		}
	}
	return 92;
}

export function clampAnchorViewportOffset(
	rawTopPx: number,
	headerOffsetPx: number,
	viewportHeight: number,
): number {
	const safeHeader = Math.max(56, Math.round(headerOffsetPx || 92));
	const safeMax = Math.max(
		safeHeader,
		Math.round((viewportHeight || 720) - 120),
	);
	if (!Number.isFinite(rawTopPx)) return safeHeader;
	return Math.max(safeHeader, Math.min(Math.round(rawTopPx), safeMax));
}

/**
 * 仅用于静态分页（如 /3/ 顶部）跨家族页码换算：
 * 返回首页流中首张已渲染卡片的稳定 `[data-post-id]`（不要求在视口内），搭配 `relativeOffsetPx: null` 使用，绝不触发滚动。
 */
export function captureFirstHomePostId(root?: ParentNode): string | null {
	if (typeof document === "undefined" && !root) {
		return null;
	}
	const scope = root ?? document;
	const cards = Array.from(
		scope.querySelectorAll<HTMLElement>("[data-post-id]"),
	);
	for (const card of cards) {
		const id = card.getAttribute("data-post-id")?.trim();
		if (!id) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		return id;
	}
	return null;
}

/**
 * 从当前已渲染首页流中捕获视口内第一篇真实可见文章的稳定 `[data-post-id]` 及安全钳位后的相对视口偏移：
 * 兼容流萤 `PostCard.astro`、手账 `MacaronCenterFeed.svelte` 及未来任意家族；
 * 当所有卡片均在屏外（零视口交集，例如用户仍停留在 Hero 首屏内）时严格返回 `null`，绝不回落捕获屏外卡片制造误滚。
 */
export function captureVisibleHomePostAnchor(
	root?: ParentNode,
	preferredPostId?: string | null,
): CapturedHomePostAnchor | null {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return null;
	}
	const scope = root ?? document;
	const cards = Array.from(
		scope.querySelectorAll<HTMLElement>("[data-post-id]"),
	);
	if (cards.length === 0) return null;

	const headerOffset = resolveVisibleTopbarOffsetPx();
	const vh = window.innerHeight || 720;
	let bestCandidate: { id: string; distance: number; top: number } | null =
		null;
	let preferredCandidate: { id: string; distance: number; top: number } | null =
		null;

	for (const card of cards) {
		const id = card.getAttribute("data-post-id")?.trim();
		if (!id) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		if (rect.bottom <= headerOffset || rect.top >= vh) {
			continue;
		}
		const distance = Math.abs(rect.top - headerOffset);
		if (preferredPostId && id === preferredPostId) {
			preferredCandidate = { id, distance, top: rect.top };
		}
		if (!bestCandidate || distance < bestCandidate.distance) {
			bestCandidate = { id, distance, top: rect.top };
		}
	}

	if (
		preferredCandidate &&
		(!bestCandidate ||
			preferredCandidate.distance <= bestCandidate.distance + 8)
	) {
		return {
			postId: preferredCandidate.id,
			relativeOffsetPx: clampAnchorViewportOffset(
				preferredCandidate.top,
				headerOffset,
				vh,
			),
		};
	}

	if (bestCandidate) {
		return {
			postId: bestCandidate.id,
			relativeOffsetPx: clampAnchorViewportOffset(
				bestCandidate.top,
				headerOffset,
				vh,
			),
		};
	}

	return null;
}

/** 兼容包装：返回视口内第一篇可见文章的稳定 `[data-post-id]` */
export function captureVisibleHomePostAnchorId(
	root?: ParentNode,
	preferredPostId?: string | null,
): string | null {
	return captureVisibleHomePostAnchor(root, preferredPostId)?.postId ?? null;
}

export interface AlignViewportToPostAnchorOptions {
	/** 当 preferredOffsetPx 为空时是否显式允许按默认 96px 偏移执行滚动（默认 false，缺偏移绝不误滚） */
	allowDefaultOffset?: boolean;
}

/**
 * 跨家族切换首页或历史恢复后，若目标家族当前视图渲染了该稳定 `[data-post-id]` 卡片且具备有效偏移（或显式允许默认偏移），
 * 将其即时对齐至舒适阅读位置；缺少偏移且未显式允许时返回 false 零滚动。
 */
export function alignViewportToPostAnchor(
	postId: string | null,
	root?: ParentNode,
	preferredOffsetPx?: number | null,
	options?: AlignViewportToPostAnchorOptions,
): boolean {
	if (
		!postId ||
		typeof document === "undefined" ||
		typeof window === "undefined"
	) {
		return false;
	}
	const hasExplicitOffset =
		typeof preferredOffsetPx === "number" && Number.isFinite(preferredOffsetPx);
	if (!hasExplicitOffset && !options?.allowDefaultOffset) {
		return false;
	}
	const scope = root ?? document;
	const cards = Array.from(
		scope.querySelectorAll<HTMLElement>("[data-post-id]"),
	);
	const headerOffset = resolveVisibleTopbarOffsetPx();
	const offsetPx = hasExplicitOffset
		? clampAnchorViewportOffset(
				preferredOffsetPx,
				headerOffset,
				window.innerHeight || 720,
			)
		: clampAnchorViewportOffset(96, headerOffset, window.innerHeight || 720);
	for (const card of cards) {
		if (card.getAttribute("data-post-id")?.trim() !== postId) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		const targetTop = Math.max(
			0,
			Math.round(rect.top + window.scrollY - offsetPx),
		);
		const maxScroll = Math.max(
			0,
			document.documentElement.scrollHeight - window.innerHeight,
		);
		window.scrollTo({
			top: Math.min(targetTop, maxScroll),
			behavior: "instant",
		});
		return true;
	}
	return false;
}
