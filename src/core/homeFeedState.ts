import { isRealBrowserRuntime } from "./selectionStore";

export type HomeFeedSortMode = "latest" | "words";
export type HomeFeedViewMode = "list" | "grid";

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
	reset: () => void;
}

export function buildHomeFeedFilterSig(
	selectedCategory: string | null | undefined,
	selectedTag: string | null | undefined,
	sortBy: HomeFeedSortMode | string | null | undefined,
): string {
	return `${selectedCategory ?? ""}|${selectedTag ?? ""}|${sortBy || "latest"}`;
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

/**
 * 创建与具体视觉家族无关的首页状态存储（纯核心，可独立单测）：
 * 保留筛选、排序、视图偏好、稳定文章 ID 锚点、一次性换肤交接锚点以及每家族独立页码记忆，
 * 避免跨家族卸载/重建首页视图时丢失阅读上下文，同时防止陈旧浏览记忆覆盖显式静态分页（如 /3/）。
 */
export function createHomeFeedStateStore(): HomeFeedStateStore {
	let state = createInitialSnapshot();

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
			const normalized =
				typeof postId === "string" && postId.trim() ? postId.trim() : null;
			state = {
				...state,
				anchorPostId: normalized,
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
					relativeOffsetPx:
						typeof anchor.relativeOffsetPx === "number" &&
						Number.isFinite(anchor.relativeOffsetPx)
							? Math.round(anchor.relativeOffsetPx)
							: null,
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
 * 从当前已渲染首页流中捕获视口内第一篇可见文章的稳定 `[data-post-id]` 及安全钳位后的相对视口偏移：
 * 兼容流萤 `PostCard.astro`、手账 `MacaronCenterFeed.svelte` 及未来任意家族；
 * 将 `relativeOffsetPx` 钳位在 `[headerOffset, max(headerOffset, innerHeight - 120)]`，防止高卡片负 top 把目标矮卡片顶出视口上方。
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
	let fallbackVisible: CapturedHomePostAnchor | null = null;
	let bestCandidate: { id: string; distance: number; top: number } | null =
		null;
	let preferredCandidate: { id: string; distance: number; top: number } | null =
		null;

	for (const card of cards) {
		const id = card.getAttribute("data-post-id")?.trim();
		if (!id) continue;
		const rect = card.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		if (!fallbackVisible) {
			fallbackVisible = {
				postId: id,
				relativeOffsetPx: clampAnchorViewportOffset(rect.top, headerOffset, vh),
			};
		}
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

	return fallbackVisible;
}

/** 兼容包装：返回视口内第一篇可见文章的稳定 `[data-post-id]` */
export function captureVisibleHomePostAnchorId(
	root?: ParentNode,
	preferredPostId?: string | null,
): string | null {
	return captureVisibleHomePostAnchor(root, preferredPostId)?.postId ?? null;
}

/**
 * 跨家族切换首页后，若目标家族当前视图渲染了该稳定 `[data-post-id]` 卡片，
 * 按捕获的相对视口偏移（安全钳位，缺省 96px）将其即时对齐至舒适阅读位置；若目标页未包含该 ID 则返回 false。
 */
export function alignViewportToPostAnchor(
	postId: string | null,
	root?: ParentNode,
	preferredOffsetPx?: number | null,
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
	const headerOffset = resolveVisibleTopbarOffsetPx();
	const offsetPx =
		typeof preferredOffsetPx === "number" && Number.isFinite(preferredOffsetPx)
			? clampAnchorViewportOffset(
					preferredOffsetPx,
					headerOffset,
					window.innerHeight || 720,
				)
			: 96;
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
