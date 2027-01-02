import { isRealBrowserRuntime } from "./selectionStore";

export type ModalLayerRole = "nav-drawer" | "site-overlay" | "workspace-modal";

export interface OverlayLockHandle {
	readonly id: number;
	readonly owner: string;
	readonly active: boolean;
	release: () => boolean;
}

export interface ModalStackEntry {
	readonly id: number;
	readonly owner: string;
	readonly role: ModalLayerRole;
	readonly panelEl: HTMLElement | null;
}

export interface ModalLayerHandle extends OverlayLockHandle {
	readonly role: ModalLayerRole;
	readonly panelEl: HTMLElement | null;
}

export interface ModalLayerCoordinator {
	acquireHandle: (
		owner?: string,
		role?: ModalLayerRole,
		panelEl?: HTMLElement | null,
	) => ModalLayerHandle;
	acquireLegacyDepth: () => void;
	releaseLegacyDepth: () => void;
	isTopHandle: (id: number) => boolean;
	getTopEntry: () => ModalStackEntry | null;
	getStack: () => readonly ModalStackEntry[];
	reclaimDisconnectedHandles: (
		predicate?: (entry: ModalStackEntry) => boolean,
	) => number;
	reset: () => void;
	readonly count: number;
}

export interface InertRefCounter {
	acquire: () => void;
	release: () => void;
	acquireHandle: (owner?: string) => OverlayLockHandle;
	reset: () => void;
	readonly count: number;
}

export interface ScrollLockHandleInfo {
	readonly id: number;
	readonly owner: string;
	readonly panelEl: HTMLElement | null;
}

export interface ScrollLockCoordinator {
	acquireHandle: (
		owner?: string,
		panelEl?: HTMLElement | null,
	) => OverlayLockHandle;
	reclaimDisconnectedHandles: (
		predicate?: (info: ScrollLockHandleInfo) => boolean,
	) => number;
	reset: () => void;
	readonly count: number;
}

/**
 * 创建独立句柄化 + 兼容引用计数的 inert 控制器：
 * - 同一 `owner`（如多层嵌套 `ChatModal`）每次 `acquireHandle(owner)` 均获得唯一句柄 ID，
 *   重复释放同一句柄为安全幂等空操作，绝不误递减其他并发模态框的锁；
 * - 同时保留旧 `acquire()` / `release()` 兼容接口，总深度为 `manualDepth + activeHandles.size`。
 */
export function createInertRefCounter(
	applyInert: (inert: boolean) => void,
): InertRefCounter {
	let manualDepth = 0;
	let nextHandleId = 0;
	const activeHandles = new Set<number>();

	const totalDepth = () => manualDepth + activeHandles.size;

	return {
		acquire() {
			const prev = totalDepth();
			manualDepth += 1;
			if (prev === 0) applyInert(true);
		},
		release() {
			if (manualDepth <= 0) return;
			manualDepth -= 1;
			if (totalDepth() === 0) applyInert(false);
		},
		acquireHandle(owner = "anonymous"): OverlayLockHandle {
			const id = ++nextHandleId;
			const prev = totalDepth();
			activeHandles.add(id);
			if (prev === 0) applyInert(true);
			let released = false;
			return {
				id,
				owner,
				get active() {
					return !released && activeHandles.has(id);
				},
				release() {
					if (released) return false;
					released = true;
					if (!activeHandles.delete(id)) return false;
					if (totalDepth() === 0) applyInert(false);
					return true;
				},
			};
		},
		reset() {
			if (totalDepth() > 0) {
				manualDepth = 0;
				activeHandles.clear();
				applyInert(false);
			}
		},
		get count() {
			return totalDepth();
		},
	};
}

/**
 * 全站统一抽象语义模态栈协调器（闭合 K10 + D-2，零 DOM ID 耦合）：
 * - 统一纳管 nav-drawer / site-overlay / workspace-modal 三层语义角色与旧 setSiteChromeInert 计数；
 * - 按有序栈追踪所有活跃模态实例并回调宿主同步背景/跨层 inert，保证唯一真源与构造级防反锁；
 * - 支持按断连节点或自定义谓词精准回收孤儿句柄，避免切页无差别误清外部活跃模态。
 */
export function createModalLayerCoordinator(
	onChange: (stack: readonly ModalStackEntry[], legacyDepth: number) => void,
): ModalLayerCoordinator {
	let legacyDepth = 0;
	let nextHandleId = 0;
	const stack: ModalStackEntry[] = [];

	const notify = () => {
		onChange([...stack], legacyDepth);
	};

	const findIndexById = (id: number): number =>
		stack.findIndex((entry) => entry.id === id);

	return {
		acquireHandle(
			owner = "site-modal",
			role: ModalLayerRole = "site-overlay",
			panelEl: HTMLElement | null = null,
		): ModalLayerHandle {
			const id = ++nextHandleId;
			stack.push({ id, owner, role, panelEl });
			notify();
			let released = false;
			return {
				id,
				owner,
				role,
				panelEl,
				get active() {
					return !released && findIndexById(id) >= 0;
				},
				release() {
					if (released) return false;
					released = true;
					const idx = findIndexById(id);
					if (idx < 0) return false;
					stack.splice(idx, 1);
					notify();
					return true;
				},
			};
		},
		acquireLegacyDepth() {
			legacyDepth += 1;
			notify();
		},
		releaseLegacyDepth() {
			if (legacyDepth <= 0) return;
			legacyDepth -= 1;
			notify();
		},
		isTopHandle(id: number): boolean {
			const top = stack.at(-1);
			return Boolean(top && top.id === id);
		},
		getTopEntry(): ModalStackEntry | null {
			return stack.at(-1) ?? null;
		},
		getStack(): readonly ModalStackEntry[] {
			return [...stack];
		},
		reclaimDisconnectedHandles(
			predicate?: (entry: ModalStackEntry) => boolean,
		): number {
			let removed = 0;
			for (let i = stack.length - 1; i >= 0; i--) {
				const entry = stack[i];
				const shouldRemove = predicate
					? predicate(entry)
					: Boolean(entry.panelEl && !entry.panelEl.isConnected);
				if (shouldRemove) {
					stack.splice(i, 1);
					removed += 1;
				}
			}
			if (removed > 0) {
				notify();
			}
			return removed;
		},
		reset() {
			if (stack.length > 0 || legacyDepth > 0) {
				stack.length = 0;
				legacyDepth = 0;
				notify();
			}
		},
		get count() {
			return stack.length + legacyDepth;
		},
	};
}

/** 创建独立句柄化文档滚动锁协调器（多层抽屉/搜索/模态互不误解，支持按断连节点回收孤儿句柄） */
export function createScrollLockCoordinator(
	applyLocked: (locked: boolean) => void,
): ScrollLockCoordinator {
	let nextHandleId = 0;
	const activeHandles = new Map<number, ScrollLockHandleInfo>();

	return {
		acquireHandle(
			owner = "anonymous",
			panelEl: HTMLElement | null = null,
		): OverlayLockHandle {
			const id = ++nextHandleId;
			const prev = activeHandles.size;
			activeHandles.set(id, { id, owner, panelEl });
			if (prev === 0) applyLocked(true);
			let released = false;
			return {
				id,
				owner,
				get active() {
					return !released && activeHandles.has(id);
				},
				release() {
					if (released) return false;
					released = true;
					if (!activeHandles.delete(id)) return false;
					if (activeHandles.size === 0) applyLocked(false);
					return true;
				},
			};
		},
		reclaimDisconnectedHandles(
			predicate?: (info: ScrollLockHandleInfo) => boolean,
		): number {
			const prev = activeHandles.size;
			let removed = 0;
			for (const [id, info] of Array.from(activeHandles.entries())) {
				const shouldRemove = predicate
					? predicate(info)
					: Boolean(info.panelEl && !info.panelEl.isConnected);
				if (shouldRemove) {
					activeHandles.delete(id);
					removed += 1;
				}
			}
			if (prev > 0 && activeHandles.size === 0) {
				applyLocked(false);
			}
			return removed;
		},
		reset() {
			if (activeHandles.size > 0) {
				activeHandles.clear();
				applyLocked(false);
			}
		},
		get count() {
			return activeHandles.size;
		},
	};
}

export type HostBlockingModalDetector = (doc: Document) => boolean;

interface HostBlockingModalDetectorEntry {
	readonly detector: HostBlockingModalDetector;
}

const GLOBAL_HOST_BLOCKING_MODAL_DETECTOR_KEY = Symbol.for(
	"lengxi.hostBlockingModalDetector.v1",
);
let localHostBlockingModalDetectorEntry: HostBlockingModalDetectorEntry | null =
	null;

function getHostBlockingModalDetector(): HostBlockingModalDetector | null {
	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			| HostBlockingModalDetectorEntry
			| HostBlockingModalDetector
			| null
			| undefined
		>;
		const slot = g[GLOBAL_HOST_BLOCKING_MODAL_DETECTOR_KEY];
		if (!slot) return null;
		return typeof slot === "function" ? slot : slot.detector;
	}
	return localHostBlockingModalDetectorEntry?.detector ?? null;
}

/**
 * 由站点宿主注册具体业务模态（如聊天室弹窗、灯箱）的阻塞探测器（闭合 R05 2C / E-7 + R-C05-B2C P2-1）：
 * - 纯核心 `src/core/overlayCoordinator.ts` 零硬编码 `#chat-modal-layer` 等具体 DOM 选择器；
 * - 浏览器态挂载于全局符号单例，每次注册分配独立 entry 令牌且注销闭包严格一次性幂等，
 *   即便以相同函数引用重复/重叠注册，旧注销闭包也绝不误删后注册的活跃探测器。
 */
export function registerHostBlockingModalDetector(
	detector: HostBlockingModalDetector | null,
): () => void {
	const entry: HostBlockingModalDetectorEntry | null = detector
		? { detector }
		: null;
	let cleaned = false;

	if (isRealBrowserRuntime()) {
		const g = globalThis as unknown as Record<
			symbol,
			| HostBlockingModalDetectorEntry
			| HostBlockingModalDetector
			| null
			| undefined
		>;
		g[GLOBAL_HOST_BLOCKING_MODAL_DETECTOR_KEY] = entry;
		return () => {
			if (cleaned) return;
			cleaned = true;
			if (entry && g[GLOBAL_HOST_BLOCKING_MODAL_DETECTOR_KEY] === entry) {
				g[GLOBAL_HOST_BLOCKING_MODAL_DETECTOR_KEY] = null;
			}
		};
	}
	localHostBlockingModalDetectorEntry = entry;
	return () => {
		if (cleaned) return;
		cleaned = true;
		if (entry && localHostBlockingModalDetectorEntry === entry) {
			localHostBlockingModalDetectorEntry = null;
		}
	};
}

/**
 * 判断当前文档是否存在高于常规快捷键/底层浮层的活跃模态框（宿主已注册业务模态 + Web 原生 dialog:modal）。
 * 供宿主 `Ctrl+K` 与 `immersive-reading` `Escape` 统一守卫，避免穿透拦截或误关下层模态（含 R-C05-B2C P1-1 异常隔离）。
 */
export function hasActiveBlockingModal(rootDoc?: Document | null): boolean {
	const doc =
		rootDoc ?? (typeof document !== "undefined" ? document : undefined);
	if (!doc) return false;
	const hostDetector = getHostBlockingModalDetector();
	if (hostDetector) {
		try {
			if (hostDetector(doc)) {
				return true;
			}
		} catch {
			// 宿主探测器异常不得中断调用方或跳过原生 dialog:modal 检测
		}
	}
	try {
		if (doc.querySelector("dialog:modal")) {
			return true;
		}
	} catch {
		// 旧浏览器或无 :modal 支持的测试环境回退检查 dialog[open]
		try {
			if (doc.querySelector("dialog[open]")) {
				return true;
			}
		} catch {
			return false;
		}
	}
	return false;
}
