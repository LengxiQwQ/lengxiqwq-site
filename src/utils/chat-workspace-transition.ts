/**
 * 博客页 ↔ 聊天室工作区双向切页与导航栏边缘展开/收拢 GPU FLIP 过渡编排
 * - 桌面端导航栏：进聊天室时左上角 Logo 与右侧按钮平滑滑向屏幕两侧边缘，
 *   返回博客时平滑收拢回博客版心，全程使用 WAAPI GPU 合成层动画（transform / opacity / clip-path）；
 * - 工作区进出场：进出 /chat/ 时对离场内容、进场工作区三栏与博客双侧栏做柔和编排，
 *   `fill: "none"` 确保动画结束后 0 残留 transform，绝不影响 sticky 侧栏、拖拽分栏与固定弹窗；
 * - 严格尊重 `prefers-reduced-motion: reduce` 与移动端隐藏外层顶栏规则，中止/失败可即时回收。
 */

interface RectSnapshot {
	left: number;
	right: number;
	top: number;
	bottom: number;
	width: number;
	height: number;
}

interface BarStyleSnapshot {
	rect: RectSnapshot;
	background: string;
	borderBottom: string;
	borderBottomLeftRadius: string;
	borderBottomRightRadius: string;
}

export interface WorkspaceTransitionSnapshot {
	wasWorkspace: boolean;
	wasCustomActive: boolean;
	viewportWidth: number;
	macaronWrap: RectSnapshot | null;
	macaronBrand: RectSnapshot | null;
	macaronLinks: RectSnapshot | null;
	macaronTools: RectSnapshot | null;
	fireflyBar: BarStyleSnapshot | null;
	fireflyBrand: RectSnapshot | null;
	fireflyLinks: RectSnapshot | null;
	fireflyTools: RectSnapshot | null;
}

const NAVBAR_FLIP_DURATION = 440;
const NAVBAR_FLIP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const WORKSPACE_LEAVE_DURATION = 160;
const WORKSPACE_ENTER_DURATION = 360;

const activeAnimations = new Set<Animation>();
let activeGhostBarEl: HTMLDivElement | null = null;

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function trackAnimation(anim: Animation | null | undefined): void {
	if (!anim) return;
	activeAnimations.add(anim);
	const remove = () => {
		activeAnimations.delete(anim);
	};
	anim.addEventListener("finish", remove, { once: true });
	anim.addEventListener("cancel", remove, { once: true });
}

function cleanupGhostBar(): void {
	if (activeGhostBarEl) {
		activeGhostBarEl.remove();
		activeGhostBarEl = null;
	}
}

function measureVisibleRect(el: Element | null): RectSnapshot | null {
	if (!(el instanceof HTMLElement)) return null;
	const cs = getComputedStyle(el);
	if (
		cs.display === "none" ||
		cs.visibility === "hidden" ||
		Number.parseFloat(cs.opacity || "1") <= 0.01
	) {
		return null;
	}
	const rect = el.getBoundingClientRect();
	if (rect.width <= 0 || rect.height <= 0) return null;
	return {
		left: rect.left,
		right: rect.right,
		top: rect.top,
		bottom: rect.bottom,
		width: rect.width,
		height: rect.height,
	};
}

function queryMacaronNavElements(): {
	wrap: HTMLElement | null;
	brand: HTMLElement | null;
	links: HTMLElement | null;
	tools: HTMLElement | null;
} {
	const topSlot = document.getElementById("theme-chrome-top");
	if (!topSlot) {
		return { wrap: null, brand: null, links: null, tools: null };
	}
	return {
		wrap: topSlot.querySelector<HTMLElement>(".mj-navbar-wrap"),
		brand: topSlot.querySelector<HTMLElement>(".mj-brand-box"),
		links: topSlot.querySelector<HTMLElement>(".mj-nav-links"),
		tools: topSlot.querySelector<HTMLElement>(".mj-tools"),
	};
}

function queryFireflyNavElements(): {
	bar: HTMLElement | null;
	brand: HTMLElement | null;
	links: HTMLElement | null;
	tools: HTMLElement | null;
} {
	const navbar = document.getElementById("navbar");
	if (!navbar) {
		return { bar: null, brand: null, links: null, tools: null };
	}
	const bar = navbar.querySelector<HTMLElement>(":scope > div");
	const innerGrid = bar?.querySelector<HTMLElement>(":scope > div") ?? null;
	return {
		bar,
		brand: document.getElementById("site-switcher-container"),
		links:
			innerGrid?.querySelector<HTMLElement>(":scope > .col-start-2") ?? null,
		tools:
			innerGrid?.querySelector<HTMLElement>(":scope > .col-start-3") ?? null,
	};
}

export function captureWorkspaceTransitionSnapshot(): WorkspaceTransitionSnapshot | null {
	if (typeof document === "undefined" || typeof window === "undefined") {
		return null;
	}
	const root = document.documentElement;
	const wasWorkspace =
		root.hasAttribute("data-chat-page") ||
		root.getAttribute("data-theme-layout") === "workspace";
	const wasCustomActive =
		root.getAttribute("data-theme-chrome") === "persistent" ||
		root.hasAttribute("data-home-theme-active");

	const macaron = queryMacaronNavElements();
	const firefly = queryFireflyNavElements();
	const fireflyBarRect = measureVisibleRect(firefly.bar);
	let fireflyBar: BarStyleSnapshot | null = null;
	if (firefly.bar && fireflyBarRect) {
		const cs = getComputedStyle(firefly.bar);
		fireflyBar = {
			rect: fireflyBarRect,
			background: cs.backgroundColor,
			borderBottom: cs.borderBottom,
			borderBottomLeftRadius: cs.borderBottomLeftRadius,
			borderBottomRightRadius: cs.borderBottomRightRadius,
		};
	}

	return {
		wasWorkspace,
		wasCustomActive,
		viewportWidth: window.innerWidth,
		macaronWrap: measureVisibleRect(macaron.wrap),
		macaronBrand: measureVisibleRect(macaron.brand),
		macaronLinks: measureVisibleRect(macaron.links),
		macaronTools: measureVisibleRect(macaron.tools),
		fireflyBar,
		fireflyBrand: measureVisibleRect(firefly.brand),
		fireflyLinks: measureVisibleRect(firefly.links),
		fireflyTools: measureVisibleRect(firefly.tools),
	};
}

export function cancelWorkspaceTransitionAnimations(): void {
	for (const anim of activeAnimations) {
		try {
			anim.cancel();
		} catch {
			// ignore cancelled animation
		}
	}
	activeAnimations.clear();
	cleanupGhostBar();
}

/** 离场过渡：进入聊天室前淡出当前博客页，或离开聊天室前淡出当前聊天工作区 */
export function playWorkspaceLeaveAnimation(
	direction: "to-chat" | "from-chat",
): void {
	if (typeof document === "undefined" || prefersReducedMotion()) return;

	if (direction === "from-chat") {
		const chatPage = document.getElementById("chat-page");
		if (chatPage && typeof chatPage.animate === "function") {
			trackAnimation(
				chatPage.animate(
					[
						{ opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
						{ opacity: 0, transform: "translate3d(0, 10px, 0) scale(0.992)" },
					],
					{
						duration: WORKSPACE_LEAVE_DURATION,
						easing: "cubic-bezier(0.4, 0, 0.2, 1)",
						fill: "forwards",
					},
				),
			);
		}
		return;
	}

	const targets: HTMLElement[] = [];
	const wrapper = document.getElementById("content-wrapper");
	if (wrapper) targets.push(wrapper);

	for (const id of [
		"theme-rail-left",
		"theme-rail-right",
		"theme-hero-top",
		"theme-chrome-bottom",
		"left-sidebar",
		"right-sidebar",
	]) {
		const el = document.getElementById(id);
		if (el && measureVisibleRect(el)) {
			targets.push(el);
		}
	}

	for (const el of targets) {
		if (typeof el.animate !== "function") continue;
		trackAnimation(
			el.animate(
				[
					{ opacity: 1, transform: "translate3d(0, 0, 0)" },
					{ opacity: 0, transform: "translate3d(0, -10px, 0)" },
				],
				{
					duration: WORKSPACE_LEAVE_DURATION,
					easing: "cubic-bezier(0.4, 0, 0.2, 1)",
					fill: "forwards",
				},
			),
		);
	}
}

function animateHorizontalFlip(
	el: HTMLElement | null,
	oldRect: RectSnapshot | null,
	anchor: "left" | "center" | "right",
	yThreshold = 120,
): void {
	if (!el || !oldRect || typeof el.animate !== "function") return;
	const newRect = measureVisibleRect(el);
	if (!newRect) return;
	if (Math.abs(oldRect.top - newRect.top) > yThreshold) return;

	let dx = 0;
	if (anchor === "left") {
		dx = oldRect.left - newRect.left;
	} else if (anchor === "right") {
		dx = oldRect.right - newRect.right;
	} else {
		const oldCx = oldRect.left + oldRect.width / 2;
		const newCx = newRect.left + newRect.width / 2;
		dx = oldCx - newCx;
	}

	if (Math.abs(dx) < 2) return;

	trackAnimation(
		el.animate(
			[
				{ transform: `translate3d(${dx.toFixed(1)}px, 0, 0)` },
				{ transform: "translate3d(0, 0, 0)" },
			],
			{
				duration: NAVBAR_FLIP_DURATION,
				easing: NAVBAR_FLIP_EASING,
				fill: "none",
			},
		),
	);
}

function animateNavbarMorph(
	snapshot: WorkspaceTransitionSnapshot,
	nowCustomActive: boolean,
): void {
	if (window.innerWidth < 768) return;

	if (nowCustomActive && snapshot.wasCustomActive) {
		const macaron = queryMacaronNavElements();
		const newWrapRect = measureVisibleRect(macaron.wrap);
		const jumpedVertically = Boolean(
			snapshot.macaronWrap &&
				newWrapRect &&
				Math.abs(snapshot.macaronWrap.top - newWrapRect.top) > 120,
		);

		if (
			jumpedVertically &&
			macaron.wrap &&
			typeof macaron.wrap.animate === "function"
		) {
			trackAnimation(
				macaron.wrap.animate(
					[
						{ opacity: 0.72, transform: "translate3d(0, -10px, 0)" },
						{ opacity: 1, transform: "translate3d(0, 0, 0)" },
					],
					{
						duration: 300,
						easing: NAVBAR_FLIP_EASING,
						fill: "none",
					},
				),
			);
			animateHorizontalFlip(
				macaron.brand,
				snapshot.macaronBrand,
				"left",
				10000,
			);
			animateHorizontalFlip(
				macaron.links,
				snapshot.macaronLinks,
				"center",
				10000,
			);
			animateHorizontalFlip(
				macaron.tools,
				snapshot.macaronTools,
				"right",
				10000,
			);
			return;
		}

		animateHorizontalFlip(macaron.brand, snapshot.macaronBrand, "left");
		animateHorizontalFlip(macaron.links, snapshot.macaronLinks, "center");
		animateHorizontalFlip(macaron.tools, snapshot.macaronTools, "right");
		return;
	}

	if (!nowCustomActive && !snapshot.wasCustomActive) {
		const firefly = queryFireflyNavElements();
		const oldBar = snapshot.fireflyBar;
		const newBarRect = measureVisibleRect(firefly.bar);

		if (oldBar && firefly.bar && newBarRect) {
			const widthDiff = newBarRect.width - oldBar.rect.width;
			if (widthDiff > 6 && typeof firefly.bar.animate === "function") {
				const leftInset = Math.max(0, oldBar.rect.left - newBarRect.left);
				const rightInset = Math.max(0, newBarRect.right - oldBar.rect.right);
				const br = oldBar.borderBottomLeftRadius || "12px";
				trackAnimation(
					firefly.bar.animate(
						[
							{
								clipPath: `inset(0px ${rightInset.toFixed(1)}px 0px ${leftInset.toFixed(1)}px round 0px 0px ${br} ${br})`,
							},
							{
								clipPath: "inset(0px 0px 0px 0px round 0px 0px 0px 0px)",
							},
						],
						{
							duration: NAVBAR_FLIP_DURATION,
							easing: NAVBAR_FLIP_EASING,
							fill: "none",
						},
					),
				);
			} else if (widthDiff < -6) {
				cleanupGhostBar();
				const ghost = document.createElement("div");
				ghost.setAttribute("aria-hidden", "true");
				ghost.style.cssText = [
					"position:fixed",
					`top:${oldBar.rect.top}px`,
					`left:${oldBar.rect.left}px`,
					`width:${oldBar.rect.width}px`,
					`height:${oldBar.rect.height}px`,
					`background:${oldBar.background}`,
					`border-bottom:${oldBar.borderBottom}`,
					"z-index:79",
					"pointer-events:none",
				].join(";");
				document.body.appendChild(ghost);
				activeGhostBarEl = ghost;

				const leftInset = Math.max(0, newBarRect.left - oldBar.rect.left);
				const rightInset = Math.max(0, oldBar.rect.right - newBarRect.right);
				const targetCs = getComputedStyle(firefly.bar);
				const targetBr = targetCs.borderBottomLeftRadius || "12px";
				const ghostAnim = ghost.animate(
					[
						{
							clipPath: "inset(0px 0px 0px 0px round 0px 0px 0px 0px)",
							opacity: 0.96,
						},
						{
							clipPath: `inset(0px ${rightInset.toFixed(1)}px 0px ${leftInset.toFixed(1)}px round 0px 0px ${targetBr} ${targetBr})`,
							opacity: 0,
						},
					],
					{
						duration: NAVBAR_FLIP_DURATION,
						easing: NAVBAR_FLIP_EASING,
						fill: "forwards",
					},
				);
				trackAnimation(ghostAnim);
				ghostAnim.addEventListener("finish", cleanupGhostBar, { once: true });
				ghostAnim.addEventListener("cancel", cleanupGhostBar, { once: true });
			}
		}

		animateHorizontalFlip(firefly.brand, snapshot.fireflyBrand, "left");
		animateHorizontalFlip(firefly.links, snapshot.fireflyLinks, "center");
		animateHorizontalFlip(firefly.tools, snapshot.fireflyTools, "right");
	}
}

/** 进场过渡：执行导航栏边缘 FLIP + 聊天工作区或博客内容区柔和进场 */
export function playWorkspaceEnterTransition(
	snapshot: WorkspaceTransitionSnapshot | null,
	opts: {
		wasWorkspace: boolean;
		nowWorkspace: boolean;
		nowCustomActive: boolean;
		isPopState: boolean;
	},
): void {
	if (typeof document === "undefined") return;
	cancelWorkspaceTransitionAnimations();

	if (prefersReducedMotion()) return;
	if (opts.wasWorkspace === opts.nowWorkspace) return;

	if (snapshot) {
		animateNavbarMorph(snapshot, opts.nowCustomActive);
	}

	if (opts.nowWorkspace) {
		const chatPage = document.getElementById("chat-page");
		if (chatPage && typeof chatPage.animate === "function") {
			trackAnimation(
				chatPage.animate(
					[
						{ opacity: 0, transform: "translate3d(0, 14px, 0) scale(0.992)" },
						{ opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
					],
					{
						duration: WORKSPACE_ENTER_DURATION,
						easing: NAVBAR_FLIP_EASING,
						fill: "none",
					},
				),
			);
		}
		if (window.innerWidth >= 768) {
			const leftRail = document.querySelector<HTMLElement>(
				"#chat-page .chat-boot-col--left, #chat-page .chat-panel-left",
			);
			const rightRail = document.querySelector<HTMLElement>(
				"#chat-page .chat-boot-col--right, #chat-page .chat-panel-right",
			);
			if (leftRail && typeof leftRail.animate === "function") {
				trackAnimation(
					leftRail.animate(
						[
							{ opacity: 0.35, transform: "translate3d(-18px, 0, 0)" },
							{ opacity: 1, transform: "translate3d(0, 0, 0)" },
						],
						{
							duration: 380,
							easing: NAVBAR_FLIP_EASING,
							fill: "none",
						},
					),
				);
			}
			if (rightRail && typeof rightRail.animate === "function") {
				trackAnimation(
					rightRail.animate(
						[
							{ opacity: 0.35, transform: "translate3d(18px, 0, 0)" },
							{ opacity: 1, transform: "translate3d(0, 0, 0)" },
						],
						{
							duration: 380,
							easing: NAVBAR_FLIP_EASING,
							fill: "none",
						},
					),
				);
			}
		}
		return;
	}

	const wrapper = document.getElementById("content-wrapper");
	if (wrapper && typeof wrapper.animate === "function") {
		trackAnimation(
			wrapper.animate(
				[
					{ opacity: 0, transform: "translate3d(0, 20px, 0)" },
					{ opacity: 1, transform: "translate3d(0, 0, 0)" },
				],
				{
					duration: 320,
					easing: NAVBAR_FLIP_EASING,
					fill: "none",
				},
			),
		);
	}

	if (opts.nowCustomActive) {
		const leftSlot = document.getElementById("theme-rail-left");
		const rightSlot = document.getElementById("theme-rail-right");
		const heroSlot = document.getElementById("theme-hero-top");

		if (leftSlot && measureVisibleRect(leftSlot)) {
			trackAnimation(
				leftSlot.animate(
					[
						{ opacity: 0, transform: "translate3d(-16px, 0, 0)" },
						{ opacity: 1, transform: "translate3d(0, 0, 0)" },
					],
					{
						duration: 340,
						easing: NAVBAR_FLIP_EASING,
						fill: "none",
					},
				),
			);
		}
		if (rightSlot && measureVisibleRect(rightSlot)) {
			trackAnimation(
				rightSlot.animate(
					[
						{ opacity: 0, transform: "translate3d(16px, 0, 0)" },
						{ opacity: 1, transform: "translate3d(0, 0, 0)" },
					],
					{
						duration: 340,
						easing: NAVBAR_FLIP_EASING,
						fill: "none",
					},
				),
			);
		}
		if (heroSlot && measureVisibleRect(heroSlot)) {
			trackAnimation(
				heroSlot.animate(
					[
						{ opacity: 0, transform: "scale(1.014)" },
						{ opacity: 1, transform: "scale(1)" },
					],
					{
						duration: 360,
						easing: NAVBAR_FLIP_EASING,
						fill: "none",
					},
				),
			);
		}
	} else {
		for (const id of ["left-sidebar", "right-sidebar"]) {
			const sidebarEl = document.getElementById(id);
			if (sidebarEl && measureVisibleRect(sidebarEl)) {
				trackAnimation(
					sidebarEl.animate(
						[
							{ opacity: 0, transform: "translate3d(0, 12px, 0)" },
							{ opacity: 1, transform: "translate3d(0, 0, 0)" },
						],
						{
							duration: 320,
							easing: NAVBAR_FLIP_EASING,
							fill: "none",
						},
					),
				);
			}
		}
	}
}
