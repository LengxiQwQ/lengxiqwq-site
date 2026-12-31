import { isRealBrowserRuntime } from "./selectionStore";

export type HomeFeedSortMode = "latest" | "words";
export type HomeFeedViewMode = "list" | "grid";

export interface HomeFeedStateSnapshot {
	selectedCategory: string | null;
	selectedTag: string | null;
	sortBy: HomeFeedSortMode;
	viewMode: HomeFeedViewMode;
	/** 跨家族交接使用的稳定文章 ID 锚点（绝不直接把不同页容量的页码强行等价） */
	anchorPostId: string | null;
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
	reset: () => void;
}

function createInitialSnapshot(): HomeFeedStateSnapshot {
	return {
		selectedCategory: null,
		selectedTag: null,
		sortBy: "latest",
		viewMode: "list",
		anchorPostId: null,
		familyPages: {},
	};
}

/**
 * 创建与具体视觉家族无关的首页状态存储（纯核心，可独立单测）：
 * 保留筛选、排序、视图偏好、稳定文章 ID 锚点以及每家族独立页码记忆，
 * 避免跨家族卸载/重建首页视图时丢失阅读上下文。
 */
export function createHomeFeedStateStore(): HomeFeedStateStore {
	let state = createInitialSnapshot();

	return {
		getSnapshot() {
			return {
				...state,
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
			const normalized =
				typeof postId === "string" && postId.trim() ? postId.trim() : null;
			state = {
				...state,
				anchorPostId: normalized,
			};
		},
		reset() {
			state = createInitialSnapshot();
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

/**
 * 从当前已渲染首页流中捕获视口内第一篇可见文章的稳定 `[data-post-id]`，
 * 兼容流萤 `PostCard.astro`、手账 `MacaronCenterFeed.svelte`、影院 `CinemaHomeFeed.svelte` 及未来任意家族；
 * 若 `preferredPostId` 仍位于当前视口内（尤其双列网格同行等距场景），优先保留该稳定锚点防止抖动跳列。
 */
export function captureVisibleHomePostAnchorId(
	root?: ParentNode,
	preferredPostId?: string | null,
): string | null {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return null;
	}
	const scope = root ?? document;
	const cards = Array.from(
		scope.querySelectorAll<HTMLElement>("[data-post-id]"),
	);
	if (cards.length === 0) return null;

	const headerOffset = 92;
	let fallbackVisibleId: string | null = null;
	let bestCandidate: { id: string; distance: number } | null = null;
	let preferredCandidate: { id: string; distance: number } | null = null;

	for (const card of cards) {
		const id = card.getAttribute("data-post-id")?.trim();
		if (!id) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		if (!fallbackVisibleId) fallbackVisibleId = id;
		// 跳过已完全滚出视口上方或完全位于视口下方的卡片
		if (rect.bottom <= headerOffset || rect.top >= window.innerHeight) {
			continue;
		}
		const distance = Math.abs(rect.top - headerOffset);
		if (preferredPostId && id === preferredPostId) {
			preferredCandidate = { id, distance };
		}
		if (!bestCandidate || distance < bestCandidate.distance) {
			bestCandidate = { id, distance };
		}
	}

	if (
		preferredCandidate &&
		(!bestCandidate ||
			preferredCandidate.distance <= bestCandidate.distance + 8)
	) {
		return preferredCandidate.id;
	}

	return bestCandidate?.id ?? fallbackVisibleId;
}

/**
 * 跨家族切换首页后，若目标家族当前视图渲染了该稳定 `[data-post-id]` 卡片，
 * 将其平滑/即时对齐至舒适阅读位置；若目标页未包含该 ID 则返回 false 交由默认滚位逻辑处理。
 */
export function alignViewportToPostAnchor(
	postId: string | null,
	root?: ParentNode,
): boolean {
	if (
		!postId ||
		typeof document === "undefined" ||
		typeof window === "undefined"
	) {
		return false;
	}
	const scope = root ?? document;
	const cards = Array.from(
		scope.querySelectorAll<HTMLElement>("[data-post-id]"),
	);
	for (const card of cards) {
		if (card.getAttribute("data-post-id")?.trim() !== postId) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		const targetTop = Math.max(0, Math.round(rect.top + window.scrollY - 96));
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
