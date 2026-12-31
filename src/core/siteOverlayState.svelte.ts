import { isRealBrowserRuntime } from "./selectionStore";

export interface SiteOverlayState {
	searchOpen: boolean;
	toastMessage: string | null;
}

const GLOBAL_OVERLAY_STATE_KEY = Symbol.for("lengxi.siteOverlayState.v1");

function getOrCreateOverlayState(): SiteOverlayState {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			SiteOverlayState | undefined
		>;
		if (g[GLOBAL_OVERLAY_STATE_KEY]) {
			return g[GLOBAL_OVERLAY_STATE_KEY];
		}
		const created = $state<SiteOverlayState>({
			searchOpen: false,
			toastMessage: null,
		});
		g[GLOBAL_OVERLAY_STATE_KEY] = created;
		return created;
	}
	return {
		searchOpen: false,
		toastMessage: null,
	};
}

/** 全站宿主按文档寿命持有的公共浮层与提示状态（独立于任意家族与槽位） */
export const siteOverlayState: SiteOverlayState = getOrCreateOverlayState();

interface OverlayRuntimeHandles {
	toastTimer: ReturnType<typeof setTimeout> | null;
	docScrollLockCount: number;
}

const GLOBAL_OVERLAY_HANDLES_KEY = Symbol.for("lengxi.siteOverlayHandles.v1");
const localOverlayHandles: OverlayRuntimeHandles = {
	toastTimer: null,
	docScrollLockCount: 0,
};

function getOverlayHandles(): OverlayRuntimeHandles {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			OverlayRuntimeHandles | undefined
		>;
		if (!g[GLOBAL_OVERLAY_HANDLES_KEY]) {
			g[GLOBAL_OVERLAY_HANDLES_KEY] = {
				toastTimer: null,
				docScrollLockCount: 0,
			};
		}
		return g[GLOBAL_OVERLAY_HANDLES_KEY];
	}
	return localOverlayHandles;
}

/** 展示全站统一 Toast 提示（自动取消上次计时并重置 2.9s 消退） */
export function showSiteOverlayToast(message: string): void {
	const handles = getOverlayHandles();
	if (handles.toastTimer) {
		clearTimeout(handles.toastTimer);
		handles.toastTimer = null;
	}
	siteOverlayState.toastMessage = message;
	handles.toastTimer = setTimeout(() => {
		siteOverlayState.toastMessage = null;
		handles.toastTimer = null;
	}, 2900);
}

export function clearSiteOverlayToast(): void {
	const handles = getOverlayHandles();
	if (handles.toastTimer) {
		clearTimeout(handles.toastTimer);
		handles.toastTimer = null;
	}
	siteOverlayState.toastMessage = null;
}

export function openSiteOverlaySearch(): void {
	siteOverlayState.searchOpen = true;
}

export function closeSiteOverlaySearch(): void {
	siteOverlayState.searchOpen = false;
}

export function toggleSiteOverlaySearch(): boolean {
	const next = !siteOverlayState.searchOpen;
	siteOverlayState.searchOpen = next;
	return next;
}

/**
 * 引用计数文档滚动锁（归全站宿主持有，而非手账家族运行时）：
 * 杜绝导航抽屉与搜索弹窗嵌套开关后把 documentElement.style.overflow 永久锁死在 hidden。
 */
export function acquireDocumentScrollLock(): () => void {
	if (typeof document === "undefined") return () => {};
	const handles = getOverlayHandles();
	let released = false;
	handles.docScrollLockCount += 1;
	if (handles.docScrollLockCount === 1) {
		document.documentElement.style.overflow = "hidden";
	}
	return () => {
		if (released) return;
		released = true;
		handles.docScrollLockCount = Math.max(0, handles.docScrollLockCount - 1);
		if (handles.docScrollLockCount === 0) {
			document.documentElement.style.overflow = "";
		}
	};
}

export function resetDocumentScrollLocks(): void {
	const handles = getOverlayHandles();
	handles.docScrollLockCount = 0;
	if (typeof document !== "undefined") {
		document.documentElement.style.overflow = "";
	}
}
