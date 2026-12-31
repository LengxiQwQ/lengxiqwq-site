export interface InertRefCounter {
	acquire: () => void;
	release: () => void;
	reset: () => void;
	readonly count: number;
}

/** 创建引用计数 inert 控制器（支持多层嵌套弹窗，最后一个关闭时才解冻背景） */
export function createInertRefCounter(
	applyInert: (inert: boolean) => void,
): InertRefCounter {
	let depth = 0;
	return {
		acquire() {
			depth += 1;
			if (depth === 1) applyInert(true);
		},
		release() {
			if (depth <= 0) return;
			depth -= 1;
			if (depth === 0) applyInert(false);
		},
		reset() {
			if (depth > 0) {
				depth = 0;
				applyInert(false);
			}
		},
		get count() {
			return depth;
		},
	};
}
