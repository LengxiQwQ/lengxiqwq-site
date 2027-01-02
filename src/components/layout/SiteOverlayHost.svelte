<script lang="ts">
import { onMount, tick } from "svelte";
import MacaronSearchModal from "@/components/home-themes/macaron/MacaronSearchModal.svelte";
import { shellDataStore } from "@/components/home-themes/services/shellDataStore.svelte";
import { retainThemeEnvSync } from "@/components/home-themes/services/themeRuntime.svelte";
import { DARK_MODE, LIGHT_MODE, SYSTEM_MODE } from "@/constants/constants";
import { hasActiveBlockingModal } from "@/core/overlayCoordinator";
import {
	getSiteChromeInertCount,
	SITE_CLOSE_OVERLAYS_EVENT,
	SITE_COLOR_MODE_OVERLAY_EVENT,
} from "@/core/siteActions";
import {
	closeSiteOverlaySearch,
	siteOverlayState,
} from "@/core/siteOverlayState.svelte";
import {
	ensureSiteHostAdapterRegistered,
	retainHostDocumentLifecycle,
} from "@/layouts/siteHostAdapter";
import type { SiteProject } from "@/themes/contracts";
import type { LIGHT_DARK_MODE } from "@/types/config";
import { getStoredTheme, setTheme } from "@/utils/setting-utils";

interface Props {
	projects?: SiteProject[];
}

let { projects = [] }: Props = $props();

let colorModeOpen = $state(false);
let colorModeValue = $state<LIGHT_DARK_MODE>(LIGHT_MODE);
let colorModeTrigger: HTMLElement | null = null;
let colorModePanelEl: HTMLDivElement | null = $state(null);
let colorModeTop = $state(60);
let colorModeRight = $state(12);

const resolvedProjects = $derived(
	projects.length > 0 ? projects : (shellDataStore.data?.projects ?? []),
);

function isElementVisible(
	el: HTMLElement | null | undefined,
): el is HTMLElement {
	if (
		!el?.isConnected ||
		typeof window === "undefined" ||
		el.closest("[inert]")
	) {
		return false;
	}
	const style = window.getComputedStyle(el);
	return (
		style.display !== "none" &&
		style.visibility !== "hidden" &&
		el.getClientRects().length > 0
	);
}

function closeColorModeOverlay(restoreFocus = false) {
	if (!colorModeOpen) return;
	const activeWasInside =
		typeof document !== "undefined" &&
		document.activeElement instanceof HTMLElement &&
		Boolean(colorModePanelEl?.contains(document.activeElement));
	colorModeOpen = false;
	const trigger = colorModeTrigger;
	colorModeTrigger = null;
	if (
		trigger?.isConnected &&
		trigger.hasAttribute("aria-expanded") &&
		!trigger.hasAttribute("data-floating-panel-no-expanded")
	) {
		trigger.setAttribute("aria-expanded", "false");
	}
	if (restoreFocus && isElementVisible(trigger)) {
		trigger.focus({ preventScroll: true });
		return;
	}
	if (activeWasInside && document.activeElement instanceof HTMLElement) {
		document.activeElement.blur();
	}
}

function selectColorMode(mode: LIGHT_DARK_MODE) {
	colorModeValue = mode;
	setTheme(mode);
	closeColorModeOverlay(true);
}

onMount(() => {
	ensureSiteHostAdapterRegistered();
	const releaseHostLifecycle = retainHostDocumentLifecycle();
	const releaseEnv = retainThemeEnvSync();
	colorModeValue = getStoredTheme();

	const onOpenColorMode = (event: Event) => {
		const detail = (event as CustomEvent<{ triggerEl?: HTMLElement | null }>)
			.detail;
		const nextOpen = !colorModeOpen;
		if (!nextOpen) {
			closeColorModeOverlay(true);
			return;
		}
		colorModeValue = getStoredTheme();
		colorModeTrigger = detail?.triggerEl ?? null;
		if (colorModeTrigger?.isConnected && typeof window !== "undefined") {
			const rect = colorModeTrigger.getBoundingClientRect();
			if (rect.width > 0 || rect.height > 0) {
				colorModeTop = Math.max(8, Math.round(rect.bottom + 8));
				colorModeRight = Math.max(
					8,
					Math.round(window.innerWidth - rect.right),
				);
			} else {
				colorModeTop = 60;
				colorModeRight = 12;
			}
		} else {
			colorModeTop = 60;
			colorModeRight = 12;
		}
		colorModeOpen = true;
		if (
			colorModeTrigger?.isConnected &&
			colorModeTrigger.hasAttribute("aria-expanded") &&
			!colorModeTrigger.hasAttribute("data-floating-panel-no-expanded")
		) {
			colorModeTrigger.setAttribute("aria-expanded", "true");
		}
		void tick().then(() => {
			if (
				!colorModeOpen ||
				hasActiveBlockingModal(document) ||
				getSiteChromeInertCount() > 0 ||
				siteOverlayState.searchOpen
			) {
				return;
			}
			const firstBtn =
				colorModePanelEl?.querySelector<HTMLButtonElement>("button");
			firstBtn?.focus({ preventScroll: true });
		});
	};

	const onCloseAll = (event: Event) => {
		const detail = (event as CustomEvent<{ exceptPanelId?: string }>).detail;
		if (detail?.exceptPanelId !== "site-color-mode") {
			closeColorModeOverlay(false);
		}
	};

	const onPointerDown = (event: PointerEvent) => {
		if (!colorModeOpen) return;
		const target = event.target as Node | null;
		if (!target) return;
		const skipTriggerToggle =
			Boolean(colorModeTrigger?.contains(target)) &&
			!colorModeTrigger?.hasAttribute("data-floating-panel-no-expanded");
		if (colorModePanelEl?.contains(target) || skipTriggerToggle) {
			return;
		}
		closeColorModeOverlay(false);
	};

	const onKeydown = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || !colorModeOpen) return;
		if (
			event.defaultPrevented ||
			event.isComposing ||
			hasActiveBlockingModal(document) ||
			getSiteChromeInertCount() > 0 ||
			siteOverlayState.searchOpen
		) {
			return;
		}
		event.preventDefault();
		closeColorModeOverlay(true);
	};

	const onResize = () => {
		if (!colorModeOpen || !colorModeTrigger) return;
		if (!isElementVisible(colorModeTrigger)) {
			closeColorModeOverlay(false);
			return;
		}
		const rect = colorModeTrigger.getBoundingClientRect();
		if (rect.width > 0 || rect.height > 0) {
			colorModeTop = Math.max(8, Math.round(rect.bottom + 8));
			colorModeRight = Math.max(8, Math.round(window.innerWidth - rect.right));
		}
	};

	const onSwupReplace = () => {
		closeColorModeOverlay(false);
	};

	window.addEventListener(SITE_COLOR_MODE_OVERLAY_EVENT, onOpenColorMode);
	window.addEventListener(SITE_CLOSE_OVERLAYS_EVENT, onCloseAll);
	window.addEventListener("resize", onResize, { passive: true });
	document.addEventListener("pointerdown", onPointerDown);
	document.addEventListener("keydown", onKeydown);
	document.addEventListener("swup:content:replace", onSwupReplace);

	return () => {
		releaseHostLifecycle();
		releaseEnv();
		window.removeEventListener(SITE_COLOR_MODE_OVERLAY_EVENT, onOpenColorMode);
		window.removeEventListener(SITE_CLOSE_OVERLAYS_EVENT, onCloseAll);
		window.removeEventListener("resize", onResize);
		document.removeEventListener("pointerdown", onPointerDown);
		document.removeEventListener("keydown", onKeydown);
		document.removeEventListener("swup:content:replace", onSwupReplace);
	};
});
</script>

<!-- 独立于顶栏/页脚的全站搜索弹窗（在 /chat/ 工作区与所有页面均可用，绝不被隐藏父层吞掉） -->
<MacaronSearchModal
	open={siteOverlayState.searchOpen}
	posts={shellDataStore.data?.posts ?? []}
	projects={resolvedProjects}
	onClose={closeSiteOverlaySearch}
/>

<!-- 独立全站明暗模式浮层菜单（聊天室/手账/任意页按统一动作打开，支持 Esc 与焦点归还） -->
{#if colorModeOpen}
	<div
		bind:this={colorModePanelEl}
		id="site-color-mode-overlay"
		class="site-color-mode-overlay"
		style={`top:${colorModeTop}px;right:${colorModeRight}px`}
		role="menu"
		aria-label="选择明暗模式"
	>
		<button
			type="button"
			role="menuitemradio"
			aria-checked={colorModeValue === LIGHT_MODE}
			class="site-cm-item"
			class:is-active={colorModeValue === LIGHT_MODE}
			onclick={() => selectColorMode(LIGHT_MODE)}
		>
			亮色模式
		</button>
		<button
			type="button"
			role="menuitemradio"
			aria-checked={colorModeValue === DARK_MODE}
			class="site-cm-item"
			class:is-active={colorModeValue === DARK_MODE}
			onclick={() => selectColorMode(DARK_MODE)}
		>
			暗色模式
		</button>
		<button
			type="button"
			role="menuitemradio"
			aria-checked={colorModeValue === SYSTEM_MODE}
			class="site-cm-item"
			class:is-active={colorModeValue === SYSTEM_MODE}
			onclick={() => selectColorMode(SYSTEM_MODE)}
		>
			跟随系统
		</button>
	</div>
{/if}

<!-- 全站唯一 Toast 提示层（流萤、手账、聊天室所有主题下 100% 可见，零叠层重复） -->
{#if siteOverlayState.toastMessage}
	<div class="site-global-toast" role="status" aria-live="polite">
		{siteOverlayState.toastMessage}
	</div>
{/if}

<style>
	.site-color-mode-overlay {
		position: fixed;
		z-index: 165;
		min-width: 8.5rem;
		padding: 0.4rem;
		border-radius: 12px;
		border: 1px solid var(--site-border-strong, var(--skin-line, rgba(148, 163, 184, 0.34)));
		background-color: var(--site-surface, var(--skin-surface, var(--float-panel-bg, #ffffff)));
		color: var(--site-ink, var(--skin-text, inherit));
		box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.site-cm-item {
		width: 100%;
		text-align: left;
		padding: 0.48rem 0.72rem;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		font-size: 0.84rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.site-cm-item:hover,
	.site-cm-item:focus-visible {
		background-color: var(--site-accent-soft, var(--skin-accent-soft, rgba(148, 163, 184, 0.18)));
		color: var(--site-accent-ink, var(--skin-accent, var(--primary)));
	}

	.site-cm-item.is-active {
		background-color: var(--site-accent-soft, var(--skin-accent-soft, rgba(148, 163, 184, 0.22)));
		color: var(--site-accent-ink, var(--skin-accent, var(--primary)));
	}

	.site-global-toast {
		position: fixed;
		left: 50%;
		bottom: 1.65rem;
		transform: translateX(-50%);
		z-index: 210;
		padding: 0.56rem 1.08rem;
		border-radius: 10px;
		border: 1px solid var(--site-border-strong, var(--skin-line, rgba(148, 163, 184, 0.36)));
		background-color: var(--site-surface, var(--skin-surface, var(--float-panel-bg, #ffffff)));
		background-image: var(--ui-paper-grain, none);
		background-size: 180px 180px;
		color: var(--site-ink, var(--skin-text, inherit));
		font-size: 0.84rem;
		font-weight: 600;
		box-shadow: var(--site-shadow-float, 0 10px 26px rgba(15, 23, 42, 0.18));
		max-width: calc(100vw - 2rem);
		text-align: center;
	}
</style>
