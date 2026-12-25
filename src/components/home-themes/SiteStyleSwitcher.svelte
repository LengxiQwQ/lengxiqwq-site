<script lang="ts">
import { onMount } from "svelte";
import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEMES,
	type HomeThemeId,
} from "./registry";
import {
	getStoredHomeTheme,
	isStyledHomeRoute,
	switchHomeThemeSmoothly,
} from "./state";

interface Props {
	variant?: "classic" | "macaron";
	placement?: "down" | "up";
}

let { variant = "macaron", placement = "down" }: Props = $props();

let activeTheme = $state<HomeThemeId>(DEFAULT_HOME_THEME);
let isOpen = $state(false);
let effectivePlacement = $state<"down" | "up">("down");
let switchingTo = $state<HomeThemeId | null>(null);
let onHomeRoute = $state(true);
let rootEl: HTMLDivElement | null = $state(null);

const currentMeta = $derived(getHomeThemeMeta(activeTheme));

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
	if (typeof window !== "undefined") {
		onHomeRoute = isStyledHomeRoute(window.location.pathname);
	}
}

async function selectTheme(id: HomeThemeId) {
	if (id === activeTheme) {
		isOpen = false;
		return;
	}
	switchingTo = id;
	isOpen = false;
	activeTheme = id;
	await switchHomeThemeSmoothly(id);
	switchingTo = null;
	if (
		typeof window !== "undefined" &&
		!isStyledHomeRoute(window.location.pathname)
	) {
		window.location.href = "/";
	}
}

function toggleMenu() {
	const next = !isOpen;
	if (next) {
		effectivePlacement = computeSafePlacement();
		if (typeof window !== "undefined") {
			window.dispatchEvent(new CustomEvent("mj:style-switcher-open"));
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

	const handleOutside = (e: PointerEvent) => {
		if (!isOpen || !rootEl) return;
		if (!rootEl.contains(e.target as Node)) {
			isOpen = false;
		}
	};

	const handleKeydown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && isOpen) {
			isOpen = false;
		}
	};

	window.addEventListener(HOME_THEME_CHANGE_EVENT, handleThemeChange);
	window.addEventListener("mj:close-style-switcher", handleForceClose);
	document.addEventListener("pointerdown", handleOutside);
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:content:replace", syncState);

	return () => {
		window.removeEventListener(HOME_THEME_CHANGE_EVENT, handleThemeChange);
		window.removeEventListener("mj:close-style-switcher", handleForceClose);
		document.removeEventListener("pointerdown", handleOutside);
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:content:replace", syncState);
	};
});
</script>

<div class="site-style-switcher" class:is-classic={variant === "classic"} class:is-macaron={variant === "macaron"} bind:this={rootEl}>
	<button
		type="button"
		class={variant === "classic"
			? "btn-plain scale-animation rounded-lg h-11 w-11 flex items-center justify-center active:scale-90"
			: "mj-theme-trigger"}
		aria-haspopup="menu"
		aria-expanded={isOpen}
		aria-label="切换主页主题风格"
		title={variant === "classic" ? `主页主题：${currentMeta.name}` : undefined}
		disabled={switchingTo !== null}
		onclick={toggleMenu}
	>
		<span class="switcher-dots" aria-hidden="true">
			<span style={`background:${currentMeta.swatches[1]}`}></span>
			<span style={`background:${currentMeta.swatches[2]}`}></span>
		</span>
		{#if variant !== "classic"}
			<span class="switcher-label">{currentMeta.shortName}</span>
			<svg class="switcher-chevron" class:open={isOpen} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="m6 9 6 6 6-6" />
			</svg>
		{/if}
	</button>

	{#if isOpen}
		<div
			class="switcher-popover"
			class:open-up={effectivePlacement === "up"}
			role="menu"
			aria-label="选择主页主题"
		>
			<div class="switcher-header">
				<span class="switcher-title">主页主题切换</span>
				<span class="switcher-count">{HOME_THEMES.length} 套可用</span>
			</div>
			<div class="switcher-list">
				{#each HOME_THEMES as item (item.id)}
					{@const selected = item.id === activeTheme}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={selected}
						class="switcher-option"
						class:is-selected={selected}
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
				{#if onHomeRoute}
					仅切换主页外观，子页面保持原版结构
				{:else}
					选择新主题将返回主页立即生效
				{/if}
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

	.mj-theme-trigger {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		height: 2.2rem;
		padding: 0 0.72rem;
		border-radius: 10px;
		border: 1.5px dashed var(--mj-border-strong, #d5c3ae);
		background: var(--mj-paper, #fffdf9);
		color: var(--mj-ink, #392f2d);
		font-size: 0.8125rem;
		font-weight: 600;
		cursor: pointer;
		overflow: hidden;
		transform: rotate(-1deg);
		box-shadow: 0 1px 3px rgba(85, 61, 48, 0.06);
		transition:
			transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.18s ease;
	}

	.mj-theme-trigger::before {
		content: "";
		position: absolute;
		inset: 2px;
		border-radius: 7px;
		background: var(--mj-accent-soft, #fce9ee);
		z-index: -1;
		transform-origin: left center;
		transform: scaleX(0);
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-theme-trigger:hover {
		border-color: var(--mj-accent, #e07d99);
		border-style: solid;
		color: var(--mj-accent-ink, #a94060);
		transform: rotate(-1deg) scale(1.03);
	}

	.mj-theme-trigger:hover::before {
		transform: scaleX(1);
	}

	.mj-theme-trigger:active {
		transform: rotate(-1deg) scale(0.96);
	}

	.switcher-dots {
		display: inline-flex;
		align-items: center;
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
		white-space: nowrap;
		line-height: 1;
	}

	.switcher-chevron {
		width: 0.9rem;
		height: 0.9rem;
		opacity: 0.65;
		transition: transform 0.2s ease;
	}

	.switcher-chevron.open {
		transform: rotate(180deg);
	}

	.switcher-popover {
		position: absolute;
		top: calc(100% + 0.55rem);
		right: 0;
		width: 17.5rem;
		padding: 0.75rem;
		border-radius: 1.15rem;
		border: 1px solid var(--mj-border, rgba(160, 140, 130, 0.28));
		background: var(--mj-paper, #fffdf9);
		color: var(--mj-ink, #392f2d);
		box-shadow:
			0 14px 36px -8px rgba(56, 38, 30, 0.18),
			0 2px 8px rgba(56, 38, 30, 0.08);
		transform-origin: top right;
		animation: switcherPop 0.18s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.switcher-popover.open-up {
		top: auto;
		bottom: calc(100% + 0.55rem);
		transform-origin: bottom right;
	}

	.is-classic .switcher-popover {
		background: var(--float-panel-bg, #ffffff);
		color: inherit;
		border-color: rgba(148, 163, 184, 0.28);
	}

	:global(.dark) .is-classic .switcher-popover {
		background: #23262f;
		color: #f1f5f9;
		border-color: rgba(255, 255, 255, 0.12);
	}

	@keyframes switcherPop {
		from {
			opacity: 0;
			transform: translateY(-4px) scale(0.97);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.switcher-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.15rem 0.35rem 0.55rem;
		border-bottom: 1px dashed var(--mj-border, rgba(148, 163, 184, 0.32));
		margin-bottom: 0.55rem;
	}

	.switcher-title {
		font-size: 0.8125rem;
		font-weight: 700;
	}

	.switcher-count {
		font-size: 0.72rem;
		opacity: 0.68;
		font-variant-numeric: tabular-nums;
	}

	.switcher-list {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.switcher-option {
		position: relative;
		width: 100%;
		text-align: left;
		padding: 0.65rem 2rem 0.65rem 0.72rem;
		border-radius: 0.85rem;
		border: 1.5px solid transparent;
		background: var(--mj-surface-tint, rgba(240, 232, 222, 0.45));
		color: inherit;
		cursor: pointer;
		transition:
			border-color 0.16s ease,
			background-color 0.16s ease,
			transform 0.16s ease;
	}

	:global(.dark) .is-classic .switcher-option {
		background: rgba(255, 255, 255, 0.05);
	}

	.switcher-option:hover {
		border-color: var(--mj-accent, #e07d99);
		transform: translateY(-1px);
	}

	.switcher-option.is-selected {
		border-color: var(--mj-accent, #e07d99);
		background: var(--mj-accent-soft, rgba(224, 125, 153, 0.14));
	}

	.option-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.25rem;
	}

	.option-name-row {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.option-name {
		font-size: 0.875rem;
		font-weight: 700;
		line-height: 1.2;
	}

	.option-badge {
		font-size: 0.65rem;
		font-weight: 700;
		padding: 0.08rem 0.38rem;
		border-radius: 999px;
		background: var(--mj-accent-solid, #c24b70);
		color: var(--mj-on-accent, #fffdf9);
		line-height: 1.3;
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
		border: 1px solid rgba(57, 47, 45, 0.14);
	}

	.option-desc {
		margin: 0;
		font-size: 0.74rem;
		line-height: 1.45;
		opacity: 0.78;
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
		margin-top: 0.55rem;
		padding-top: 0.5rem;
		border-top: 1px dashed var(--mj-border, rgba(148, 163, 184, 0.3));
		font-size: 0.7rem;
		opacity: 0.68;
		text-align: center;
	}

	@media (max-width: 640px) {
		.is-classic .switcher-label {
			display: none;
		}
	}
</style>
