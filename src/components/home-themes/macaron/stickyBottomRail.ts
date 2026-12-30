import { HOME_THEME_CHANGE_EVENT } from "../registry";
import { HOME_THEME_ROUTE_SYNC_EVENT } from "../state";

export const DEFAULT_NAV_HEIGHT = 66;
export const TOP_STICKY_GAP = 18;
export const BOTTOM_STICKY_GAP = 20;

/**
 * 纯函数单一事实源：计算侧栏在给定高度与视口下的 `position: sticky` top 像素值。
 * 同时供 stickyBottomRail Action 与 Swup 切页滚顶距离估算模块共享，保证 0px 偏差。
 */
export function computeStickyRailTop(
	railH: number,
	navH: number,
	vh: number,
): number {
	const safeNavH = navH > 0 ? navH : DEFAULT_NAV_HEIGHT;
	if (railH + safeNavH + TOP_STICKY_GAP + BOTTOM_STICKY_GAP <= vh) {
		return Math.round(safeNavH + TOP_STICKY_GAP);
	}
	return Math.round(vh - railH - BOTTOM_STICKY_GAP);
}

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
		const railRect = node.getBoundingClientRect();
		const railH = railRect.height || node.offsetHeight;
		if (vh <= 0 || railH <= 0) {
			return;
		}
		const navEl = document.getElementById("theme-chrome-top");
		const navRect = navEl?.getBoundingClientRect();
		const navH = navRect?.height || navEl?.offsetHeight || DEFAULT_NAV_HEIGHT;
		const stickyTopPx = computeStickyRailTop(railH, navH, vh);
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
	if (ro) {
		try {
			ro.observe(node, { box: "border-box" });
		} catch {
			ro.observe(node);
		}
		const navEl = document.getElementById("theme-chrome-top");
		if (navEl) {
			try {
				ro.observe(navEl, { box: "border-box" });
			} catch {
				ro.observe(navEl);
			}
		}
	}

	const mo =
		typeof MutationObserver !== "undefined"
			? new MutationObserver(scheduleMeasure)
			: null;
	mo?.observe(document.documentElement, {
		attributes: true,
		attributeFilter: [
			"data-theme-layout",
			"data-theme-skin",
			"data-home-theme-active",
		],
	});

	measureAndApply();
	void document.fonts?.ready?.then(scheduleMeasure);
	window.addEventListener("resize", scheduleMeasure, { passive: true });
	window.addEventListener(HOME_THEME_CHANGE_EVENT, scheduleMeasure);
	window.addEventListener(HOME_THEME_ROUTE_SYNC_EVENT, scheduleMeasure);
	document.addEventListener("swup:content:replace", scheduleMeasure);

	return {
		destroy: (): void => {
			ro?.disconnect();
			mo?.disconnect();
			window.removeEventListener("resize", scheduleMeasure);
			window.removeEventListener(HOME_THEME_CHANGE_EVENT, scheduleMeasure);
			window.removeEventListener(HOME_THEME_ROUTE_SYNC_EVENT, scheduleMeasure);
			document.removeEventListener("swup:content:replace", scheduleMeasure);
			if (rafId !== 0) {
				window.cancelAnimationFrame(rafId);
				rafId = 0;
			}
			node.style.removeProperty("--mj-rail-sticky-top");
		},
	};
}
