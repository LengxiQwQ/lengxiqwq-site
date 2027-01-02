<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import { hasActiveBlockingModal } from "@/core/overlayCoordinator";
import {
	acquireSiteModalHandle,
	getSiteChromeInertCount,
	isTopSiteModalHandle,
	type ModalLayerHandle,
	registerNavigationDrawerHandler,
	siteActions,
} from "@/core/siteActions";
import {
	acquireDocumentScrollLockHandle,
	type OverlayLockHandle,
} from "@/core/siteOverlayState.svelte";
import {
	findFamilyNeutralFallbackControl,
	isRenderedVisible,
} from "@/utils/floating-panel-utils";
import { HOME_THEME_CHANGE_EVENT } from "../registry";
import { normalizeThemePathname } from "../routes";
import SiteStyleSwitcher from "../SiteStyleSwitcher.svelte";
import { themeRuntime } from "../services/themeRuntime.svelte";
import {
	getMacaronSkinConfig,
	getMacaronSkinCopyVariants,
	resolveMacaronPartVariant,
} from "../skins/macaronSkinRegistry.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type {
	MacaronAccentKey,
	MacaronNavItem,
	MacaronSiteSwitcherItem,
} from "./types";
import { BRAND_LOGO_LOCKUP } from "./variantAssets";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	siteLogo: string;
	navLinks: MacaronNavItem[];
	siteSwitcher: MacaronSiteSwitcherItem[];
	currentPath?: string;
	hasHero?: boolean;
	initialPinned?: boolean;
	isDark: boolean;
	isPlayingMusic: boolean;
	sfxEnabled: boolean;
	activeAccent: MacaronAccentKey;
	onOpenSearch: () => void;
	onToggleMusic: () => void;
	onToggleDark: () => void;
	onToggleSfx: () => void;
	onChangeAccent: (accent: MacaronAccentKey) => void;
}

let {
	siteTitle,
	siteLogo: _siteLogo,
	navLinks,
	siteSwitcher,
	currentPath = "/",
	hasHero = true,
	initialPinned,
	isDark: _isDark,
	isPlayingMusic,
	sfxEnabled: _sfxEnabled,
	activeAccent,
	onOpenSearch,
	onToggleMusic,
	onToggleDark,
	onToggleSfx,
	onChangeAccent,
}: Props = $props();

const skinCopyVariants = getMacaronSkinCopyVariants();

const ACCENT_PRESETS: Array<{
	key: MacaronAccentKey;
	label: string;
	color: string;
}> = [
	{ key: "strawberry", label: "莓粉", color: "var(--mj-pink)" },
	{ key: "mint", label: "薄荷", color: "var(--mj-mint)" },
	{ key: "sky", label: "晴空", color: "var(--mj-sky)" },
	{ key: "lavender", label: "薰衣草", color: "var(--mj-lavender)" },
	{ key: "lemon", label: "柠檬", color: "var(--mj-lemon)" },
];

let openDropdown = $state<string | null>(null);
let siteMenuOpen = $state(false);
let paletteOpen = $state(false);
let mobileDrawerOpen = $state(false);
let hydrated = $state(false);
let isPinned = $state(untrack(() => initialPinned ?? !hasHero));
let menuPlacement = $state<"up" | "down">(
	untrack(() => ((initialPinned ?? !hasHero) ? "down" : "up")),
);
let sentinelEl: HTMLDivElement | null = $state(null);
let headerEl: HTMLElement | null = $state(null);
let mobileTriggerEl: HTMLButtonElement | null = $state(null);
let drawerEl: HTMLDivElement | null = $state(null);
let drawerReturnFocusEl: HTMLElement | null = null;
let drawerModalHandle: ModalLayerHandle | null = null;
let drawerScrollHandle: OverlayLockHandle | null = null;
let hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
let navCloseTimer: ReturnType<typeof setTimeout> | null = null;
let scrollSyncRaf = 0;
let lastHoverOpenedName: string | null = null;
let lastHoverOpenedAt = 0;

function isLayoutVisible(
	el: HTMLElement | null | undefined,
): el is HTMLElement {
	return Boolean(el && typeof window !== "undefined" && isRenderedVisible(el));
}

function isFocusableVisible(
	el: HTMLElement | null | undefined,
): el is HTMLElement {
	return Boolean(isLayoutVisible(el) && !el.closest("[inert]"));
}

function isSearchOverlayOpen(): boolean {
	if (typeof document === "undefined") return false;
	return isFocusableVisible(
		document.querySelector<HTMLElement>(".mj-search-overlay"),
	);
}

function getVisibleFocusables(root: HTMLElement): HTMLElement[] {
	return Array.from(
		root.querySelectorAll<HTMLElement>(
			'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
		),
	).filter(isFocusableVisible);
}

function releaseDrawerHandles() {
	const modalHandle = drawerModalHandle;
	drawerModalHandle = null;
	modalHandle?.release();
	const scrollHandle = drawerScrollHandle;
	drawerScrollHandle = null;
	scrollHandle?.release();
}

function portalToSiteOverlayLayer(node: HTMLDivElement) {
	const portalTarget =
		typeof document !== "undefined"
			? (document.getElementById("site-overlay-layer") ?? document.body)
			: null;
	if (portalTarget) {
		portalTarget.appendChild(node);
	}
	// D-2：严格在节点移入 #site-overlay-layer 之后再获取模态隔离与文档滚锁句柄，
	// 防止宿主防反锁护栏因节点仍在 #theme-chrome-top 内而跳过顶栏隔离
	releaseDrawerHandles();
	const modalHandle = acquireSiteModalHandle(
		"macaron-drawer",
		"site-overlay",
		node,
	);
	const scrollHandle = acquireDocumentScrollLockHandle("macaron-drawer", node);
	drawerModalHandle = modalHandle;
	drawerScrollHandle = scrollHandle;

	return {
		destroy() {
			modalHandle.release();
			if (drawerModalHandle === modalHandle) {
				drawerModalHandle = null;
			}
			scrollHandle.release();
			if (drawerScrollHandle === scrollHandle) {
				drawerScrollHandle = null;
			}
			if (portalTarget && node.parentNode === portalTarget) {
				node.remove();
			}
		},
	};
}

function clearNavCloseTimer() {
	if (navCloseTimer) {
		clearTimeout(navCloseTimer);
		navCloseTimer = null;
	}
}

function closeDrawerForNavigation() {
	drawerReturnFocusEl = null;
	mobileDrawerOpen = false;
}

function openMobileDrawer(triggerEl?: HTMLElement | null) {
	const activeBeforeClose =
		typeof document !== "undefined" &&
		document.activeElement instanceof HTMLElement &&
		document.activeElement !== document.body &&
		document.activeElement !== document.documentElement
			? document.activeElement
			: null;
	siteActions.closeAllOverlays();
	closeAllMenus();
	notifyCloseStyleSwitcher();
	drawerReturnFocusEl = triggerEl ?? activeBeforeClose ?? mobileTriggerEl;
	mobileDrawerOpen = true;
	void tick().then(() => {
		if (!mobileDrawerOpen || !drawerEl) return;
		const focusTarget = getVisibleFocusables(drawerEl)[0] ?? drawerEl;
		if (isFocusableVisible(focusTarget)) {
			focusTarget.focus({ preventScroll: true });
		}
	});
}

function dismissMobileDrawer() {
	if (!mobileDrawerOpen) return;
	const returnTarget = drawerReturnFocusEl;
	const previousDrawerEl = drawerEl;
	drawerReturnFocusEl = null;
	// P1-1 + D-2：由 use:portalToSiteOverlayLayer 的 destroy() 唯一负责释放 modalHandle/scrollHandle；
	// Svelte 5 卸载 {#if mobileDrawerOpen} 时 destroy() 严格早于 tick().then(...) 归焦回调执行，
	// 既先解背景 inert 再归焦，又免疫同 tick 关闭再重开丢失隔离与滚锁句柄
	mobileDrawerOpen = false;
	void tick().then(() => {
		if (mobileDrawerOpen) return;
		if (isFocusableVisible(returnTarget)) {
			returnTarget.focus({ preventScroll: true });
		} else if (isFocusableVisible(mobileTriggerEl)) {
			mobileTriggerEl.focus({ preventScroll: true });
		} else {
			const fallbackControl =
				findFamilyNeutralFallbackControl(previousDrawerEl);
			fallbackControl?.focus({ preventScroll: true });
		}
	});
}

function isNavUrlActive(linkUrl: string, external?: boolean): boolean {
	if (external || !linkUrl || linkUrl === "#") return false;
	const current = normalizeThemePathname(currentPath);
	const target = normalizeThemePathname(linkUrl);
	if (target === "/") {
		return (
			current === "/" || (current !== "/404" && /^\/[1-9]\d*$/.test(current))
		);
	}
	return current === target || current.startsWith(`${target}/`);
}

function isNavGroupActive(link: MacaronNavItem): boolean {
	if (isNavUrlActive(link.url, link.external)) return true;
	return Boolean(
		link.children?.some((child) => isNavUrlActive(child.url, child.external)),
	);
}

function updateMenuPlacement() {
	if (!headerEl || typeof window === "undefined") return;
	const rect = headerEl.getBoundingClientRect();
	const spaceBelow = window.innerHeight - rect.bottom;
	const spaceAbove = rect.top;
	menuPlacement = spaceBelow < 340 && spaceAbove > spaceBelow ? "up" : "down";
}

function clearHoverCloseTimer() {
	if (hoverCloseTimer) {
		clearTimeout(hoverCloseTimer);
		hoverCloseTimer = null;
	}
}

function notifyCloseStyleSwitcher() {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("mj:close-style-switcher"));
	}
}

function closeAllMenus() {
	clearHoverCloseTimer();
	clearNavCloseTimer();
	openDropdown = null;
	siteMenuOpen = false;
	paletteOpen = false;
}

function handleNavLinkClick() {
	clearNavCloseTimer();
	navCloseTimer = setTimeout(() => {
		navCloseTimer = null;
		closeAllMenus();
	}, 0);
}

function handleDrawerLinkClick(e: MouseEvent) {
	if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
		return;
	}
	const anchor =
		e.currentTarget instanceof HTMLAnchorElement ? e.currentTarget : null;
	const opensNewTab = anchor?.target === "_blank";
	clearNavCloseTimer();
	navCloseTimer = setTimeout(() => {
		navCloseTimer = null;
		closeAllMenus();
		if (opensNewTab) {
			dismissMobileDrawer();
		} else {
			closeDrawerForNavigation();
		}
	}, 0);
}

function handleGroupMouseEnter(name: string) {
	clearHoverCloseTimer();
	updateMenuPlacement();
	siteMenuOpen = false;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	if (openDropdown !== name) {
		lastHoverOpenedName = name;
		lastHoverOpenedAt = performance.now();
		openDropdown = name;
	}
}

function handleGroupMouseLeave(name: string) {
	clearHoverCloseTimer();
	hoverCloseTimer = setTimeout(() => {
		if (openDropdown === name) {
			openDropdown = null;
		}
	}, 150);
}

function toggleDropdown(name: string) {
	clearHoverCloseTimer();
	updateMenuPlacement();
	siteMenuOpen = false;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	if (
		openDropdown === name &&
		lastHoverOpenedName === name &&
		performance.now() - lastHoverOpenedAt < 450
	) {
		lastHoverOpenedAt = 0;
		return;
	}
	lastHoverOpenedName = null;
	openDropdown = openDropdown === name ? null : name;
}

function toggleSiteMenu() {
	clearHoverCloseTimer();
	updateMenuPlacement();
	openDropdown = null;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	siteMenuOpen = !siteMenuOpen;
}

function togglePalette() {
	clearHoverCloseTimer();
	updateMenuPlacement();
	openDropdown = null;
	siteMenuOpen = false;
	notifyCloseStyleSwitcher();
	paletteOpen = !paletteOpen;
}

function syncPinAndPlacement() {
	scrollSyncRaf = 0;
	if (!headerEl || typeof window === "undefined") return;
	const rect = headerEl.getBoundingClientRect();
	const nextPinned = !hasHero || rect.top <= 2;
	if (nextPinned !== isPinned) isPinned = nextPinned;
	const spaceBelow = window.innerHeight - rect.bottom;
	const spaceAbove = rect.top;
	const nextPlacement: "up" | "down" =
		spaceBelow < 340 && spaceAbove > spaceBelow ? "up" : "down";
	if (nextPlacement !== menuPlacement) {
		menuPlacement = nextPlacement;
	}
}

function schedulePlacementSync() {
	if (typeof window === "undefined" || scrollSyncRaf) return;
	scrollSyncRaf = requestAnimationFrame(syncPinAndPlacement);
}

$effect(() => {
	// 路由或首屏 Hero 状态切换时，自动收起展开菜单并以 rAF 异步同步吸顶与弹出方向（零同步 reflow 闪烁）
	void currentPath;
	const heroActive = hasHero;
	untrack(() => {
		closeAllMenus();
		closeDrawerForNavigation();
		if (!heroActive) {
			isPinned = true;
			menuPlacement = "down";
		} else {
			schedulePlacementSync();
		}
	});
});

onMount(() => {
	hydrated = true;
	const onStyleSwitcherOpen = () => {
		closeAllMenus();
		closeDrawerForNavigation();
	};

	const onCloseNavMenus = () => {
		closeAllMenus();
		closeDrawerForNavigation();
	};

	const onPointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (!headerEl || !target) return;
		if (drawerEl?.contains(target)) return;
		if (!headerEl.contains(target) || target.closest(".site-style-switcher")) {
			closeAllMenus();
		}
	};

	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			if (
				e.defaultPrevented ||
				e.isComposing ||
				hasActiveBlockingModal(document)
			) {
				return;
			}
			if (mobileDrawerOpen) {
				// INT-P1-01：模态抽屉严格以协调器栈顶为唯一判据，避免硬编码 .mj-search-overlay 探测导致叠层死锁
				const notTopModal = drawerModalHandle
					? !isTopSiteModalHandle(drawerModalHandle.id)
					: isSearchOverlayOpen();
				if (notTopModal) {
					return;
				}
				e.preventDefault();
				closeAllMenus();
				dismissMobileDrawer();
				return;
			}
			// 仅非模态下拉菜单开启时，统一避让任意活跃模态（含搜索弹窗、外置抽屉与聊天模态）
			if (getSiteChromeInertCount() > 0 || isSearchOverlayOpen()) {
				return;
			}
			const hadOpenOverlay =
				openDropdown !== null || siteMenuOpen || paletteOpen;
			if (!hadOpenOverlay) return;
			e.preventDefault();
			closeAllMenus();
			return;
		}

		if (e.key === "Tab" && mobileDrawerOpen && drawerEl) {
			const notTopModal = drawerModalHandle
				? !isTopSiteModalHandle(drawerModalHandle.id)
				: isSearchOverlayOpen();
			if (
				e.defaultPrevented ||
				hasActiveBlockingModal(document) ||
				notTopModal
			) {
				return;
			}
			const focusables = getVisibleFocusables(drawerEl);
			if (focusables.length === 0) {
				e.preventDefault();
				if (isFocusableVisible(drawerEl)) {
					drawerEl.focus({ preventScroll: true });
				}
				return;
			}
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const active =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
			if (
				!active ||
				!drawerEl.contains(active) ||
				!focusables.includes(active)
			) {
				e.preventDefault();
				(e.shiftKey ? last : first).focus({ preventScroll: true });
			} else if (e.shiftKey && active === first) {
				e.preventDefault();
				last.focus({ preventScroll: true });
			} else if (!e.shiftKey && active === last) {
				e.preventDefault();
				first.focus({ preventScroll: true });
			}
		}
	};

	const onResize = () => {
		schedulePlacementSync();
		if (!mobileDrawerOpen) return;
		// P1-2 + P2-4：断点跨档判定使用 isRenderedVisible（不查 [inert]），防背景 inert 下 1px resize 秒关抽屉；
		// 桌面断点隐藏 mobileTriggerEl 时无论 drawerReturnFocusEl 是否常驻可见均自动收起抽屉
		const shouldDismiss =
			!isLayoutVisible(headerEl) ||
			(mobileTriggerEl
				? !isLayoutVisible(mobileTriggerEl)
				: !isLayoutVisible(drawerReturnFocusEl));
		if (!shouldDismiss) return;
		const focusWasInsideDrawer = Boolean(
			drawerEl &&
				document.activeElement instanceof Node &&
				drawerEl.contains(document.activeElement),
		);
		const returnTarget = drawerReturnFocusEl;
		const previousDrawerEl = drawerEl;
		drawerReturnFocusEl = null;
		mobileDrawerOpen = false;
		if (focusWasInsideDrawer) {
			void tick().then(() => {
				if (mobileDrawerOpen) return;
				if (isFocusableVisible(returnTarget)) {
					returnTarget.focus({ preventScroll: true });
					return;
				}
				if (isFocusableVisible(headerEl)) {
					const fallbackTarget = getVisibleFocusables(headerEl)[0];
					if (fallbackTarget) {
						fallbackTarget.focus({ preventScroll: true });
						return;
					}
				}
				const fallbackControl =
					findFamilyNeutralFallbackControl(previousDrawerEl);
				fallbackControl?.focus({ preventScroll: true });
			});
		}
	};

	const onThemeChange = () => {
		if (!mobileDrawerOpen || isLayoutVisible(headerEl)) return;
		const focusWasInsideDrawer = Boolean(
			drawerEl &&
				document.activeElement instanceof Node &&
				drawerEl.contains(document.activeElement),
		);
		const previousDrawerEl = drawerEl;
		drawerReturnFocusEl = null;
		mobileDrawerOpen = false;
		if (focusWasInsideDrawer) {
			void tick().then(() => {
				if (mobileDrawerOpen) return;
				const fallbackControl =
					findFamilyNeutralFallbackControl(previousDrawerEl);
				fallbackControl?.focus({ preventScroll: true });
			});
		}
	};

	const onSwupContentReplace = () => {
		closeAllMenus();
		if (mobileDrawerOpen) {
			closeDrawerForNavigation();
		}
	};

	const unregisterDrawerHandler = registerNavigationDrawerHandler((opts) => {
		// P1-2：使用 isRenderedVisible（不查 [inert]），防抽屉打开导致顶栏 inert 时再次触发误回退叠开流萤抽屉
		if (!isLayoutVisible(headerEl)) {
			return false;
		}
		if (mobileDrawerOpen) {
			dismissMobileDrawer();
			return true;
		}
		openMobileDrawer(opts?.triggerEl ?? null);
		return true;
	});

	syncPinAndPlacement();
	window.addEventListener("scroll", schedulePlacementSync, { passive: true });
	window.addEventListener("resize", onResize, { passive: true });
	window.addEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
	window.addEventListener("mj:style-switcher-open", onStyleSwitcherOpen);
	window.addEventListener("mj:close-nav-menus", onCloseNavMenus);
	document.addEventListener("pointerdown", onPointerDown);
	document.addEventListener("keydown", onKeyDown);
	document.addEventListener("swup:content:replace", onSwupContentReplace);

	return () => {
		unregisterDrawerHandler();
		releaseDrawerHandles();
		clearHoverCloseTimer();
		clearNavCloseTimer();
		if (scrollSyncRaf) {
			cancelAnimationFrame(scrollSyncRaf);
			scrollSyncRaf = 0;
		}
		window.removeEventListener("scroll", schedulePlacementSync);
		window.removeEventListener("resize", onResize);
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, onThemeChange);
		window.removeEventListener("mj:style-switcher-open", onStyleSwitcherOpen);
		window.removeEventListener("mj:close-nav-menus", onCloseNavMenus);
		document.removeEventListener("pointerdown", onPointerDown);
		document.removeEventListener("keydown", onKeyDown);
		document.removeEventListener("swup:content:replace", onSwupContentReplace);
	};
});
</script>

<!-- 吸顶状态监听哨兵 -->
<div class="mj-nav-sentinel" bind:this={sentinelEl} aria-hidden="true"></div>

<header
	class="mj-navbar-wrap"
	class:is-pinned={isPinned || !hasHero}
	bind:this={headerEl}
>
	<nav class="mj-navbar" aria-label="主导航">
		<!-- 左侧：一体化芳文社萌系看板娘 ×「冷汐的杂货铺」融合横标 + 杂货铺分店菜单 -->
		<div class="mj-brand-box">
			<button
				type="button"
				class="mj-brand-lockup"
				class:is-open={siteMenuOpen}
				aria-haspopup="menu"
				aria-expanded={siteMenuOpen}
				aria-label={`${siteTitle}（查看杂货铺分店）`}
				onclick={toggleSiteMenu}
			>
				<img
					src={BRAND_LOGO_LOCKUP.src}
					alt={siteTitle}
					class="mj-brand-lockup-img"
					width="132"
					height="54"
					decoding="async"
				/>
				<span class="mj-brand-caret" class:open={siteMenuOpen}>
					<MacaronIcon name="chevron-down" size={13} />
				</span>
			</button>

			{#if siteMenuOpen && siteSwitcher.length > 0}
				<div
					class="mj-menu-panel mj-site-panel"
					class:is-up={menuPlacement === "up"}
					role="menu"
				>
					<span class="mj-tape mj-tape-pink mj-panel-washi" aria-hidden="true"></span>
					<div class="mj-candy-body">
						<div class="mj-menu-section">
							<div class="mj-menu-head">
								<span>杂货铺分店</span>
							</div>
							<div class="mj-menu-list">
								{#each siteSwitcher as item (item.title)}
									{#if item.disabled}
										<div class="mj-menu-item is-disabled" role="menuitem" aria-disabled="true">
											<span class="mj-menu-label"><span>{item.title}</span></span>
											<span class="mj-menu-tag">{item.disabledLabel ?? "筹备中"}</span>
										</div>
									{:else}
										<a
											href={item.url}
											target={item.external ? "_blank" : undefined}
											rel={item.external ? "noopener noreferrer" : undefined}
											class="mj-menu-item"
											class:is-current={!item.external && item.url === "/"}
											role="menuitem"
											onclick={handleNavLinkClick}
										>
											<span class="mj-menu-label">
												<span class="mj-menu-text">{item.title}</span>
											</span>
											{#if !item.external && item.url === "/"}
												<span class="mj-menu-current-chip">当前</span>
											{:else if item.external}
												<span class="mj-menu-ext"><MacaronIcon name="external" size={13} /></span>
											{/if}
										</a>
									{/if}
								{/each}
							</div>
						</div>
					</div>
				</div>
			{/if}
		</div>

		<!-- 中间：全站分组导航（蕾丝糖纸斜纹洗光 + 手绘波浪下划线 + 扇贝蕾丝糖纸折页菜单） -->
		<div class="mj-nav-links" role="menubar">
			{#each navLinks as link (link.name)}
				{#if link.children && link.children.length > 0}
					<div
						class="mj-nav-group"
						role="none"
						onmouseenter={() => handleGroupMouseEnter(link.name)}
						onmouseleave={() => handleGroupMouseLeave(link.name)}
					>
						<button
							type="button"
							class="mj-nav-link"
							class:is-open={openDropdown === link.name}
							class:is-active={isNavGroupActive(link)}
							aria-haspopup="menu"
							aria-expanded={openDropdown === link.name}
							onclick={() => toggleDropdown(link.name)}
						>
							{#if link.icon}
								<span class="mj-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
							{/if}
							<span>{link.name}</span>
							<span class="mj-nav-caret" class:open={openDropdown === link.name}>
								<MacaronIcon name="chevron-down" size={13} />
							</span>
						</button>

						{#if openDropdown === link.name}
							<div
								class="mj-menu-panel mj-nav-dropdown"
								class:is-up={menuPlacement === "up"}
								role="menu"
							>
								<span class="mj-tape mj-tape-mint mj-panel-washi" aria-hidden="true"></span>
								<div class="mj-candy-body is-compact">
									<div class="mj-menu-list is-dropdown">
										{#each link.children as child (child.name)}
											{@const current = isNavUrlActive(child.url, child.external)}
											<a
												href={child.url}
												target={child.external ? "_blank" : undefined}
												rel={child.external ? "noopener noreferrer" : undefined}
												class="mj-menu-item"
												class:is-current={current}
												role="menuitem"
												onclick={handleNavLinkClick}
											>
												<span class="mj-menu-label">
													{#if child.icon}
														<span class="mj-menu-ico"><MacaronIcon name={child.icon} size={15} /></span>
													{/if}
													<span class="mj-menu-text">{child.name}</span>
												</span>
												{#if current}
													<span class="mj-menu-current-dot" aria-hidden="true"></span>
												{:else if child.external}
													<span class="mj-menu-ext"><MacaronIcon name="external" size={13} /></span>
												{/if}
											</a>
										{/each}
									</div>
								</div>
							</div>
						{/if}
					</div>
				{:else}
					<a
						href={link.url}
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
						class="mj-nav-link"
						class:is-active={isNavUrlActive(link.url, link.external)}
						role="menuitem"
						onclick={handleNavLinkClick}
					>
						{#if link.icon}
							<span class="mj-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
						{/if}
						<span>{link.name}</span>
						{#if link.badge}
							<span class="mj-nav-badge">{link.badge}</span>
						{/if}
					</a>
				{/if}
			{/each}
		</div>

		<!-- 右侧圆形虚线小工具键组（悬停切点线 + 图标专属微动效；点击轻按压下沉手感） -->
		<div class="mj-tools">
			<button
				type="button"
				class="mj-tool-btn mj-search-icon-btn"
				aria-label="搜索全站文章与项目（Ctrl K）"
				onclick={() => {
					playZakkaSfx("paper");
					onOpenSearch();
				}}
			>
				<MacaronIcon name="search" size={16} />
			</button>

			<button
				type="button"
				class="mj-tool-btn mj-music-btn"
				class:is-playing={isPlayingMusic}
				aria-label={isPlayingMusic ? "暂停背景音乐" : "播放背景音乐"}
				onclick={onToggleMusic}
			>
				<MacaronIcon name="music" size={16} />
				{#if isPlayingMusic}
					<span class="mj-tool-state-dot" aria-hidden="true"></span>
				{/if}
			</button>

			<button
				type="button"
				class="mj-tool-btn mj-sfx-btn"
				aria-label="切换杂货铺风铃与盖章轻音效"
				onclick={onToggleSfx}
			>
				<span class="mj-only-sfx-on" style="display:inline-flex"><MacaronIcon name="bell" size={15} /></span>
				<span class="mj-only-sfx-off" style="display:inline-flex"><MacaronIcon name="bell-off" size={15} /></span>
			</button>

			<button
				type="button"
				class="mj-tool-btn mj-theme-mode-btn"
				aria-label="切换亮色或暗夜手账模式"
				onclick={() => {
					playZakkaSfx("paper");
					onToggleDark();
				}}
			>
				<span class="mj-only-dark" style="display:inline-flex"><MacaronIcon name="sun" size={16} /></span>
				<span class="mj-only-light" style="display:inline-flex"><MacaronIcon name="moon" size={16} /></span>
			</button>

			<div class="mj-palette-wrap">
				<button
					type="button"
					class="mj-tool-btn mj-palette-btn"
					class:is-open={paletteOpen}
					aria-label="调整马卡龙强调色"
					aria-haspopup="menu"
					aria-expanded={paletteOpen}
					onclick={togglePalette}
				>
					<MacaronIcon name="palette" size={16} />
				</button>

				{#if paletteOpen}
					<div
						class="mj-menu-panel mj-palette-panel"
						class:is-up={menuPlacement === "up"}
						role="menu"
					>
						<span class="mj-tape mj-tape-lemon mj-panel-washi" aria-hidden="true"></span>
						<div class="mj-candy-body">
							<div class="mj-menu-section">
								<div class="mj-menu-head">
									{#each skinCopyVariants as entry (entry.variant)}
										<span
											data-part-slot="skinCopy"
											data-part-variant={entry.variant}
										>
											{entry.variant === "default" &&
											hydrated &&
											resolveMacaronPartVariant(themeRuntime.skin, "skinCopy") === "default"
												? (getMacaronSkinConfig(themeRuntime.skin).paletteHeading ?? "主题配色盒")
												: (entry.config.paletteHeading ?? "主题配色盒")}
										</span>
									{/each}
								</div>
								<div class="mj-palette-grid">
									{#each ACCENT_PRESETS as item (item.key)}
										<button
											type="button"
											class="mj-palette-chip"
											class:is-selected={activeAccent === item.key}
											style={`--chip-color:${item.color}`}
											onclick={() => {
												playZakkaSfx("sticker");
												onChangeAccent(item.key);
												paletteOpen = false;
											}}
										>
											<span class="mj-swatch" style={`background:${item.color}`}></span>
											<span class="mj-palette-name">{item.label}</span>
											{#if activeAccent === item.key}
												<span class="mj-palette-check"><MacaronIcon name="check" size={13} /></span>
											{/if}
										</button>
									{/each}
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>

			<SiteStyleSwitcher variant="macaron" placement={menuPlacement} />

			<button
				bind:this={mobileTriggerEl}
				type="button"
				class="v01-lace-btn mj-tool-btn mj-mobile-trigger"
				aria-label={mobileDrawerOpen ? "关闭导航菜单" : "展开导航菜单"}
				aria-expanded={mobileDrawerOpen}
				onclick={() => {
					if (mobileDrawerOpen) {
						dismissMobileDrawer();
					} else {
						openMobileDrawer(mobileTriggerEl);
					}
				}}
			>
				<MacaronIcon name={mobileDrawerOpen ? "close" : "menu"} size={18} />
			</button>
		</div>
	</nav>
</header>

<!-- 移动端抽屉导航 -->
{#if mobileDrawerOpen}
	<div
		use:portalToSiteOverlayLayer
		class="mj-drawer-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) dismissMobileDrawer();
		}}
	>
		<div
			bind:this={drawerEl}
			class="mj-drawer"
			role="dialog"
			aria-modal="true"
			aria-label="站点导航菜单"
			tabindex="-1"
		>
			<div class="mj-drawer-head">
				<div class="mj-drawer-brand">
					<img
						src={BRAND_LOGO_LOCKUP.src}
						alt={siteTitle}
						class="mj-drawer-brand-lockup"
						width="116"
						height="46"
						loading="lazy"
						decoding="async"
					/>
				</div>
				<button
					type="button"
					class="mj-soft-btn is-ghost mj-tool-btn"
					aria-label="关闭导航菜单"
					onclick={dismissMobileDrawer}
				>
					<MacaronIcon name="close" size={17} />
				</button>
			</div>

			<div class="mj-drawer-body">
				{#each navLinks as link (link.name)}
					{#if link.children && link.children.length > 0}
						<div class="mj-drawer-group">
							<div class="mj-drawer-group-title">
								{#if link.icon}
									<span class="mj-drawer-ico"><MacaronIcon name={link.icon} size={14} /></span>
								{/if}
								<span>{link.name}</span>
							</div>
							<div class="mj-drawer-grid">
								{#each link.children as child (child.name)}
									<a
										href={child.url}
										target={child.external ? "_blank" : undefined}
										rel={child.external ? "noopener noreferrer" : undefined}
										class="mj-drawer-chip"
										onclick={handleDrawerLinkClick}
									>
										<span class="mj-drawer-chip-label">
											{#if child.icon}
												<span class="mj-drawer-ico"><MacaronIcon name={child.icon} size={14} /></span>
											{/if}
											<span>{child.name}</span>
										</span>
										{#if child.external}
											<MacaronIcon name="external" size={12} />
										{/if}
									</a>
								{/each}
							</div>
						</div>
					{:else}
						<a
							href={link.url}
							target={link.external ? "_blank" : undefined}
							rel={link.external ? "noopener noreferrer" : undefined}
							class="mj-drawer-primary-link"
							onclick={handleDrawerLinkClick}
						>
							<span class="mj-drawer-primary-label">
								{#if link.icon}
									<span class="mj-drawer-ico"><MacaronIcon name={link.icon} size={16} /></span>
								{/if}
								<span>{link.name}</span>
							</span>
							{#if link.badge}
								<span class="mj-nav-badge">{link.badge}</span>
							{/if}
						</a>
					{/if}
				{/each}

				<!-- 移动端配色与轻音效切换 -->
				<div class="mj-drawer-prefs">
					<div class="mj-drawer-group-title">主题配色与音效</div>
					<div class="mj-drawer-accent-row">
						{#each ACCENT_PRESETS as item (item.key)}
							<button
								type="button"
								class="mj-drawer-swatch"
								class:is-selected={activeAccent === item.key}
								aria-label={`切换到${item.label}配色`}
								onclick={() => {
									playZakkaSfx("sticker");
									onChangeAccent(item.key);
								}}
							>
								<span style={`background:${item.color}`}></span>
							</button>
						{/each}
						<button
							type="button"
							class="mj-drawer-sfx-btn"
							onclick={onToggleSfx}
						>
							<span class="mj-only-sfx-on" style="display:inline-flex;align-items:center;gap:0.28rem">
								<MacaronIcon name="bell" size={14} />
								<span>音效开</span>
							</span>
							<span class="mj-only-sfx-off" style="display:inline-flex;align-items:center;gap:0.28rem">
								<MacaronIcon name="bell-off" size={14} />
								<span>静音</span>
							</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.mj-nav-sentinel {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 0;
		margin: 0;
		padding: 0;
		pointer-events: none;
		overflow: hidden;
	}

	.mj-navbar-wrap {
		position: sticky;
		top: 0;
		margin-top: 0;
		z-index: 65;
		width: 100%;
		background-color: var(--ui-panel-bg, var(--mj-paper));
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border-top: none;
		border-bottom: 1px solid var(--mj-border);
		box-shadow: 0 -4px 16px rgba(72, 42, 52, 0.04), 0 3px 10px rgba(72, 42, 52, 0.04);
		transition:
			box-shadow 0.22s ease,
			border-color 0.22s ease,
			background-color 0.22s ease;
	}

	.mj-navbar-wrap.is-pinned {
		border-bottom-color: var(--mj-border-strong);
		box-shadow: var(--mj-shadow-card);
	}

	.mj-navbar {
		max-width: 1460px;
		margin: 0 auto;
		height: var(--mj-nav-h);
		padding: 0 1rem;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
	}

	/* 左侧：一体化萌系看板娘 ×「冷汐的杂货铺」融合招牌 */
	.mj-brand-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.mj-brand-lockup {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		height: 3.35rem;
		padding: 0 0.48rem 0 0.14rem;
		border-radius: 10px;
		border: none;
		background: transparent;
		color: var(--mj-ink);
		box-shadow: none;
		cursor: pointer;
		transition:
			background-color 0.18s ease,
			color 0.18s ease,
			transform 0.2s var(--v01-ease);
	}

	.mj-brand-lockup:hover,
	.mj-brand-lockup:focus-visible,
	.mj-brand-lockup.is-open {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 56%, transparent);
		color: var(--mj-accent-ink);
		box-shadow: none;
	}

	.mj-brand-lockup:active {
		transform: translateY(1px) scale(0.97);
	}

	.mj-brand-lockup-img {
		--brand-y: -1.5px;
		display: block;
		height: 53px;
		width: auto;
		max-width: 164px;
		object-fit: contain;
		transform: translateY(var(--brand-y));
		filter: drop-shadow(0 2px 4px rgba(64, 42, 32, 0.14));
		user-select: none;
		-webkit-user-drag: none;
		transition: transform 0.24s cubic-bezier(0.22, 1.35, 0.36, 1);
	}

	.mj-brand-lockup:hover .mj-brand-lockup-img,
	.mj-brand-lockup.is-open .mj-brand-lockup-img {
		transform: translateY(var(--brand-y)) scale(1.035);
	}

	.mj-brand-caret {
		display: inline-flex;
		color: var(--mj-ink-3);
		margin-left: 0.02rem;
		transition: transform 0.2s ease, color 0.16s ease;
	}

	.mj-brand-caret.open {
		transform: rotate(180deg);
		color: var(--mj-accent-ink);
	}

	/* 中间导航：清爽圆角矩形无虚线标签（去胶囊） */
	.mj-nav-links {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.28rem;
	}

	.mj-nav-group {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.mj-nav-link {
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		height: 2.2rem;
		padding: 0 0.76rem;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.875rem;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		box-shadow: none;
		cursor: pointer;
		transition:
			color 0.18s ease,
			background-color 0.18s ease,
			transform 0.22s var(--v01-ease);
	}

	.mj-nav-links > :nth-child(2n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(2n) {
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
	}

	.mj-nav-links > :nth-child(3n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(3n) {
		--btn-ink: var(--mj-lemon-ink);
		--btn-soft: var(--mj-lemon-soft);
	}

	.mj-nav-links > :nth-child(5n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(5n) {
		--btn-ink: var(--mj-sky-ink);
		--btn-soft: var(--mj-sky-soft);
	}

	.mj-nav-link:hover,
	.mj-nav-link:focus-visible,
	.mj-nav-link.is-open {
		background-color: color-mix(in srgb, var(--btn-soft) 78%, var(--mj-paper));
		color: var(--btn-ink);
		transform: scale(1.025);
		box-shadow: none;
	}

	.mj-nav-link:active {
		transform: scale(0.97);
	}

	.mj-nav-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-ink-3);
		flex-shrink: 0;
		transition: color 0.16s ease;
	}

	.mj-nav-link:hover .mj-nav-ico,
	.mj-nav-link.is-open .mj-nav-ico,
	.mj-nav-link.is-active .mj-nav-ico {
		color: var(--btn-ink);
	}

	.mj-nav-links .mj-nav-link.is-active {
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-weight: 700;
		box-shadow: none;
	}

	.mj-nav-badge {
		font-size: 0.64rem;
		font-weight: 700;
		padding: 0.05rem 0.36rem;
		border-radius: 5px;
		border: none;
		background-color: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
		line-height: 1.35;
	}

	.mj-nav-caret {
		display: inline-flex;
		opacity: 0.72;
		transition: transform 0.2s ease;
	}

	.mj-nav-caret.open {
		transform: rotate(180deg);
	}

	/* =====================================================================
	   手账和纸胶带缝线便签下拉菜单（.mj-menu-panel）
	   告别呆板纯色覆盖：亚麻细网格纸面 + 内嵌平针虚线框 + 顶贴和纸胶带；
	   条目悬停/选中改用左侧书签条 + 底部刺绣虚线滑出 + 轻柔墨色变化
	   ===================================================================== */
	.mj-menu-panel {
		position: absolute;
		top: calc(100% + 0.72rem);
		left: 0;
		min-width: 12.6rem;
		padding-top: 6px;
		background: transparent;
		filter: drop-shadow(0 12px 24px rgba(68, 42, 38, 0.16));
		z-index: 80;
		overflow: visible;
		animation: mjDropDown 0.15s var(--v01-ease) both;
	}

	:global(html.dark) .mj-menu-panel {
		filter: drop-shadow(0 14px 30px rgba(6, 2, 12, 0.58));
	}

	/* 隐形悬停桥梁，防滑向下拉菜单途中闪关 */
	.mj-menu-panel::before {
		content: "";
		position: absolute;
		left: -6px;
		right: -6px;
		top: -0.95rem;
		height: 1.15rem;
	}

	.mj-menu-panel.is-up {
		top: auto;
		bottom: calc(100% + 0.72rem);
		animation: mjDropUp 0.18s var(--v01-ease);
	}

	.mj-menu-panel.is-up::before {
		top: auto;
		bottom: -0.95rem;
	}

	.mj-panel-washi {
		top: -2px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.5deg);
		width: 56px;
		height: 14px;
		z-index: 4;
	}

	.mj-candy-body {
		position: relative;
		border-radius: 13px;
		border: 1px solid var(--mj-border-strong);
		background-color: var(--mj-paper);
		background-image: var(--v01-linen-weave);
		background-size: 18px 18px;
		padding-top: 0.25rem;
	}

	/* 内嵌平针虚线手账框（与 Hero 四角虚线框、评论锁边布条一脉相承） */
	.mj-candy-body::before {
		content: "";
		position: absolute;
		inset: 5px;
		border-radius: 9px;
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 26%, var(--mj-border-strong));
		pointer-events: none;
		z-index: 0;
	}

	.mj-site-panel {
		width: 13.8rem;
	}

	.mj-menu-section {
		position: relative;
		z-index: 1;
		padding: 0.56rem 0.74rem 0.68rem;
	}

	.mj-nav-dropdown {
		left: 50%;
		transform: translateX(-50%);
		min-width: 11.8rem;
		animation: mjDropDownC 0.14s var(--v01-ease) both;
	}

	.mj-nav-dropdown::before {
		content: "";
		position: absolute;
		top: -12px;
		left: 0;
		right: 0;
		height: 14px;
	}

	.mj-nav-dropdown.is-up {
		animation: mjDropUpC 0.14s var(--v01-ease) both;
	}

	.mj-nav-dropdown.is-up::before {
		top: auto;
		bottom: -12px;
		height: 14px;
	}

	@keyframes mjDropDown {
		from { opacity: 0; transform: translateY(-5px) scale(0.97); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}
	@keyframes mjDropUp {
		from { opacity: 0; transform: translateY(5px) scale(0.97); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}
	@keyframes mjDropDownC {
		from { opacity: 0; transform: translate(-50%, -5px) scale(0.97); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}
	@keyframes mjDropUpC {
		from { opacity: 0; transform: translate(-50%, 5px) scale(0.97); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	.mj-menu-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.08rem 0.3rem 0.42rem;
		margin-bottom: 0.38rem;
		border-bottom: 1px solid var(--mj-border);
		font-family: var(--mj-font-display);
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.mj-menu-list {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
	}

	.mj-menu-list.is-dropdown {
		padding: 0.56rem 0.66rem 0.62rem;
	}

	/* 菜单条目：告别普通纯色块覆盖！左侧书签丝带标 + 底部刺绣绣线 + 柔雅墨色推进 */
	.mj-menu-item {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		padding: 0.44rem 0.62rem 0.48rem 0.78rem;
		border-radius: 7px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		text-decoration: none;
		box-shadow: none;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
	}

	/* 左侧细书签条 */
	.mj-menu-item::before {
		content: "";
		position: absolute;
		left: 3px;
		top: 50%;
		width: 3px;
		height: 54%;
		border-radius: 999px;
		background: var(--mj-accent);
		transform: translateY(-50%) scaleY(0);
		opacity: 0;
		transition: transform 0.22s cubic-bezier(0.34, 1.48, 0.64, 1), opacity 0.16s ease;
	}

	.mj-menu-label {
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
		min-width: 0;
		transition: transform 0.2s var(--v01-ease);
	}

	.mj-menu-text {
		position: relative;
		padding-bottom: 4px;
	}

	/* 文本下方纤细刺绣平针+十字绣线 */
	.mj-menu-text::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 5px;
		background-image: var(--ui-wave-accent, var(--v01-wave-accent));
		background-repeat: repeat-x;
		background-size: 15px 5px;
		clip-path: inset(0 100% 0 0);
		opacity: 0.88;
		pointer-events: none;
		transition: clip-path 0.34s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mj-menu-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-ink-3);
		flex-shrink: 0;
		transition: color 0.16s ease;
	}

	.mj-menu-item:hover:not(.is-disabled),
	.mj-menu-item:focus-visible:not(.is-disabled) {
		color: var(--mj-accent-ink);
	}

	.mj-menu-item:hover:not(.is-disabled)::before,
	.mj-menu-item:focus-visible:not(.is-disabled)::before,
	.mj-menu-item.is-current::before {
		transform: translateY(-50%) scaleY(1);
		opacity: 1;
	}

	.mj-menu-item:hover:not(.is-disabled) .mj-menu-label,
	.mj-menu-item:focus-visible:not(.is-disabled) .mj-menu-label {
		transform: translateX(3px);
	}

	.mj-menu-item:hover:not(.is-disabled) .mj-menu-text::after,
	.mj-menu-item:focus-visible:not(.is-disabled) .mj-menu-text::after {
		clip-path: inset(0 0% 0 0);
	}

	.mj-menu-item:hover:not(.is-disabled) .mj-menu-ico,
	.mj-menu-item.is-current .mj-menu-ico {
		color: var(--mj-accent-ink);
	}

	/* 选中态：虚线细边框 + 极浅纸色洗光 + 右侧小印记（绝非整块纯色糊底） */
	.mj-menu-item.is-current {
		border-color: color-mix(in srgb, var(--mj-accent) 46%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 28%, transparent);
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.mj-menu-current-dot {
		width: 6px;
		height: 6px;
		border-radius: 75% 15% 75% 15%;
		background: var(--mj-accent);
		flex-shrink: 0;
	}

	.mj-menu-current-chip {
		padding: 0.04rem 0.36rem;
		border-radius: 5px;
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 52%, var(--mj-border));
		font-size: 0.64rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.mj-menu-item.is-disabled {
		opacity: 0.52;
		cursor: not-allowed;
	}

	.mj-menu-tag {
		font-size: 0.67rem;
		padding: 0.06rem 0.38rem;
		border-radius: 5px;
		border: 1px dashed var(--mj-border-strong);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-3);
	}

	.mj-menu-ext {
		display: inline-flex;
		opacity: 0.72;
		transition: opacity 0.16s ease, transform 0.18s var(--v01-ease);
	}

	.mj-menu-item:hover .mj-menu-ext {
		opacity: 1;
		transform: translate(1px, -1px);
	}

	/* 右侧圆形虚线小工具键：鼠标悬停完全静止，仅点击时触发清脆单次弹跳反馈 */
	.mj-tools {
		display: flex;
		align-items: center;
		gap: 0.44rem;
	}

	.mj-tool-btn {
		--btn-accent: var(--mj-accent);
		--btn-ink: var(--mj-accent-ink);
		--btn-soft: var(--mj-accent-soft);
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.24rem;
		height: 2.24rem;
		padding: 0;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-stitch-card);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		box-shadow: none;
		cursor: pointer;
		transition:
			transform 0.14s var(--v01-ease),
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-search-icon-btn {
		--btn-accent: var(--mj-pink);
		--btn-ink: var(--mj-pink-ink);
		--btn-soft: var(--mj-pink-soft);
	}

	.mj-music-btn {
		--btn-accent: var(--mj-mint);
		--btn-ink: var(--mj-mint-ink);
		--btn-soft: var(--mj-mint-soft);
	}

	.mj-sfx-btn {
		--btn-accent: var(--mj-lemon);
		--btn-ink: var(--mj-lemon-ink);
		--btn-soft: var(--mj-lemon-soft);
	}

	.mj-theme-mode-btn {
		--btn-accent: var(--mj-sky);
		--btn-ink: var(--mj-sky-ink);
		--btn-soft: var(--mj-sky-soft);
	}

	.mj-palette-btn {
		--btn-accent: var(--mj-lavender);
		--btn-ink: var(--mj-lavender-ink);
		--btn-soft: var(--mj-lavender-soft);
	}

	.mj-tool-btn :global(svg) {
		position: relative;
		z-index: 1;
		transition: transform 0.24s cubic-bezier(0.22, 1.35, 0.36, 1);
	}

	/* 悬停时圆环变清晰点线 + 柔彩提亮，激活态（播放中/开启音效/已展开）保留柔和静态提示 */
	.mj-tool-btn:hover,
	.mj-tool-btn:focus-visible {
		border-style: dotted;
		border-width: 2px;
		border-color: var(--btn-accent);
		background-color: color-mix(in srgb, var(--btn-soft) 66%, var(--mj-paper));
		color: var(--btn-ink);
		transform: scale(1.05);
	}

	.mj-tool-btn.is-playing,
	.mj-tool-btn.is-open {
		border-color: var(--btn-accent);
		background-color: color-mix(in srgb, var(--btn-soft) 56%, var(--mj-paper));
		color: var(--btn-ink);
	}

	/* 点击瞬间利落的按压下沉手感 */
	.mj-tool-btn:active {
		transform: translateY(1.5px) scale(0.92);
		transition-duration: 0.08s;
	}

	/* 5 枚按钮各自的悬停微动画（单次灵动触发，音乐播放态绝不无限晃动） */
	.mj-search-icon-btn:hover :global(svg),
	.mj-search-icon-btn:focus-visible :global(svg) {
		animation: mjNavSearchPeek 0.44s cubic-bezier(0.22, 1.4, 0.36, 1);
	}

	.mj-music-btn:hover :global(svg),
	.mj-music-btn:focus-visible :global(svg) {
		animation: mjNavNoteHop 0.48s cubic-bezier(0.22, 1.4, 0.36, 1);
	}

	.mj-sfx-btn:hover :global(svg),
	.mj-sfx-btn:focus-visible :global(svg) {
		transform-origin: 50% 18%;
		animation: mjNavBellSwing 0.52s ease;
	}

	.mj-theme-mode-btn:hover :global(svg),
	.mj-theme-mode-btn:focus-visible :global(svg) {
		transform: rotate(24deg) scale(1.1);
	}

	.mj-palette-btn:hover :global(svg),
	.mj-palette-btn:focus-visible :global(svg) {
		animation: mjNavPaletteTilt 0.46s cubic-bezier(0.22, 1.4, 0.36, 1);
	}

	@keyframes mjNavSearchPeek {
		0% { transform: scale(1) rotate(0deg); }
		45% { transform: scale(1.14) rotate(-14deg); }
		100% { transform: scale(1.06) rotate(-6deg); }
	}

	@keyframes mjNavNoteHop {
		0% { transform: translateY(0) rotate(0deg); }
		32% { transform: translateY(-2.5px) rotate(-12deg) scale(1.1); }
		66% { transform: translateY(0.5px) rotate(8deg) scale(1.04); }
		100% { transform: translateY(0) rotate(0deg); }
	}

	@keyframes mjNavBellSwing {
		0% { transform: rotate(0deg); }
		22% { transform: rotate(15deg); }
		46% { transform: rotate(-13deg); }
		70% { transform: rotate(7deg); }
		100% { transform: rotate(0deg); }
	}

	@keyframes mjNavPaletteTilt {
		0% { transform: rotate(0deg) scale(1); }
		45% { transform: rotate(-16deg) scale(1.12); }
		100% { transform: rotate(-8deg) scale(1.06); }
	}

	/* 音乐播放中仅以右下角一枚安静薄荷小圆点提示，零持续晃动 */
	.mj-tool-state-dot {
		position: absolute;
		right: 4px;
		bottom: 4px;
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--mj-mint);
		pointer-events: none;
	}

	.mj-palette-wrap {
		position: relative;
	}

	.mj-palette-panel {
		left: auto;
		right: 0;
		width: 14.2rem;
	}

	.mj-palette-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.22rem;
	}

	/* 配色条同样采用左侧色标 + 虚线描边，彻底去掉平庸纯色覆盖 */
	.mj-palette-chip {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.42rem 0.6rem 0.42rem 0.72rem;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		font-size: 0.82rem;
		font-weight: 600;
		box-shadow: none;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease;
	}

	.mj-palette-chip::before {
		content: "";
		position: absolute;
		left: 3px;
		top: 50%;
		width: 3px;
		height: 52%;
		border-radius: 999px;
		background: var(--chip-color, var(--mj-accent));
		transform: translateY(-50%) scaleY(0);
		opacity: 0;
		transition: transform 0.22s cubic-bezier(0.34, 1.48, 0.64, 1), opacity 0.16s ease;
	}

	.mj-palette-name {
		transition: transform 0.18s var(--v01-ease);
	}

	.mj-palette-chip:hover,
	.mj-palette-chip:focus-visible {
		border-color: color-mix(in srgb, var(--chip-color, var(--mj-accent)) 45%, var(--mj-border));
		color: var(--mj-ink);
	}

	.mj-palette-chip:hover::before,
	.mj-palette-chip:focus-visible::before,
	.mj-palette-chip.is-selected::before {
		transform: translateY(-50%) scaleY(1);
		opacity: 1;
	}

	.mj-palette-chip:hover .mj-palette-name {
		transform: translateX(2px);
	}

	.mj-palette-chip.is-selected {
		border-color: color-mix(in srgb, var(--chip-color, var(--mj-accent)) 62%, var(--mj-border-strong));
		background-color: color-mix(in srgb, var(--chip-color, var(--mj-accent)) 12%, transparent);
		color: var(--mj-ink);
		font-weight: 700;
	}

	.mj-palette-check {
		margin-left: auto;
		display: inline-flex;
	}

	.mj-swatch {
		width: 0.85rem;
		height: 0.85rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-paper);
		box-shadow: 0 0 0 1px rgba(57, 47, 45, 0.2);
	}

	.mj-mobile-trigger {
		display: none;
	}

	/* 移动端抽屉 */
	.mj-drawer-backdrop {
		position: fixed;
		inset: 0;
		z-index: 1050;
		background: rgba(34, 24, 28, 0.36);
		display: flex;
		justify-content: flex-end;
	}

	.mj-drawer {
		width: min(88vw, 22rem);
		height: 100%;
		background-color: var(--mj-paper);
		background-image: var(--v01-paper-grain);
		background-size: 180px 180px;
		border-left: 1px solid var(--mj-border-strong);
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
	}

	.mj-drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.85rem 1rem;
		border-bottom: 1px solid var(--mj-border);
		background-color: var(--mj-paper-warm);
	}

	.mj-drawer-brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--mj-font-display);
		font-weight: 700;
	}

	.mj-drawer-brand img,
	.mj-drawer-brand-lockup {
		height: 44px;
		width: auto;
		max-width: 148px;
		object-fit: contain;
		filter: drop-shadow(0 2px 3px rgba(64, 42, 32, 0.14));
	}

	.mj-drawer-body {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.mj-drawer-primary-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.7rem 0.85rem;
		border-radius: 12px;
		background-color: var(--mj-paper);
		border: 1px solid var(--mj-border);
		color: var(--mj-ink);
		font-weight: 600;
		text-decoration: none;
		transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease;
	}

	.mj-drawer-primary-link:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-drawer-primary-label,
	.mj-drawer-chip-label {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
	}

	.mj-drawer-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.mj-drawer-group-title {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-ink-3);
		margin-bottom: 0.45rem;
	}

	.mj-drawer-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.45rem;
	}

	.mj-drawer-chip {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.55rem 0.7rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border);
		background-color: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 500;
		text-decoration: none;
		transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease;
	}

	.mj-drawer-chip:hover {
		border-color: color-mix(in srgb, var(--mj-accent) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		color: var(--mj-accent-ink);
	}

	.mj-drawer-prefs {
		margin-top: 0.35rem;
		padding-top: 0.85rem;
		border-top: 1px solid var(--mj-border);
	}

	.mj-drawer-accent-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.mj-drawer-swatch {
		width: 1.95rem;
		height: 1.95rem;
		border-radius: 999px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		box-shadow: none;
		cursor: pointer;
		transition: border-color 0.18s ease, background-color 0.18s ease;
	}

	.mj-drawer-swatch:hover,
	.mj-drawer-swatch.is-selected {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--mj-paper));
		box-shadow: none;
	}

	.mj-drawer-swatch span {
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
	}

	.mj-drawer-sfx-btn {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		height: 1.95rem;
		padding: 0 0.7rem;
		border-radius: 8px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.76rem;
		font-weight: 600;
		box-shadow: none;
		cursor: pointer;
		transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease;
	}

	.mj-drawer-sfx-btn:hover {
		border-color: color-mix(in srgb, var(--mj-mint) 48%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-mint-soft) 72%, var(--mj-paper));
		color: var(--mj-mint-ink);
	}

	@media (max-width: 1120px) {
		.mj-nav-links {
			display: none;
		}
		.mj-mobile-trigger {
			display: inline-flex;
		}
		.mj-tools {
			grid-column: 3;
		}
	}

	@media (max-width: 680px) {
		.mj-navbar {
			height: 58px;
			padding: 0 0.6rem;
			gap: 0.35rem;
		}
		.mj-tools {
			gap: 0.28rem;
		}
		.mj-palette-wrap,
		.mj-sfx-btn {
			display: none;
		}
		.mj-tool-btn {
			width: 2.02rem;
			height: 2.02rem;
		}
		.mj-brand-lockup {
			height: 2.75rem;
		}
		.mj-brand-lockup-img {
			--brand-y: -1px;
			height: 44px;
			max-width: 132px;
		}
	}
</style>