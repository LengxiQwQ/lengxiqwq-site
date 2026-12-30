const DEFAULT_NAV_HEIGHT = 66;
const TOP_STICKY_GAP = 18;
const BOTTOM_STICKY_GAP = 20;

/**
 * 原生 GPU 合成线程底部自适应吸附侧栏 Action（120fps 零滚动监听、零抖动）：
 * - 侧栏高度 <= 可视区可用高度：按常规吸顶（`navH + 18px`）悬停；
 * - 侧栏高度 > 可视区可用高度：计算负向 `--mj-rail-sticky-top = vh - railH - 20px`，
 *   侧栏先随页面自然上滚展示全貌，当底边触达视口底部 20px 处自动由浏览器原生 `position: sticky` 锁定底边；
 *   待中间正文与长评论区滚完、`#main-grid` 底边与页脚升起时，双侧栏随网格轨道底边严丝合缝同步上滚退场。
 */
export function stickyBottomRail(node: HTMLElement): { destroy: () => void } {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return {
			destroy: (): void => {},
		};
	}

	let rafId = 0;
	let lastAppliedTop = "";

	const measureAndApply = (): void => {
		rafId = 0;
		const vh = window.innerHeight;
		const railH = node.offsetHeight;
		if (vh <= 0 || railH <= 0) {
			return;
		}
		const navEl = document.getElementById("theme-chrome-top");
		const navH = navEl?.offsetHeight || DEFAULT_NAV_HEIGHT;
		const stickyTopPx =
			railH + navH + TOP_STICKY_GAP + BOTTOM_STICKY_GAP <= vh
				? Math.round(navH + TOP_STICKY_GAP)
				: Math.round(vh - railH - BOTTOM_STICKY_GAP);
		const nextTop = `${stickyTopPx}px`;
		if (nextTop !== lastAppliedTop) {
			lastAppliedTop = nextTop;
			node.style.setProperty("--mj-rail-sticky-top", nextTop);
		}
	};

	const scheduleMeasure = (): void => {
		if (rafId !== 0) return;
		rafId = window.requestAnimationFrame(measureAndApply);
	};

	const ro =
		typeof ResizeObserver !== "undefined"
			? new ResizeObserver(scheduleMeasure)
			: null;
	ro?.observe(node);
	const navEl = document.getElementById("theme-chrome-top");
	if (navEl) {
		ro?.observe(navEl);
	}

	measureAndApply();
	window.addEventListener("resize", scheduleMeasure, { passive: true });

	return {
		destroy: (): void => {
			ro?.disconnect();
			window.removeEventListener("resize", scheduleMeasure);
			if (rafId !== 0) {
				window.cancelAnimationFrame(rafId);
				rafId = 0;
			}
			node.style.removeProperty("--mj-rail-sticky-top");
		},
	};
}
