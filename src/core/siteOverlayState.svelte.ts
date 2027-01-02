import {
	createScrollLockCoordinator,
	type OverlayLockHandle,
	type ScrollLockCoordinator,
	type ScrollLockHandleInfo,
} from "./overlayCoordinator";
import { isRealBrowserRuntime } from "./selectionStore";

export type { OverlayLockHandle, ScrollLockCoordinator, ScrollLockHandleInfo };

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
	ownsInlineOverflow: boolean;
	savedInlineOverflow: string;
	savedInlineOverflowPriority: string;
	savedInlineOverflowX: string;
	savedInlineOverflowXPriority: string;
	savedInlineOverflowY: string;
	savedInlineOverflowYPriority: string;
}

const GLOBAL_OVERLAY_HANDLES_KEY = Symbol.for("lengxi.siteOverlayHandles.v3");

function createOverlayRuntimeHandles(): OverlayRuntimeHandles {
	const handles: OverlayRuntimeHandles = {
		toastTimer: null,
		ownsInlineOverflow: false,
		savedInlineOverflow: "",
		savedInlineOverflowPriority: "",
		savedInlineOverflowX: "",
		savedInlineOverflowXPriority: "",
		savedInlineOverflowY: "",
		savedInlineOverflowYPriority: "",
		scrollCoordinator: null as unknown as ScrollLockCoordinator,
	};

	const applyDocumentScrollLock = (locked: boolean): void => {
		if (typeof document === "undefined") return;
		const style = document.documentElement?.style;
		if (!style) return;
		const hasCssPropApi =
			typeof style.getPropertyValue === "function" &&
			typeof style.setProperty === "function" &&
			typeof style.removeProperty === "function";
		const getPrio = (prop: string): string =>
			typeof style.getPropertyPriority === "function"
				? style.getPropertyPriority(prop)
				: "";

		if (locked) {
			if (!handles.ownsInlineOverflow) {
				const currentOverflow = hasCssPropApi
					? style.getPropertyValue("overflow")
					: (style.overflow ?? "");
				// R-C05-B2C P2-2：若外部已将 overflow 设为 hidden（含 !important），不抢占所有权也不覆写优先级，
				// 防止外部先释放后协调器晚释放误将 hidden 回写造成永久锁滚
				if (currentOverflow.trim().toLowerCase() === "hidden") {
					return;
				}
				handles.savedInlineOverflow = currentOverflow;
				handles.savedInlineOverflowPriority = getPrio("overflow");
				if (hasCssPropApi && !currentOverflow) {
					handles.savedInlineOverflowX = style.getPropertyValue("overflow-x");
					handles.savedInlineOverflowXPriority = getPrio("overflow-x");
					handles.savedInlineOverflowY = style.getPropertyValue("overflow-y");
					handles.savedInlineOverflowYPriority = getPrio("overflow-y");
				} else {
					handles.savedInlineOverflowX = "";
					handles.savedInlineOverflowXPriority = "";
					handles.savedInlineOverflowY = "";
					handles.savedInlineOverflowYPriority = "";
				}
				handles.ownsInlineOverflow = true;
			}
			if (hasCssPropApi) {
				style.setProperty("overflow", "hidden");
			} else {
				style.overflow = "hidden";
			}
			return;
		}

		// R05 2C / E-7 + R-C05-B2C P2-2：仅还原由本协调器取得的内联 overflow（含 priority 与单轴 overflow-x/y）
		if (!handles.ownsInlineOverflow) return;
		const prevValue = handles.savedInlineOverflow;
		const prevPriority = handles.savedInlineOverflowPriority;
		const prevX = handles.savedInlineOverflowX;
		const prevXPrio = handles.savedInlineOverflowXPriority;
		const prevY = handles.savedInlineOverflowY;
		const prevYPrio = handles.savedInlineOverflowYPriority;
		handles.ownsInlineOverflow = false;
		handles.savedInlineOverflow = "";
		handles.savedInlineOverflowPriority = "";
		handles.savedInlineOverflowX = "";
		handles.savedInlineOverflowXPriority = "";
		handles.savedInlineOverflowY = "";
		handles.savedInlineOverflowYPriority = "";

		if (hasCssPropApi) {
			if (prevValue) {
				style.setProperty("overflow", prevValue, prevPriority);
			} else {
				style.removeProperty("overflow");
				if (prevX) {
					style.setProperty("overflow-x", prevX, prevXPrio);
				}
				if (prevY) {
					style.setProperty("overflow-y", prevY, prevYPrio);
				}
			}
		} else {
			style.overflow = prevValue;
		}
	};

	handles.scrollCoordinator = createScrollLockCoordinator(
		applyDocumentScrollLock,
	);
	return handles;
}

const localOverlayHandles: OverlayRuntimeHandles =
	createOverlayRuntimeHandles();

function getOverlayHandles(): OverlayRuntimeHandles {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			OverlayRuntimeHandles | undefined
		>;
		if (!g[GLOBAL_OVERLAY_HANDLES_KEY]) {
			g[GLOBAL_OVERLAY_HANDLES_KEY] = createOverlayRuntimeHandles();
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
	panelEl: HTMLElement | null = null,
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
	return getOverlayHandles().scrollCoordinator.acquireHandle(owner, panelEl);
}

export function acquireDocumentScrollLock(
	owner = "site-overlay",
	panelEl: HTMLElement | null = null,
): () => void {
	const handle = acquireDocumentScrollLockHandle(owner, panelEl);
	return () => {
		handle.release();
	};
}

export function reclaimDisconnectedDocumentScrollLocks(
	predicate?: (info: ScrollLockHandleInfo) => boolean,
): number {
	return getOverlayHandles().scrollCoordinator.reclaimDisconnectedHandles(
		predicate,
	);
}

export function getDocumentScrollLockCount(): number {
	return getOverlayHandles().scrollCoordinator.count;
}

export function resetDocumentScrollLocks(): void {
	getOverlayHandles().scrollCoordinator.reset();
}
