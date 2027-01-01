export interface OverlayLockHandle {
	readonly id: number;
	readonly owner: string;
	readonly active: boolean;
	release: () => boolean;
}

export interface InertRefCounter {
	acquire: () => void;
	release: () => void;
	acquireHandle: (owner?: string) => OverlayLockHandle;
	reset: () => void;
	readonly count: number;
}

export interface ScrollLockCoordinator {
	acquireHandle: (owner?: string) => OverlayLockHandle;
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

/** 创建独立句柄化文档滚动锁协调器（多层抽屉/搜索/模态互不误解） */
export function createScrollLockCoordinator(
	applyLocked: (locked: boolean) => void,
): ScrollLockCoordinator {
	let nextHandleId = 0;
	const activeHandles = new Set<number>();

	return {
		acquireHandle(owner = "anonymous"): OverlayLockHandle {
			const id = ++nextHandleId;
			const prev = activeHandles.size;
			activeHandles.add(id);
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

/**
 * 判断当前文档是否存在高于常规快捷键/底层浮层的活跃模态框（ChatModal / 原生 dialog:modal / Fancybox）。
 * 供宿主 `Ctrl+K` 与 `immersive-reading` `Escape` 统一守卫，避免穿透拦截或误关下层模态。
 */
export function hasActiveBlockingModal(rootDoc?: Document | null): boolean {
	const doc =
		rootDoc ?? (typeof document !== "undefined" ? document : undefined);
	if (!doc) return false;
	if (
		doc.querySelector(
			'#chat-modal-layer [role="dialog"], [data-chat-modal-open="true"], [data-chat-modal-active="true"], .fancybox__container',
		)
	) {
		return true;
	}
	try {
		if (doc.querySelector("dialog:modal")) {
			return true;
		}
	} catch {
		// 旧浏览器或无 :modal 支持的测试环境回退检查 dialog[open]
		if (doc.querySelector("dialog[open]")) {
			return true;
		}
	}
	return false;
}
