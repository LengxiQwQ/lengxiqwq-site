import {
	SITE_THEME_CHANGE_EVENT,
	SITE_THEME_ROUTE_SYNC_EVENT,
} from "@/themes/registry";

export const DEFAULT_NAV_HEIGHT = 66;
export const TOP_STICKY_GAP = 18;
export const BOTTOM_STICKY_GAP = 20;

/**
 * 纯函数单一事实源：计算侧栏在给定高度与视口下的 `position: sticky` top 像素值。
 * 同时供 stickyBottomRail Action 与 Swup 切页滚顶距离估算模块共享，保证 0px 偏差。
 * 严格区分 `navH === 0`（无顶栏/隐藏顶栏，直接按 0 参与计算）与未知高度（null/undefined/NaN/负数回退 DEFAULT_NAV_HEIGHT）。
 */
export function computeStickyRailTop(
	railH: number,
	navH: number | null | undefined,
	vh: number,
): number {
	const safeNavH =
		typeof navH === "number" && Number.isFinite(navH) && navH >= 0
			? navH
			: DEFAULT_NAV_HEIGHT;
	if (railH + safeNavH + TOP_STICKY_GAP + BOTTOM_STICKY_GAP <= vh) {
		return Math.round(safeNavH + TOP_STICKY_GAP);
	}
	return Math.round(vh - railH - BOTTOM_STICKY_GAP);
}

/**
 * 解析顶栏实际占位高度，严格区分“无顶栏或顶栏已隐藏（返回 0）”与“顶栏可见但首帧尚未布局（回退 DEFAULT_NAV_HEIGHT）”。
 */
export function resolveMeasuredNavHeight(
	navEl: HTMLElement | null,
	rootEl?: HTMLElement | null,
): number {
	if (rootEl?.getAttribute("data-region-topbar") === "off" || !navEl) {
		return 0;
	}
	if (typeof getComputedStyle === "function") {
		try {
			if (getComputedStyle(navEl).display === "none") {
				return 0;
			}
		} catch {
			// ignore non-standard or detached stubs in unit tests
		}
	}
	const rectHeight = navEl.getBoundingClientRect?.().height ?? 0;
	const measured = rectHeight > 0 ? rectHeight : navEl.offsetHeight;
	if (
		typeof measured === "number" &&
		Number.isFinite(measured) &&
		measured > 0
	) {
		return measured;
	}
	return DEFAULT_NAV_HEIGHT;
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
		const navH = resolveMeasuredNavHeight(navEl, document.documentElement);
		const stickyTopPx = computeStickyRailTop(railH, navH, vh);
		const nextTop = `${stickyTopPx}px`;
		if (
			nextTop !== lastAppliedTop ||
			node.style.getPropertyValue("--mj-rail-sticky-top") !== nextTop
		) {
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
			"data-region-topbar",
			"data-mj-tablet-rail",
		],
	});

	measureAndApply();
	void document.fonts?.ready?.then(scheduleMeasure);
	window.addEventListener("resize", scheduleMeasure, { passive: true });
	window.addEventListener(SITE_THEME_CHANGE_EVENT, scheduleMeasure);
	window.addEventListener(SITE_THEME_ROUTE_SYNC_EVENT, scheduleMeasure);
	document.addEventListener("swup:content:replace", scheduleMeasure);

	return {
		destroy: (): void => {
			ro?.disconnect();
			mo?.disconnect();
			window.removeEventListener("resize", scheduleMeasure);
			window.removeEventListener(SITE_THEME_CHANGE_EVENT, scheduleMeasure);
			window.removeEventListener(SITE_THEME_ROUTE_SYNC_EVENT, scheduleMeasure);
			document.removeEventListener("swup:content:replace", scheduleMeasure);
			if (rafId !== 0) {
				window.cancelAnimationFrame(rafId);
				rafId = 0;
			}
			node.style.removeProperty("--mj-rail-sticky-top");
		},
	};
}
