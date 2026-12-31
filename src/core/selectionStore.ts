import type { ThemeId } from "@/themes/contracts";

export interface SelectionIntentSnapshot {
	intentSeq: number;
	pageInstanceId: number;
}

export interface SelectionCoordinator {
	getCommittedThemeId: () => ThemeId | null;
	setCommittedThemeId: (themeId: ThemeId) => void;
	getCommittedWallpaperId: (themeId: ThemeId) => string | null;
	setCommittedWallpaperId: (themeId: ThemeId, wallpaperId: string) => void;
	beginSelectionIntent: () => SelectionIntentSnapshot;
	getCurrentIntentSeq: () => number;
	isLatestSelectionIntent: (intentSeq: number) => boolean;
	getCurrentPageInstanceId: () => number;
	isCurrentPageInstance: (pageInstanceId: number) => boolean;
	bumpPageInstance: () => number;
	acquireVisualSwitchLock: (onChange: (active: boolean) => void) => () => void;
	resetVisualSwitchLocks: (onChange: (active: boolean) => void) => void;
	getVisualSwitchLockCount: () => number;
	resetForTests: () => void;
}

/** 严格区分真实浏览器 DOM 运行时与 Astro/Vite SSR 残缺 window 垫片，严禁服务端共享访客状态 */
export function isRealBrowserRuntime(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof document !== "undefined" &&
		typeof window.addEventListener === "function"
	);
}

/**
 * 站点已提交选择真源与并发提交守卫（纯核心模块，零 UI 依赖）：
 * - 统一管理会话内已提交的主题与壁纸选择（即便隐私模式/存储配额导致写盘失败，会话内选择仍保持一致）；
 * - 主题切换与站点选图共用同一单调递增意图序号 `intentSeq`，后到的任意操作自动作废在途旧请求；
 * - 每次 Swup `content:replace` 推进 `pageInstanceId`，允许换肤意图跨页生效，但严格禁止旧页面节点与旧滚动位跨页提交；
 * - 使用带 `lockEpoch` 世代号的引用计数锁管理 `is-theme-switching`，杜绝同帧早退残留及旧 rAF 句柄跨 reset 误扣新锁。
 */
export function createSelectionCoordinator(): SelectionCoordinator {
	let committedThemeId: ThemeId | null = null;
	const committedWallpapers = new Map<string, string>();
	let intentSeq = 0;
	let pageInstanceId = 1;
	let visualSwitchLockCount = 0;
	let visualSwitchLockEpoch = 0;

	return {
		getCommittedThemeId(): ThemeId | null {
			return committedThemeId;
		},
		setCommittedThemeId(themeId: ThemeId): void {
			committedThemeId = themeId;
		},
		getCommittedWallpaperId(themeId: ThemeId): string | null {
			return committedWallpapers.get(themeId) ?? null;
		},
		setCommittedWallpaperId(themeId: ThemeId, wallpaperId: string): void {
			committedWallpapers.set(themeId, wallpaperId);
		},
		beginSelectionIntent(): SelectionIntentSnapshot {
			intentSeq += 1;
			return {
				intentSeq,
				pageInstanceId,
			};
		},
		getCurrentIntentSeq(): number {
			return intentSeq;
		},
		isLatestSelectionIntent(seq: number): boolean {
			return seq === intentSeq;
		},
		getCurrentPageInstanceId(): number {
			return pageInstanceId;
		},
		isCurrentPageInstance(id: number): boolean {
			return id === pageInstanceId;
		},
		bumpPageInstance(): number {
			pageInstanceId += 1;
			return pageInstanceId;
		},
		acquireVisualSwitchLock(onChange: (active: boolean) => void): () => void {
			let released = false;
			const acquiredEpoch = visualSwitchLockEpoch;
			visualSwitchLockCount += 1;
			if (visualSwitchLockCount === 1) {
				onChange(true);
			}
			return () => {
				if (released || acquiredEpoch !== visualSwitchLockEpoch) return;
				released = true;
				visualSwitchLockCount = Math.max(0, visualSwitchLockCount - 1);
				if (visualSwitchLockCount === 0) {
					onChange(false);
				}
			};
		},
		resetVisualSwitchLocks(onChange: (active: boolean) => void): void {
			visualSwitchLockEpoch += 1;
			visualSwitchLockCount = 0;
			onChange(false);
		},
		getVisualSwitchLockCount(): number {
			return visualSwitchLockCount;
		},
		resetForTests(): void {
			committedThemeId = null;
			committedWallpapers.clear();
			intentSeq = 0;
			pageInstanceId = 1;
			visualSwitchLockEpoch += 1;
			visualSwitchLockCount = 0;
		},
	};
}

const GLOBAL_SELECTION_COORDINATOR_KEY = Symbol.for(
	"lengxi.selectionCoordinator.v1",
);

export function getSelectionCoordinator(): SelectionCoordinator {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			SelectionCoordinator | undefined
		>;
		if (!g[GLOBAL_SELECTION_COORDINATOR_KEY]) {
			g[GLOBAL_SELECTION_COORDINATOR_KEY] = createSelectionCoordinator();
		}
		return g[GLOBAL_SELECTION_COORDINATOR_KEY];
	}
	return createSelectionCoordinator();
}

export function getCommittedThemeId(): ThemeId | null {
	return getSelectionCoordinator().getCommittedThemeId();
}

export function setCommittedThemeId(themeId: ThemeId): void {
	getSelectionCoordinator().setCommittedThemeId(themeId);
}

export function getCommittedWallpaperId(themeId: ThemeId): string | null {
	return getSelectionCoordinator().getCommittedWallpaperId(themeId);
}

export function setCommittedWallpaperId(
	themeId: ThemeId,
	wallpaperId: string,
): void {
	getSelectionCoordinator().setCommittedWallpaperId(themeId, wallpaperId);
}

export function beginSelectionIntent(): SelectionIntentSnapshot {
	return getSelectionCoordinator().beginSelectionIntent();
}

export function isLatestSelectionIntent(intentSeq: number): boolean {
	return getSelectionCoordinator().isLatestSelectionIntent(intentSeq);
}

export function isCurrentPageInstance(pageInstanceId: number): boolean {
	return getSelectionCoordinator().isCurrentPageInstance(pageInstanceId);
}

export function bumpPageInstance(): number {
	return getSelectionCoordinator().bumpPageInstance();
}

function applyThemeSwitchingClass(active: boolean): void {
	if (typeof document === "undefined") return;
	document.documentElement.classList.toggle("is-theme-switching", active);
}

export function acquireThemeSwitchVisualLock(): () => void {
	return getSelectionCoordinator().acquireVisualSwitchLock(
		applyThemeSwitchingClass,
	);
}

export function resetThemeSwitchVisualLock(): void {
	getSelectionCoordinator().resetVisualSwitchLocks(applyThemeSwitchingClass);
}
