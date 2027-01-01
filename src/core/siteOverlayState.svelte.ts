import {
	createScrollLockCoordinator,
	type OverlayLockHandle,
	type ScrollLockCoordinator,
} from "./overlayCoordinator";
import { isRealBrowserRuntime } from "./selectionStore";

export type { OverlayLockHandle, ScrollLockCoordinator };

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
	scrollCoordinator: ScrollLockCoordinator;
}

const GLOBAL_OVERLAY_HANDLES_KEY = Symbol.for("lengxi.siteOverlayHandles.v2");

function applyDocumentScrollLock(locked: boolean): void {
	if (typeof document === "undefined") return;
	document.documentElement.style.overflow = locked ? "hidden" : "";
}

const localOverlayHandles: OverlayRuntimeHandles = {
	toastTimer: null,
	scrollCoordinator: createScrollLockCoordinator(applyDocumentScrollLock),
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
				scrollCoordinator: createScrollLockCoordinator(applyDocumentScrollLock),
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
 * 独立句柄化文档滚动锁（归全站宿主持有，而非手账家族运行时）：
 * 同 owner 多次获取各自独立且幂等释放，杜绝导航抽屉、搜索弹窗与聊天模态嵌套开关后把
 * documentElement.style.overflow 误解锁或永久锁死。
 */
export function acquireDocumentScrollLockHandle(
	owner = "site-overlay",
): OverlayLockHandle {
	if (typeof document === "undefined") {
		let released = false;
		return {
			id: 0,
			owner,
			get active() {
				return !released;
			},
			release() {
				if (released) return false;
				released = true;
				return true;
			},
		};
	}
	return getOverlayHandles().scrollCoordinator.acquireHandle(owner);
}

export function acquireDocumentScrollLock(owner = "site-overlay"): () => void {
	const handle = acquireDocumentScrollLockHandle(owner);
	return () => {
		handle.release();
	};
}

export function getDocumentScrollLockCount(): number {
	return getOverlayHandles().scrollCoordinator.count;
}

export function resetDocumentScrollLocks(): void {
	getOverlayHandles().scrollCoordinator.reset();
	if (typeof document !== "undefined") {
		document.documentElement.style.overflow = "";
	}
}
