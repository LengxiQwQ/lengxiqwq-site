<script lang="ts">
import { onMount } from "svelte";
import { hasActiveBlockingModal } from "@/core/overlayCoordinator";
import { getCommittedPathname } from "@/core/selectionStore";
import { getSiteChromeInertCount, siteActions } from "@/core/siteActions";
import { isDevThemesEnabledInBrowser } from "@/themes/dev/runtimeRegistry";
import {
	DEFAULT_HOME_THEME,
	getRuntimeThemeOptions,
	getSelectableThemes,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEMES,
	type HomeThemeId,
	preloadThemeComponent,
} from "./registry";
import { hasAdaptedSubpages, isCustomThemeRoute } from "./routes";
import { getStoredHomeTheme } from "./state";

interface Props {
	variant?: "classic" | "macaron" | "chat";
	placement?: "down" | "up";
}

let { variant = "macaron", placement = "down" }: Props = $props();

let activeTheme = $state<HomeThemeId>(DEFAULT_HOME_THEME);
let isOpen = $state(false);
let effectivePlacement = $state<"down" | "up">("down");
let mobileTopPx = $state(56);
let mobileBottomPx = $state(56);
let switchingTo = $state<HomeThemeId | null>(null);
let onAdaptedRoute = $state(true);
let showDevSamples = $state(false);
let rootEl: HTMLDivElement | null = $state(null);
let triggerBtnEl: HTMLButtonElement | null = $state(null);
let popoverEl: HTMLDivElement | null = $state(null);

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

function isSearchOverlayOpen(): boolean {
	if (typeof document === "undefined") return false;
	return isElementVisible(
		document.querySelector<HTMLElement>(".mj-search-overlay"),
	);
}

const visibleThemes = $derived(getSelectableThemes(showDevSamples));
const buttonFaces = $derived(
	import.meta.env.DEV ? getRuntimeThemeOptions(true) : HOME_THEMES,
);

function portalOnMobile(node: HTMLDivElement) {
	let portalTarget: HTMLElement | null = null;
	if (typeof window !== "undefined" && window.innerWidth <= 640) {
		portalTarget =
			document.getElementById("site-overlay-layer") ?? document.body;
		portalTarget.appendChild(node);
	}
	return {
		destroy() {
			if (portalTarget && node.parentNode === portalTarget) {
				node.remove();
			}
		},
	};
}

const adaptedSubpagesExist = hasAdaptedSubpages();

function preloadOtherThemes() {
	for (const item of visibleThemes) {
		if (
			item.id !== activeTheme &&
			(item.chromeHost === "persistent-slots" ||
				Boolean(item.skinLoader) ||
				Boolean(item.chromeSlotLoader))
		) {
			preloadThemeComponent(item.id);
		}
	}
}

function computeSafePlacement(): "down" | "up" {
	if (!rootEl || typeof window === "undefined") return placement;
	const rect = rootEl.getBoundingClientRect();
	const spaceBelow = window.innerHeight - rect.bottom;
	const spaceAbove = rect.top;
	if (placement === "up") {
		return spaceAbove >= 300 || spaceAbove > spaceBelow ? "up" : "down";
	}
	return spaceBelow < 300 && spaceAbove > spaceBelow ? "up" : "down";
}

function syncState() {
	activeTheme = getStoredHomeTheme();
	showDevSamples = isDevThemesEnabledInBrowser();
	if (typeof window !== "undefined") {
		onAdaptedRoute = isCustomThemeRoute(getCommittedPathname());
	}
}

async function selectTheme(id: HomeThemeId) {
	if (id === activeTheme) {
		isOpen = false;
		// 仍走统一选择动作，确保软导航途中重新点选当前主题能推进本地意图并剥离过时冲突 ?theme=
		void siteActions.selectTheme(id);
		return;
	}
	switchingTo = id;
	isOpen = false;
	try {
		const result = await siteActions.selectTheme(id);
		if (result.status === "failed") {
			siteActions.showToast("主题资源加载失败，已保留当前主题");
		}
	} finally {
		switchingTo = null;
		activeTheme = getStoredHomeTheme();
	}
}

function toggleMenu() {
	const next = !isOpen;
	if (next) {
		siteActions.closeAllOverlays("site-style-switcher");
		preloadOtherThemes();
		effectivePlacement = computeSafePlacement();
		if (rootEl && typeof window !== "undefined") {
			const rect = rootEl.getBoundingClientRect();
			mobileTopPx = Math.max(8, Math.round(rect.bottom + 8));
			mobileBottomPx = Math.max(
				8,
				Math.round(window.innerHeight - rect.top + 8),
			);
		}
		if (typeof window !== "undefined") {
			window.dispatchEvent(
				new CustomEvent("mj:style-switcher-open", {
					detail: { source: rootEl },
				}),
			);
		}
	}
	isOpen = next;
}

onMount(() => {
	syncState();

	const handleThemeChange = (e: Event) => {
		const detail = (e as CustomEvent<{ themeId?: HomeThemeId }>).detail;
		if (detail?.themeId) {
			activeTheme = detail.themeId;
		} else {
			syncState();
		}
	};

	const handleForceClose = () => {
		isOpen = false;
	};

	const handleSiblingOpen = (e: Event) => {
		const source = (e as CustomEvent<{ source?: HTMLElement | null }>).detail
			?.source;
		if (source !== rootEl) {
			isOpen = false;
		}
	};

	const handleOutside = (e: PointerEvent) => {
		if (!isOpen || !rootEl) return;
		const target = e.target as Node;
		if (!rootEl.contains(target) && !popoverEl?.contains(target)) {
			isOpen = false;
		}
	};

	const handleKeydown = (e: KeyboardEvent) => {
		if (
			e.key !== "Escape" ||
			!isOpen ||
			e.defaultPrevented ||
			e.isComposing ||
			hasActiveBlockingModal(document) ||
			getSiteChromeInertCount() > 0 ||
			isSearchOverlayOpen()
		) {
			return;
		}
		e.preventDefault();
		isOpen = false;
		if (isElementVisible(triggerBtnEl)) {
			triggerBtnEl.focus({ preventScroll: true });
		}
	};

	const handleSwupReplace = () => {
		isOpen = false;
		syncState();
	};

	const handleResize = () => {
		if (isOpen) {
			const focusInside =
				typeof document !== "undefined" &&
				document.activeElement instanceof HTMLElement &&
				Boolean(popoverEl?.contains(document.activeElement));
			isOpen = false;
			if (focusInside) {
				if (isElementVisible(triggerBtnEl)) {
					triggerBtnEl.focus({ preventScroll: true });
				} else if (document.activeElement instanceof HTMLElement) {
					document.activeElement.blur();
				}
			}
		}
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, handleThemeChange);
	window.addEventListener("mj:close-style-switcher", handleForceClose);
	window.addEventListener("mj:style-switcher-open", handleSiblingOpen);
	window.addEventListener("resize", handleResize, { passive: true });
	document.addEventListener("pointerdown", handleOutside);
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:content:replace", handleSwupReplace);

	return () => {
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, handleThemeChange);
		window.removeEventListener("mj:close-style-switcher", handleForceClose);
		window.removeEventListener("mj:style-switcher-open", handleSiblingOpen);
		window.removeEventListener("resize", handleResize);
		document.removeEventListener("pointerdown", handleOutside);
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:content:replace", handleSwupReplace);
	};
});
</script>

<div class="site-style-switcher" class:is-classic={variant === "classic"} class:is-macaron={variant === "macaron"} class:is-chat={variant === "chat"} bind:this={rootEl}>
	<button
		bind:this={triggerBtnEl}
		type="button"
		class={variant === "classic"
			? "btn-plain scale-animation rounded-lg h-11 w-11 flex items-center justify-center active:scale-90"
			: variant === "chat"
				? "chat-style-switcher-btn"
				: "ui-btn mj-v01-switcher-btn"}
		data-variant={variant === "macaron" ? "stitched" : undefined}
		class:is-open={isOpen}
		aria-haspopup="menu"
		aria-expanded={isOpen}
		aria-label="切换站点主题风格"
		title={variant === "classic" ? "切换站点主题风格" : undefined}
		disabled={switchingTo !== null}
		onmouseenter={preloadOtherThemes}
		onfocus={preloadOtherThemes}
		onclick={toggleMenu}
	>
		{#each buttonFaces as themeOpt (themeOpt.id)}
			<span class="switcher-btn-face" data-theme-id-only={themeOpt.id}>
				<span class="switcher-dots" aria-hidden="true">
					<span style={`background:${themeOpt.swatches[1]}`}></span>
					<span style={`background:${themeOpt.swatches[2]}`}></span>
				</span>
				{#if variant !== "classic"}
					<span class="switcher-label">{themeOpt.shortName}</span>
				{/if}
			</span>
		{/each}
		{#if variant !== "classic"}
			<svg class="switcher-chevron" class:open={isOpen} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="m6 9 6 6 6-6" />
			</svg>
		{/if}
	</button>

	{#if isOpen}
		<div
			bind:this={popoverEl}
			use:portalOnMobile
			class="switcher-popover"
			class:is-chat-popover={variant === "chat"}
			class:is-classic-popover={variant === "classic"}
			class:open-up={effectivePlacement === "up"}
			style={`--mobile-pop-top:${mobileTopPx}px;--mobile-pop-bottom:${mobileBottomPx}px`}
			role="menu"
			aria-label="选择主题风格"
		>
			{#if variant === "macaron"}
				<span class="mj-tape mj-tape-sky switcher-washi" aria-hidden="true"></span>
			{/if}

			<div class="switcher-body">
				<div class="switcher-header">
					<span class="switcher-title">{variant === "chat" ? "全站主题联动切换" : adaptedSubpagesExist ? "全站主题切换" : "主页主题切换"}</span>
					<span class="switcher-count">{visibleThemes.length} 套可用</span>
				</div>
				<div class="switcher-list">
					{#each visibleThemes as item (item.id)}
						{@const selected = item.id === activeTheme}
						<button
							type="button"
							role="menuitemradio"
							aria-checked={selected}
							class="switcher-option"
							class:is-selected={selected}
							onmouseenter={() => preloadThemeComponent(item.id)}
							onfocus={() => preloadThemeComponent(item.id)}
							onclick={() => selectTheme(item.id)}
						>
							<div class="option-top">
								<div class="option-name-row">
									<span class="option-name">{item.name}</span>
									{#if item.badge}
										<span class="option-badge">{item.badge}</span>
									{/if}
								</div>
								<div class="option-swatches" aria-hidden="true">
									{#each item.swatches as hex}
										<span class="swatch-dot" style={`background:${hex}`}></span>
									{/each}
								</div>
							</div>
							<p class="option-desc">{item.description}</p>
							{#if selected}
								<span class="option-check" aria-hidden="true">
									<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
										<path d="M20 6 9 17l-5-5" />
									</svg>
								</span>
							{/if}
						</button>
					{/each}
				</div>
				<div class="switcher-footer">
					{#if variant === "chat"}
						切换后聊天室与全站页面实时同步换肤
					{:else if onAdaptedRoute}
						全站 {visibleThemes.length} 套主题原地无缝热切换，不重置阅读位置
					{:else}
						已保存全站主题偏好，进入站点正文页自动生效
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.site-style-switcher {
		position: relative;
		display: inline-flex;
		align-items: center;
		z-index: 82;
	}

	.is-classic .switcher-dots span {
		width: 0.68rem;
		height: 0.68rem;
	}

	/* 圆角矩形虚线主题切换键（消费全站统一 --ui-* / --mj-* 语义变量，所有皮肤 100% 兼容） */
	.mj-v01-switcher-btn {
		gap: 0.44rem;
		height: 2.2rem;
		padding: 0 0.76rem;
		font-size: 0.8rem;
		font-weight: 700;
	}

	.switcher-btn-face {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
	}

	.is-chat .switcher-btn-face {
		gap: 0.36rem;
	}

	.switcher-dots {
		display: inline-flex;
		align-items: center;
		position: relative;
		z-index: 1;
	}

	.switcher-dots span {
		width: 0.56rem;
		height: 0.56rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-paper, #fffdf9);
	}

	.switcher-dots span + span {
		margin-left: -0.2rem;
	}

	.switcher-label {
		position: relative;
		z-index: 1;
		white-space: nowrap;
		line-height: 1;
	}

	.switcher-chevron {
		position: relative;
		z-index: 1;
		width: 0.9rem;
		height: 0.9rem;
		opacity: 0.72;
		transition: transform 0.22s var(--ui-spring, cubic-bezier(0.25, 0.1, 0.25, 1));
	}

	.switcher-chevron.open {
		transform: rotate(180deg);
	}

	/* 聊天室顶栏紧凑换肤按钮 */
	.chat-style-switcher-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
		height: 2rem;
		padding: 0 0.62rem;
		border-radius: 999px;
		border: 1px solid var(--skin-line, var(--mj-border-strong));
		background: var(--skin-surface, var(--mj-paper));
		color: var(--skin-text, var(--mj-ink));
		font-size: 0.75rem;
		font-weight: 600;
		cursor: pointer;
		transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
	}

	.chat-style-switcher-btn:hover,
	.chat-style-switcher-btn.is-open {
		border-color: var(--skin-accent, var(--mj-accent));
		background: var(--skin-accent-soft, var(--mj-accent-soft));
		color: var(--skin-accent, var(--mj-accent-ink));
	}

	.is-chat .switcher-popover,
	.switcher-popover.is-chat-popover {
		padding: 0;
		z-index: 160;
	}

	.is-chat .switcher-body,
	.switcher-popover.is-chat-popover .switcher-body {
		background: var(--skin-surface, var(--mj-paper));
		border-color: var(--skin-line, var(--mj-border-strong));
		color: var(--skin-text, var(--mj-ink));
	}

	.is-chat .switcher-body::before,
	.switcher-popover.is-chat-popover .switcher-body::before {
		display: none;
	}

	/* 和纸胶带缝线手账主题面板（5 套主题单列精致排布，无需滚动即可总览） */
	.switcher-popover {
		position: absolute;
		top: calc(100% + 0.72rem);
		right: 0;
		width: min(21.5rem, calc(100vw - 1.5rem));
		padding-top: 6px;
		background: transparent;
		color: var(--mj-ink, #382e2b);
		filter: drop-shadow(0 12px 24px rgba(68, 42, 38, 0.16));
		overflow: visible;
		transform-origin: top right;
		animation: switcherPop 0.2s cubic-bezier(0.16, 1, 0.3, 1);
	}

	:global(html.dark) .switcher-popover {
		filter: drop-shadow(0 14px 30px rgba(6, 2, 12, 0.58));
	}

	.switcher-washi {
		top: -2px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.5deg);
		width: 58px;
		height: 14px;
		z-index: 4;
	}

	.switcher-body {
		position: relative;
		padding: 0.68rem 0.76rem 0.72rem;
		border-radius: var(--ui-panel-radius, 13px);
		border: 1px solid var(--mj-border-strong, #d5c3ae);
		background-color: var(--ui-panel-bg, var(--mj-paper, #fffdf8));
		background-image: var(--ui-linen-weave, none);
		background-size: 18px 18px;
	}

	.switcher-body::before {
		content: "";
		position: absolute;
		inset: 5px;
		border-radius: calc(var(--ui-panel-radius, 13px) - 4px);
		border: 1px dashed var(--ui-panel-stitch, color-mix(in srgb, var(--mj-accent, #df7b97) 26%, var(--mj-border-strong, #d5c3ae)));
		pointer-events: none;
		z-index: 0;
	}

	.is-classic .switcher-popover,
	.switcher-popover.is-classic-popover {
		padding: 0;
		filter: none;
	}

	.is-classic .switcher-body,
	.switcher-popover.is-classic-popover .switcher-body {
		padding: 0.75rem;
		border-radius: 1.15rem;
		border: 1px solid rgba(148, 163, 184, 0.28);
		background: var(--float-panel-bg, #ffffff);
		color: inherit;
		box-shadow: var(--mj-shadow-float);
	}

	.is-classic .switcher-body::before,
	.switcher-popover.is-classic-popover .switcher-body::before {
		display: none;
	}

	.switcher-popover.open-up {
		top: auto;
		bottom: calc(100% + 0.68rem);
		transform-origin: bottom right;
	}

	:global(.dark) .is-classic .switcher-body,
	:global(.dark) .switcher-popover.is-classic-popover .switcher-body {
		background: #23262f;
		color: #f1f5f9;
		border-color: rgba(255, 255, 255, 0.12);
	}

	@keyframes switcherPop {
		from {
			opacity: 0;
			transform: translateY(-5px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.switcher-header {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.28rem 0.34rem 0.48rem;
		border-bottom: 1px solid var(--mj-border);
		margin-bottom: 0.48rem;
	}

	.switcher-title {
		font-family: var(--mj-font-display, inherit);
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.switcher-count {
		font-size: 0.7rem;
		font-family: var(--mj-font-mono);
		color: var(--mj-ink-3);
		font-variant-numeric: tabular-nums;
	}

	.switcher-list {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 0.36rem;
		max-height: min(68vh, 460px);
		overflow-y: auto;
		padding-right: 2px;
	}

	@media (max-width: 640px) {
		.switcher-popover {
			width: min(20rem, calc(100vw - 1.25rem));
		}
	}

	.switcher-option {
		position: relative;
		width: 100%;
		text-align: left;
		padding: 0.56rem 2rem 0.6rem 0.82rem;
		border-radius: 9px;
		border: 1px dashed transparent;
		background-color: transparent;
		color: inherit;
		box-shadow: none;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			transform 0.22s var(--ui-ease, cubic-bezier(0.25, 0.1, 0.25, 1));
	}

	.switcher-option::before {
		content: "";
		position: absolute;
		left: 3px;
		top: 50%;
		width: 3px;
		height: 54%;
		border-radius: 999px;
		background: var(--mj-accent, #df7b97);
		transform: translateY(-50%) scaleY(0);
		opacity: 0;
		transition: transform 0.22s cubic-bezier(0.34, 1.48, 0.64, 1), opacity 0.16s ease;
	}

	.switcher-option:hover,
	.switcher-option:focus-visible {
		border-color: color-mix(in srgb, var(--mj-accent, #df7b97) 44%, var(--mj-border, #e5d8c8));
		background-color: color-mix(in srgb, var(--mj-paper-warm, #faf3e8) 46%, transparent);
		box-shadow: none;
	}

	.switcher-option:hover::before,
	.switcher-option:focus-visible::before,
	.switcher-option.is-selected::before {
		transform: translateY(-50%) scaleY(1);
		opacity: 1;
	}

	.switcher-option.is-selected {
		border-color: color-mix(in srgb, var(--mj-accent, #df7b97) 58%, var(--mj-border-strong, #d5c3ae));
		background-color: color-mix(in srgb, var(--mj-accent-soft, #fdebf0) 28%, transparent);
		box-shadow: none;
	}

	.option-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.24rem;
	}

	.option-name-row {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.option-name {
		font-size: 0.86rem;
		font-weight: 700;
		line-height: 1.2;
		color: var(--mj-ink);
	}

	.switcher-option:hover .option-name,
	.switcher-option.is-selected .option-name {
		color: var(--mj-accent-ink);
	}

	.option-badge {
		font-size: 0.64rem;
		font-weight: 700;
		padding: 0.06rem 0.36rem;
		border-radius: 5px;
		border: 1px solid color-mix(in srgb, var(--mj-accent) 45%, var(--mj-border));
		background-color: color-mix(in srgb, var(--mj-accent-soft) 65%, var(--mj-paper));
		color: var(--mj-accent-ink, #a94060);
		line-height: 1.3;
		white-space: nowrap;
		flex-shrink: 0;
	}

	.option-swatches {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
	}

	.swatch-dot {
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 999px;
		border: 1px solid rgba(57, 47, 45, 0.16);
	}

	.option-desc {
		margin: 0;
		font-size: 0.73rem;
		line-height: 1.45;
		color: var(--mj-ink-2);
	}

	.option-check {
		position: absolute;
		right: 0.65rem;
		top: 50%;
		transform: translateY(-50%);
		width: 1.15rem;
		height: 1.15rem;
		color: var(--mj-accent-ink, #b54b6a);
	}

	.switcher-footer {
		position: relative;
		z-index: 1;
		margin-top: 0.52rem;
		padding-top: 0.46rem;
		border-top: 1px solid var(--mj-border);
		font-size: 0.69rem;
		color: var(--mj-ink-3);
		text-align: center;
	}

	@media (max-width: 640px) {
		.is-classic .switcher-label {
			display: none;
		}

		.switcher-popover {
			position: fixed;
			top: var(--mobile-pop-top, 4rem);
			left: 0.75rem;
			right: 0.75rem;
			width: auto;
			z-index: 180;
		}

		.switcher-popover.open-up {
			top: auto;
			bottom: var(--mobile-pop-bottom, 4rem);
		}
	}
</style>