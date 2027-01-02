import {
	computeStickyRailTop,
	resolveMeasuredNavHeight,
} from "@/components/home-themes/macaron/stickyBottomRail";

export interface SwupPreSwapScrollSnapshot {
	oldY: number;
	oldGridTop: number;
	oldHeroHeight: number;
	oldHeroBottom: number;
	oldBgTop: number;
	wasCustomActive: boolean;
	wasChatPage: boolean;
	wasLayout: string;
	wasHeroOn: boolean;
	wasHome: boolean;
}

const MIN_ANIMATED_SCROLL_PX = 48;
const MIN_HERO_FLIP_DELTA_PX = 16;
const HERO_FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
export const HERO_FLIP_SETTLED_EVENT = "mj:hero-flip-settled";
const SCROLL_KEYS = new Set([
	"ArrowUp",
	"ArrowDown",
	"PageUp",
	"PageDown",
	"Home",
	"End",
	" ",
]);

let navScrollToken = 0;
let navScrollRaf = 0;
let navScrollCleanup: (() => void) | null = null;
let savedInlineScrollBehavior: string | null = null;
let heroFlipToken = 0;
let heroFlipCleanup: (() => void) | null = null;

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function getMainGridDocTop(): number {
	const grid = document.getElementById("main-grid");
	if (!grid) return Number.NaN;
	const rect = grid.getBoundingClientRect();
	if (rect.width <= 0 && rect.height <= 0) return Number.NaN;
	return rect.top + window.scrollY;
}

function easeOutQuart(t: number): number {
	const inv = 1 - t;
	return 1 - inv * inv * inv * inv;
}

function computeScrollDuration(distancePx: number): number {
	return Math.min(
		580,
		Math.max(300, Math.round(250 + Math.sqrt(distancePx) * 8.5)),
	);
}

/** 立即中止正在进行的 Hero 高度 FLIP 过渡并恢复全部临时样式 */
export function cancelHeroFlipTransition(): void {
	heroFlipToken += 1;
	if (heroFlipCleanup) {
		const cleanup = heroFlipCleanup;
		heroFlipCleanup = null;
		cleanup();
	}
}

/** 立即中止任何正在进行的 Swup 切页滚顶或 Hero FLIP 动画，归还滚动控制权给用户 */
export function cancelSwupNavScroll(): void {
	cancelHeroFlipTransition();
	navScrollToken += 1;
	if (navScrollRaf) {
		cancelAnimationFrame(navScrollRaf);
		navScrollRaf = 0;
	}
	if (navScrollCleanup) {
		navScrollCleanup();
		navScrollCleanup = null;
	}
	if (typeof document !== "undefined") {
		document.documentElement.classList.remove("is-nav-scrolling");
	}
	if (savedInlineScrollBehavior !== null && typeof document !== "undefined") {
		document.documentElement.style.scrollBehavior = savedInlineScrollBehavior;
		savedInlineScrollBehavior = null;
	}
}

/** 统一全站中心区 GPU 进场过渡（新页从下方柔和上移淡入，所有主题 100% 共享） */
export function playCenterContentEnterAnimation(): void {
	if (typeof document === "undefined" || prefersReducedMotion()) return;
	if (document.documentElement.hasAttribute("data-chat-page")) return;
	const wrapper = document.getElementById("content-wrapper");
	if (!wrapper || typeof wrapper.animate !== "function") return;
	wrapper.getAnimations().forEach((anim) => {
		anim.cancel();
	});
	wrapper.animate(
		[
			{ opacity: 0, transform: "translate3d(0, 20px, 0)" },
			{ opacity: 1, transform: "translate3d(0, 0, 0)" },
		],
		{
			duration: 240,
			easing: "cubic-bezier(0.22, 1, 0.36, 1)",
			fill: "none",
		},
	);
}

/** 统一全站中心区 GPU 离场过渡（旧页整体柔和下移淡出，所有主题 100% 共享） */
export function playCenterContentLeaveAnimation(): void {
	if (typeof document === "undefined" || prefersReducedMotion()) return;
	if (document.documentElement.hasAttribute("data-chat-page")) return;
	const wrapper = document.getElementById("content-wrapper");
	if (!wrapper || typeof wrapper.animate !== "function") return;
	wrapper.animate(
		[
			{ opacity: 1, transform: "translate3d(0, 0, 0)" },
			{ opacity: 0.15, transform: "translate3d(0, 18px, 0)" },
		],
		{
			duration: 130,
			easing: "cubic-bezier(0.55, 0.055, 0.675, 0.19)",
			fill: "forwards",
		},
	);
}

/** 中止或失败留在旧页时，取消 fill:"forwards" 离场动画恢复旧页完全可见与可交互 */
export function cancelCenterContentLeaveAnimation(): void {
	if (typeof document === "undefined") return;
	const wrapper = document.getElementById("content-wrapper");
	if (!wrapper || typeof wrapper.getAnimations !== "function") return;
	for (const anim of wrapper.getAnimations()) {
		anim.cancel();
	}
}

/** 在 Swup 替换 #swup-container 之前采样旧页滚动位置、Hero 几何与三栏网格文档纵坐标 */
export function captureSwupPreSwapSnapshot(): SwupPreSwapScrollSnapshot {
	cancelSwupNavScroll();
	const root = document.documentElement;
	const heroTop = document.getElementById("theme-hero-top");
	const heroSection =
		heroTop?.querySelector<HTMLElement>(".mj-grand-hero") ?? null;
	const heroBg =
		heroSection?.querySelector<HTMLElement>(".mj-hero-bg-layer") ?? null;
	const heroRect =
		heroSection?.getBoundingClientRect() ??
		heroTop?.getBoundingClientRect() ??
		null;
	const bgRect = heroBg?.getBoundingClientRect() ?? null;
	return {
		oldY: window.scrollY,
		oldGridTop: getMainGridDocTop(),
		oldHeroHeight: heroRect ? Math.round(heroRect.height) : 0,
		oldHeroBottom: heroRect ? Math.round(heroRect.bottom) : 0,
		oldBgTop: bgRect ? bgRect.top : Number.NaN,
		wasCustomActive: root.hasAttribute("data-home-theme-active"),
		wasChatPage: root.hasAttribute("data-chat-page"),
		wasLayout: root.getAttribute("data-theme-layout") || "",
		wasHeroOn: root.getAttribute("data-region-hero") === "on",
		wasHome: root.getAttribute("data-mj-is-home") === "true",
	};
}

function computeHeroFlipDuration(absDeltaPx: number): number {
	return Math.min(
		480,
		Math.max(320, Math.round(280 + Math.sqrt(absDeltaPx) * 8)),
	);
}

/**
 * 纯 GPU 合成层 Hero 高度 FLIP 过渡（首页全屏 ⇄ 非首页半屏微缩 Hero）：
 * - 通过 clip-path + translate3d 同步驱动 Hero 裁剪边、壁纸视差位、顶栏与主体工作区，
 *   0 逐帧重排、0 壁纸缩放跳变、0 缝隙；
 * - 任一用户滚动意图、新切页或换肤均立即安全中止并归位。
 */
function playHeroHeightFlipTransition(opts: {
	oldHeroBottom: number;
	oldBgTop: number;
}): boolean {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return false;
	}
	const heroTop = document.getElementById("theme-hero-top");
	const heroSection =
		heroTop?.querySelector<HTMLElement>(".mj-grand-hero") ?? null;
	const heroBg =
		heroSection?.querySelector<HTMLElement>(".mj-hero-bg-layer") ?? null;
	const navTop = document.getElementById("theme-chrome-top");
	const panelInner = document.getElementById("content-panel-inner");

	if (
		!heroTop ||
		!heroSection ||
		!navTop ||
		!panelInner ||
		typeof heroSection.animate !== "function"
	) {
		return false;
	}

	const finalHeroH = Math.round(heroSection.getBoundingClientRect().height);
	if (finalHeroH <= 0) return false;

	const startVisibleH = Math.max(0, Math.round(opts.oldHeroBottom));
	const delta = startVisibleH - finalHeroH;
	if (Math.abs(delta) <= MIN_HERO_FLIP_DELTA_PX) {
		return false;
	}

	const finalBgTop = heroBg ? heroBg.getBoundingClientRect().top : Number.NaN;
	const token = ++heroFlipToken;
	const duration = computeHeroFlipDuration(Math.abs(delta));
	const isShrinking = delta > 0;

	const prevHeroTopHeight = heroTop.style.height;
	const prevHeroTopOverflow = heroTop.style.overflow;
	const prevHeroHeight = heroSection.style.height;
	const prevHeroMinHeight = heroSection.style.minHeight;
	const prevHeroMaxHeight = heroSection.style.maxHeight;

	if (isShrinking) {
		heroTop.style.height = `${finalHeroH}px`;
		heroTop.style.overflow = "visible";
		heroSection.style.height = `${startVisibleH}px`;
		heroSection.style.minHeight = "0";
		heroSection.style.maxHeight = "none";
	}

	const tempBgTop = heroBg ? heroBg.getBoundingClientRect().top : Number.NaN;
	const clipFrom = isShrinking
		? "inset(0 0 0px 0)"
		: `inset(0 0 ${-delta}px 0)`;
	const clipTo = isShrinking ? `inset(0 0 ${delta}px 0)` : "inset(0 0 0px 0)";

	const rootEl = document.documentElement;
	rootEl.classList.add("is-hero-flipping");

	const animations: Animation[] = [];
	const timing: KeyframeAnimationOptions = {
		duration,
		easing: HERO_FLIP_EASING,
		fill: "both",
	};

	animations.push(
		heroSection.animate([{ clipPath: clipFrom }, { clipPath: clipTo }], timing),
	);

	if (
		heroBg &&
		Number.isFinite(opts.oldBgTop) &&
		Number.isFinite(finalBgTop) &&
		Number.isFinite(tempBgTop)
	) {
		const fromBgDelta = Math.round(opts.oldBgTop - tempBgTop);
		const toBgDelta = Math.round(finalBgTop - tempBgTop);
		animations.push(
			heroBg.animate(
				[
					{
						transform: `translate3d(0, calc(-50% + ${fromBgDelta}px), 0) scale(1.03)`,
					},
					{
						transform: `translate3d(0, calc(-50% + ${toBgDelta}px), 0) scale(1.03)`,
					},
				],
				timing,
			),
		);
	}

	animations.push(
		navTop.animate(
			[
				{ transform: `translate3d(0, ${delta}px, 0)` },
				{ transform: "translate3d(0, 0px, 0)" },
			],
			timing,
		),
	);
	animations.push(
		panelInner.animate(
			[
				{ transform: `translate3d(0, ${delta}px, 0)` },
				{ transform: "translate3d(0, 0px, 0)" },
			],
			timing,
		),
	);

	let settled = false;
	let finishTimer: number | null = null;
	const onInterrupt = () => {
		if (token !== heroFlipToken) return;
		cancelHeroFlipTransition();
	};
	const onScrollInterrupt = () => {
		if (window.scrollY > 2) {
			onInterrupt();
		}
	};
	const onKeyInterrupt = (e: KeyboardEvent) => {
		if (SCROLL_KEYS.has(e.key)) {
			onInterrupt();
		}
	};

	const cleanup = () => {
		if (settled) return;
		settled = true;
		if (finishTimer !== null) {
			window.clearTimeout(finishTimer);
			finishTimer = null;
		}
		window.removeEventListener("wheel", onInterrupt);
		window.removeEventListener("touchmove", onInterrupt);
		window.removeEventListener("scroll", onScrollInterrupt);
		window.removeEventListener("keydown", onKeyInterrupt);
		window.removeEventListener("mj:cancel-hero-flip", onInterrupt);
		for (const anim of animations) {
			try {
				anim.cancel();
			} catch {
				// ignore already-finished animation
			}
		}
		if (isShrinking) {
			heroTop.style.height = prevHeroTopHeight;
			heroTop.style.overflow = prevHeroTopOverflow;
			heroSection.style.height = prevHeroHeight;
			heroSection.style.minHeight = prevHeroMinHeight;
			heroSection.style.maxHeight = prevHeroMaxHeight;
		}
		rootEl.classList.remove("is-hero-flipping");
		window.dispatchEvent(new CustomEvent(HERO_FLIP_SETTLED_EVENT));
	};

	heroFlipCleanup = cleanup;
	window.addEventListener("wheel", onInterrupt, { passive: true });
	window.addEventListener("touchmove", onInterrupt, { passive: true });
	window.addEventListener("scroll", onScrollInterrupt, { passive: true });
	window.addEventListener("keydown", onKeyInterrupt, { passive: true });
	window.addEventListener("mj:cancel-hero-flip", onInterrupt);

	const primaryAnim = animations[0];
	finishTimer = window.setTimeout(() => {
		finishTimer = null;
		if (token !== heroFlipToken) return;
		if (heroFlipCleanup === cleanup) {
			heroFlipCleanup = null;
		}
		cleanup();
	}, duration + 40);

	primaryAnim?.finished
		.then(() => {
			if (token !== heroFlipToken) return;
			if (heroFlipCleanup === cleanup) {
				heroFlipCleanup = null;
			}
			cleanup();
		})
		.catch(() => {
			// cancelled via cleanup()
		});

	return true;
}

/**
 * 计算让双侧栏恰好从「底边吸附」解吸并完整滚到顶部的视觉滚动距离上限：
 * - 任一可见 sticky 侧栏的精确解吸点为 `newGridTop - stickyTop`；
 * - 从此位置起平滑滚向 `0` 时，侧栏在首帧即处于与极长页底部完全一致的像素位置（0px 跳变），
 *   随后双侧栏随页面一起自然滚到头并停靠顶部，绝不在万字长文上“嘎嘎”空滚好几秒；
 * - 无 sticky 侧栏（移动端 / single 布局）或超大屏双栏均矮于视口时，采用视口比例优雅上限。
 */
function computeSidebarVisualScrollCap(newGridTop: number, vh: number): number {
	const fallbackCap = Math.min(Math.round(vh * 0.85), 880);
	if (!Number.isFinite(newGridTop) || vh <= 0) {
		return fallbackCap;
	}

	const navEl = document.getElementById("theme-chrome-top");
	const navH = resolveMeasuredNavHeight(navEl, document.documentElement);

	const rails = document.querySelectorAll<HTMLElement>(
		"#theme-rail-left .mj-left-rail, #theme-rail-right .mj-right-rail",
	);

	let maxUnstickY = 0;
	let stickyCount = 0;

	for (const rail of rails) {
		const cs = getComputedStyle(rail);
		if (cs.display === "none" || cs.position !== "sticky") continue;
		const rect = rail.getBoundingClientRect();
		const railH = rect.height || rail.offsetHeight;
		if (railH <= 0) continue;

		stickyCount += 1;
		const stickyTop = computeStickyRailTop(railH, navH, vh);
		// 确保从 /chat/ 或 /404/ 切回三栏页时，绘制前即同步写好精确的 --mj-rail-sticky-top
		rail.style.setProperty("--mj-rail-sticky-top", `${stickyTop}px`);

		const unstickY = Math.max(0, Math.ceil(newGridTop - stickyTop));
		if (unstickY > maxUnstickY) {
			maxUnstickY = unstickY;
		}
	}

	if (stickyCount === 0) {
		return fallbackCap;
	}

	// 超高屏下双侧栏均未超出视口（maxUnstickY 很小）时，保留适度的正文平滑上滑过渡
	if (maxUnstickY < 120) {
		return Math.min(Math.round(vh * 0.55), 520);
	}

	return maxUnstickY;
}

/** 启动可被用户随时打断的 rAF 滚顶动画（规避全局 html { scroll-behavior: smooth } 逐帧叠加卡顿） */
export function startCancelableScrollToTop(startY: number): void {
	cancelSwupNavScroll();

	if (prefersReducedMotion() || startY <= MIN_ANIMATED_SCROLL_PX) {
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}

	const token = ++navScrollToken;
	const duration = computeScrollDuration(startY);
	let startTime: number | null = null;
	let settleFrames = 2;
	let lastWrittenY = startY;

	const rootEl = document.documentElement;
	const rootStyle = rootEl.style;
	savedInlineScrollBehavior = rootStyle.scrollBehavior;
	rootStyle.scrollBehavior = "auto";
	rootEl.classList.add("is-nav-scrolling");

	const onInterrupt = () => {
		cancelSwupNavScroll();
	};
	const onKeyInterrupt = (e: KeyboardEvent) => {
		if (SCROLL_KEYS.has(e.key)) {
			cancelSwupNavScroll();
		}
	};

	window.addEventListener("wheel", onInterrupt, { passive: true });
	window.addEventListener("touchstart", onInterrupt, { passive: true });
	window.addEventListener("touchmove", onInterrupt, { passive: true });
	window.addEventListener("pointerdown", onInterrupt, { passive: true });
	window.addEventListener("keydown", onKeyInterrupt, { passive: true });

	navScrollCleanup = () => {
		window.removeEventListener("wheel", onInterrupt);
		window.removeEventListener("touchstart", onInterrupt);
		window.removeEventListener("touchmove", onInterrupt);
		window.removeEventListener("pointerdown", onInterrupt);
		window.removeEventListener("keydown", onKeyInterrupt);
	};

	const tick = () => {
		if (token !== navScrollToken) return;

		// 检测原生滚动条拖拽或外部脚本抢滚：一旦偏离超过 6px 立即让权
		if (Math.abs(window.scrollY - lastWrittenY) > 6) {
			cancelSwupNavScroll();
			return;
		}

		// 让新页换入后的首轮水合与样式重算先平稳落地（避开主线程尖峰），再从满帧起点起滑
		if (settleFrames > 0) {
			settleFrames -= 1;
			navScrollRaf = requestAnimationFrame(tick);
			return;
		}

		const now = performance.now();
		if (startTime === null) {
			startTime = now;
			navScrollRaf = requestAnimationFrame(tick);
			return;
		}

		const progress = Math.max(0, Math.min(1, (now - startTime) / duration));
		const nextY =
			progress >= 1 ? 0 : Math.round(startY * (1 - easeOutQuart(progress)));
		lastWrittenY = nextY;
		window.scrollTo({ top: nextY, behavior: "instant" });

		if (progress < 1) {
			navScrollRaf = requestAnimationFrame(tick);
		} else {
			cancelSwupNavScroll();
		}
	};

	navScrollRaf = requestAnimationFrame(tick);
}

/** 同页导航点击（Swup link:self → scroll:top）：可打断、封顶时长的丝滑滚顶 */
export function smoothScrollCurrentPageToTop(): void {
	const currentY = window.scrollY;
	if (currentY <= 4) return;
	if (prefersReducedMotion()) {
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}
	startCancelableScrollToTop(currentY);
}

/**
 * 在 Swup `content:replace` 完成新页 DOM 替换与主题路由同步后调用：
 * 1. 新页已完全就绪；
 * 2. 若旧页已向下滚动，先同步将滚动条定位至「双侧栏恰好处于当前底边吸附视觉位」的截断起点 `startY`；
 * 3. 随后执行平滑可打断的 rAF 动画滚回顶部 `0`，让双侧栏连同新页内容轻盈滚到头。
 */
export function runSwupPostSwapScroll(
	snapshot: SwupPreSwapScrollSnapshot | null,
	opts: {
		nowCustomActive: boolean;
		nowChatPage: boolean;
		isPopState: boolean;
		hasLiveHashAnchor: boolean;
		liveHashTarget: HTMLElement | null;
		visit?: { scroll?: { target?: string | false } };
	},
): void {
	const {
		nowCustomActive,
		nowChatPage,
		isPopState,
		hasLiveHashAnchor,
		liveHashTarget,
		visit,
	} = opts;

	if (!nowCustomActive) return;

	if (isPopState) {
		cancelSwupNavScroll();
		if (snapshot && snapshot.wasChatPage !== nowChatPage) {
			window.scrollTo({ top: 0, behavior: "instant" });
		}
		return;
	}

	if (hasLiveHashAnchor && liveHashTarget) {
		cancelSwupNavScroll();
		if (visit?.scroll) {
			visit.scroll.target = false;
		}
		liveHashTarget.scrollIntoView({
			behavior: "instant",
			block: "start",
		});
		return;
	}

	const nowLayout =
		document.documentElement.getAttribute("data-theme-layout") || "";
	const nowHeroOn =
		document.documentElement.getAttribute("data-region-hero") === "on";
	if (
		!snapshot?.wasCustomActive ||
		snapshot.wasChatPage ||
		nowChatPage ||
		nowLayout === "workspace" ||
		prefersReducedMotion()
	) {
		cancelSwupNavScroll();
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}

	// 旧页 Hero 仍停留在首屏视口内且新页也启用 Hero（如首页全屏 ⇄ 非首页半屏）：
	// 归零滚位后以纯 GPU FLIP 让 Hero 高度、壁纸裁切、顶栏与工作区同步平滑升降，彻底消除硬切
	if (
		snapshot.wasHeroOn &&
		nowHeroOn &&
		snapshot.oldHeroHeight > 0 &&
		snapshot.oldHeroBottom > 24
	) {
		cancelSwupNavScroll();
		window.scrollTo({ top: 0, behavior: "instant" });
		playHeroHeightFlipTransition({
			oldHeroBottom: snapshot.oldHeroBottom,
			oldBgTop: snapshot.oldBgTop,
		});
		return;
	}

	if (snapshot.oldY <= MIN_ANIMATED_SCROLL_PX) {
		cancelSwupNavScroll();
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}

	const vh = window.innerHeight;
	const newGridTop = getMainGridDocTop();
	const deltaGrid =
		Number.isFinite(snapshot.oldGridTop) && Number.isFinite(newGridTop)
			? newGridTop - snapshot.oldGridTop
			: 0;
	const yEquiv = Math.max(0, Math.round(snapshot.oldY + deltaGrid));
	const newMaxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
	const visualCapY = computeSidebarVisualScrollCap(newGridTop, vh);
	const startY = Math.min(yEquiv, newMaxScroll, visualCapY);

	if (startY <= MIN_ANIMATED_SCROLL_PX) {
		cancelSwupNavScroll();
		window.scrollTo({ top: 0, behavior: "instant" });
		return;
	}

	window.scrollTo({ top: startY, behavior: "instant" });
	startCancelableScrollToTop(startY);
}
