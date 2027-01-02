import {
	SITE_THEME_CHANGE_EVENT,
	SITE_THEME_ROUTE_SYNC_EVENT,
} from "@/themes/registry";

export type TabletRailMode = "bottom" | "stack-left";

export const TABLET_RAIL_ATTR = "data-mj-tablet-rail";
const TABLET_MIN_QUERY = "(min-width: 960px)";
const TABLET_MAX_EXCLUDE_QUERY = "(min-width: 1200px)";

/** 切入 stack-left 需正文至少高出双侧栏合并高度的余量（确保正文底边绝不出现大片空白） */
const ENTER_STACK_MARGIN_PX = 80;
/** 退回 bottom 的滞回缓冲（形成 200px 死区，避免图片加载或展开站点信息时在临界高度来回抖动） */
const EXIT_STACK_BUFFER_PX = 120;
/** 两列瀑布流态估算单列（270px）折行增高系数 */
const TWO_COL_TO_SINGLE_COL_FACTOR = 1.14;

export interface TabletRailDecisionInput {
	isTabletViewport: boolean;
	isMacaronThreeCol: boolean;
	mainHeight: number;
	leftRailHeight: number;
	estimatedRightSingleColHeight: number;
	gridGapPx: number;
	currentMode: TabletRailMode | null;
}

/**
 * 纯函数单一裁决器：根据版心实际高度与双侧栏单列总高度决定平板端侧栏布局。
 * - 非平板视口或非手账三栏页：返回 null（不干涉桌面三列与手机单列）；
 * - 短内容页（如首页、关于页等）：返回 "bottom"，右栏双列铺于底部消除正文下方空白；
 * - 长内容页（如长文章详情页）：返回 "stack-left"，左右双侧栏合并堆叠于左侧、正文独享右侧宽列。
 */
export function resolveTabletRailMode(
	input: TabletRailDecisionInput,
): TabletRailMode | null {
	if (!input.isTabletViewport || !input.isMacaronThreeCol) {
		return null;
	}
	if (
		!Number.isFinite(input.mainHeight) ||
		!Number.isFinite(input.leftRailHeight) ||
		!Number.isFinite(input.estimatedRightSingleColHeight) ||
		input.mainHeight <= 0 ||
		input.leftRailHeight <= 0 ||
		input.estimatedRightSingleColHeight <= 0
	) {
		return "bottom";
	}

	const gap =
		Number.isFinite(input.gridGapPx) && input.gridGapPx > 0
			? input.gridGapPx
			: 20;
	const combinedRailHeight =
		input.leftRailHeight + gap + input.estimatedRightSingleColHeight;

	if (input.currentMode === "stack-left") {
		return input.mainHeight < combinedRailHeight - EXIT_STACK_BUFFER_PX
			? "bottom"
			: "stack-left";
	}

	return input.mainHeight >= combinedRailHeight + ENTER_STACK_MARGIN_PX
		? "stack-left"
		: "bottom";
}

function measureVisibleChildrenHeight(
	container: HTMLElement,
	gapPx: number,
): number {
	let total = 0;
	let count = 0;
	for (const child of Array.from(container.children)) {
		if (!(child instanceof HTMLElement)) continue;
		const h = child.getBoundingClientRect().height || child.offsetHeight;
		if (h <= 0) continue;
		total += h;
		count += 1;
	}
	if (count > 1) {
		total += (count - 1) * gapPx;
	}
	return Math.round(total);
}

/**
 * 挂载平板端自适应双侧栏观察器（由 MacaronRightRail 持有寿命）：
 * - 监听正文区（#content-column）、左栏（.mj-left-rail）、右栏（.mj-right-rail）高度变化；
 * - 在 `960px <= width < 1200px` 区间内自动切换 `html[data-mj-tablet-rail="bottom" | "stack-left"]`；
 * - 离页或卸载时自动清理属性与全部观察器。
 */
export function mountTabletAdaptiveRail(
	rightRailNode: HTMLElement,
): () => void {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return () => {};
	}

	const root = document.documentElement;
	const minMq = window.matchMedia(TABLET_MIN_QUERY);
	const maxExcludeMq = window.matchMedia(TABLET_MAX_EXCLUDE_QUERY);
	let rafId = 0;
	let cachedStackRightH: number | null = null;
	let cachedTwoColSum: number | null = null;
	let currentMode: TabletRailMode | null = null;
	let observedMain: HTMLElement | null = null;
	let observedLeft: HTMLElement | null = null;

	const isTabletViewport = (): boolean =>
		minMq.matches && !maxExcludeMq.matches;

	const applyMode = (next: TabletRailMode | null) => {
		currentMode = next;
		if (next === null) {
			if (root.hasAttribute(TABLET_RAIL_ATTR)) {
				root.removeAttribute(TABLET_RAIL_ATTR);
			}
			return;
		}
		if (root.getAttribute(TABLET_RAIL_ATTR) !== next) {
			root.setAttribute(TABLET_RAIL_ATTR, next);
		}
	};

	const isMacaronThreeColActive = (): boolean =>
		root.getAttribute("data-theme-family") === "macaron" &&
		root.getAttribute("data-home-theme-active") === "true" &&
		root.getAttribute("data-theme-chrome") === "persistent" &&
		root.getAttribute("data-theme-layout") === "three-col";

	const ro =
		typeof ResizeObserver !== "undefined"
			? new ResizeObserver(() => {
					scheduleEvaluate();
				})
			: null;

	const syncObservedElements = () => {
		if (!ro) return;
		const nextMain = document.getElementById("content-column");
		const nextLeft = document.querySelector<HTMLElement>(
			"#theme-rail-left .mj-left-rail",
		);
		if (observedMain !== nextMain) {
			if (observedMain) ro.unobserve(observedMain);
			if (nextMain) ro.observe(nextMain);
			observedMain = nextMain;
		}
		if (observedLeft !== nextLeft) {
			if (observedLeft) ro.unobserve(observedLeft);
			if (nextLeft) ro.observe(nextLeft);
			observedLeft = nextLeft;
		}
	};

	const evaluate = () => {
		rafId = 0;
		const isTablet = isTabletViewport();
		const isThreeCol = isMacaronThreeColActive();
		if (!isTablet || !isThreeCol) {
			applyMode(null);
			return;
		}

		// 确保晚于右栏挂载的左栏或新替换容器始终纳入 ResizeObserver 监听
		syncObservedElements();

		const mainEl = document.getElementById("content-column");
		const leftRailEl = document.querySelector<HTMLElement>(
			"#theme-rail-left .mj-left-rail",
		);
		if (!mainEl || !leftRailEl) {
			applyMode("bottom");
			return;
		}

		const mainHeight = Math.round(
			mainEl.getBoundingClientRect().height || mainEl.offsetHeight,
		);
		const leftRailHeight = Math.round(
			leftRailEl.getBoundingClientRect().height || leftRailEl.offsetHeight,
		);

		const rightStyle = getComputedStyle(rightRailNode);
		const rightGap = Number.parseFloat(rightStyle.rowGap || rightStyle.gap);
		const safeRightGap =
			Number.isFinite(rightGap) && rightGap > 0 ? rightGap : 22;
		const summedChildrenH = measureVisibleChildrenHeight(
			rightRailNode,
			safeRightGap,
		);

		let estimatedRightSingleColHeight: number;
		if (currentMode === "stack-left") {
			const exactStackH = Math.round(
				rightRailNode.getBoundingClientRect().height ||
					rightRailNode.offsetHeight ||
					summedChildrenH,
			);
			cachedStackRightH = exactStackH;
			estimatedRightSingleColHeight = exactStackH;
		} else {
			if (
				cachedStackRightH !== null &&
				cachedTwoColSum !== null &&
				summedChildrenH > 0
			) {
				// 按展开/收起后的子项总高差值双向修正单列缓存高度，既防临界抖动又允许收起回落
				const deltaSingle = Math.round(
					(summedChildrenH - cachedTwoColSum) * TWO_COL_TO_SINGLE_COL_FACTOR,
				);
				estimatedRightSingleColHeight = Math.max(
					summedChildrenH,
					cachedStackRightH + deltaSingle,
				);
			} else {
				estimatedRightSingleColHeight = Math.round(
					summedChildrenH * TWO_COL_TO_SINGLE_COL_FACTOR,
				);
			}
			if (summedChildrenH > 0) {
				cachedTwoColSum = summedChildrenH;
			}
		}

		const mainGrid = document.getElementById("main-grid");
		const gridGapRaw = mainGrid
			? Number.parseFloat(getComputedStyle(mainGrid).rowGap)
			: Number.NaN;
		const gridGapPx =
			Number.isFinite(gridGapRaw) && gridGapRaw > 0 ? gridGapRaw : 20;

		const nextMode = resolveTabletRailMode({
			isTabletViewport: isTablet,
			isMacaronThreeCol: isThreeCol,
			mainHeight,
			leftRailHeight,
			estimatedRightSingleColHeight,
			gridGapPx,
			currentMode,
		});
		applyMode(nextMode);
	};

	const scheduleEvaluate = () => {
		if (rafId !== 0) return;
		rafId = window.requestAnimationFrame(evaluate);
	};

	const evaluateImmediately = () => {
		if (rafId !== 0) {
			window.cancelAnimationFrame(rafId);
			rafId = 0;
		}
		evaluate();
	};

	ro?.observe(rightRailNode);
	syncObservedElements();

	const onRouteOrThemeChange = () => {
		cachedStackRightH = null;
		cachedTwoColSum = null;
		// 同步评估一次，保证 Swup runSwupPostSwapScroll 在同一调用栈读取到新页最终的 data-mj-tablet-rail
		evaluateImmediately();
		scheduleEvaluate();
	};

	const onMediaChange = () => {
		cachedStackRightH = null;
		cachedTwoColSum = null;
		evaluateImmediately();
	};

	const mo =
		typeof MutationObserver !== "undefined"
			? new MutationObserver(scheduleEvaluate)
			: null;
	mo?.observe(root, {
		attributes: true,
		attributeFilter: [
			"data-theme-family",
			"data-home-theme-active",
			"data-theme-chrome",
			"data-theme-layout",
		],
	});

	minMq.addEventListener("change", onMediaChange);
	maxExcludeMq.addEventListener("change", onMediaChange);
	window.addEventListener("resize", scheduleEvaluate, { passive: true });
	window.addEventListener(SITE_THEME_CHANGE_EVENT, onRouteOrThemeChange);
	window.addEventListener(SITE_THEME_ROUTE_SYNC_EVENT, onRouteOrThemeChange);
	document.addEventListener("swup:content:replace", onRouteOrThemeChange);

	evaluateImmediately();
	void document.fonts?.ready?.then(scheduleEvaluate);

	return () => {
		if (rafId !== 0) {
			window.cancelAnimationFrame(rafId);
			rafId = 0;
		}
		ro?.disconnect();
		mo?.disconnect();
		minMq.removeEventListener("change", onMediaChange);
		maxExcludeMq.removeEventListener("change", onMediaChange);
		window.removeEventListener("resize", scheduleEvaluate);
		window.removeEventListener(SITE_THEME_CHANGE_EVENT, onRouteOrThemeChange);
		window.removeEventListener(
			SITE_THEME_ROUTE_SYNC_EVENT,
			onRouteOrThemeChange,
		);
		document.removeEventListener("swup:content:replace", onRouteOrThemeChange);
		if (root.hasAttribute(TABLET_RAIL_ATTR)) {
			root.removeAttribute(TABLET_RAIL_ATTR);
		}
	};
}
