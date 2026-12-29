<script lang="ts">
import { onMount } from "svelte";
import {
	DEFAULT_HOME_THEME,
	getHomeThemeMeta,
	HOME_THEME_CHANGE_EVENT,
	HOME_THEMES,
	type HomeThemeId,
	preloadThemeComponent,
} from "./registry";
import { hasAdaptedSubpages, isCustomThemeRoute } from "./routes";
import { getStoredHomeTheme, switchHomeThemeSmoothly } from "./state";

interface Props {
	variant?: "classic" | "macaron";
	placement?: "down" | "up";
}

let { variant = "macaron", placement = "down" }: Props = $props();

let activeTheme = $state<HomeThemeId>(DEFAULT_HOME_THEME);
let isOpen = $state(false);
let effectivePlacement = $state<"down" | "up">("down");
let switchingTo = $state<HomeThemeId | null>(null);
let onAdaptedRoute = $state(true);
let rootEl: HTMLDivElement | null = $state(null);

const currentMeta = $derived(getHomeThemeMeta(activeTheme));
const adaptedSubpagesExist = hasAdaptedSubpages();

function preloadOtherThemes() {
	for (const item of HOME_THEMES) {
		if (item.id !== activeTheme && item.mode === "custom-svelte") {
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
	if (typeof window !== "undefined") {
		onAdaptedRoute = isCustomThemeRoute(window.location.pathname);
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
		!isCustomThemeRoute(window.location.pathname)
	) {
		window.location.href = "/";
	}
}

function toggleMenu() {
	const next = !isOpen;
	if (next) {
		preloadOtherThemes();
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
			: "v01-lace-btn mj-v01-switcher-btn"}
		class:is-open={isOpen}
		aria-haspopup="menu"
		aria-expanded={isOpen}
		aria-label="切换站点主题风格"
		title={variant === "classic" ? `主题风格：${currentMeta.name}` : undefined}
		disabled={switchingTo !== null}
		onmouseenter={preloadOtherThemes}
		onfocus={preloadOtherThemes}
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
			aria-label="选择主题风格"
		>
			<!-- 扇贝花边糖纸封口冠 + 手绘蝴蝶结浆果饰花 -->
			<div class="switcher-lace-crown" aria-hidden="true">
				<span class="switcher-scallop-edge"></span>
				<svg class="switcher-bow-svg" viewBox="0 0 64 18" width="58" height="16">
					<path d="M4 9h17M43 9h17" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
					<path d="M32 9 C27 4, 21 4.5, 22 9 C21 13.5, 27 14, 32 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
					<path d="M32 9 C37 4, 43 4.5, 42 9 C43 13.5, 37 14, 32 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
					<circle cx="32" cy="9" r="2.6" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.3" />
					<circle cx="15" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
					<circle cx="49" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
				</svg>
			</div>

			<div class="switcher-body">
				<div class="switcher-header">
					<span class="switcher-title">{adaptedSubpagesExist ? "糖纸主题切换" : "主页主题切换"}</span>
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
					{#if onAdaptedRoute}
						{adaptedSubpagesExist
							? "已适配页面同步切换，其余页面保持原版结构"
							: "仅切换主页外观，子页面保持原版结构"}
					{:else}
						选择新主题将返回主页立即生效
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

	/* v01 双层蕾丝虚线糖纸切换按钮 */
	.mj-v01-switcher-btn {
		gap: 0.44rem;
		height: 2.26rem;
		padding: 0 0.84rem;
		border-radius: 999px;
		font-size: 0.8rem;
		font-weight: 700;
		box-shadow: 0 3px 10px -4px rgba(96, 54, 68, 0.14);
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
		transition: transform 0.22s var(--v01-spring);
	}

	.switcher-chevron.open {
		transform: rotate(180deg);
	}

	/* 扇贝蕾丝糖纸折叠菜单（绝非普通圆角白盒！） */
	.switcher-popover {
		position: absolute;
		top: calc(100% + 0.68rem);
		right: 0;
		width: 18.4rem;
		padding-top: 9px;
		background: transparent;
		color: var(--mj-ink, #382e2b);
		filter: drop-shadow(0 12px 26px rgba(68, 38, 48, 0.2));
		overflow: visible;
		transform-origin: top right;
		animation: switcherPop 0.24s cubic-bezier(0.16, 1, 0.3, 1);
	}

	:global(html.dark) .switcher-popover {
		filter: drop-shadow(0 14px 32px rgba(6, 2, 12, 0.62));
	}

	.switcher-lace-crown {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 22px;
		margin: 0;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border-left: 1.5px dashed var(--v01-lace-outer);
		border-right: 1.5px dashed var(--v01-lace-outer);
		z-index: 2;
	}

	.switcher-scallop-edge {
		position: absolute;
		top: -10px;
		left: -1.5px;
		right: -1.5px;
		height: 11px;
		background-image: var(--v01-lace-scallop-top);
		background-repeat: repeat-x;
		background-size: 20px 11px;
		pointer-events: none;
	}

	.switcher-bow-svg {
		position: relative;
		z-index: 2;
		display: block;
	}

	.switcher-body {
		position: relative;
		padding: 0.42rem 0.66rem 0.68rem;
		border-radius: 0 0 14px 14px;
		border: 1.5px dashed var(--v01-lace-outer);
		border-top: 1px dotted var(--v01-lace-inner);
		background-color: var(--mj-paper, #fffdf8);
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
	}

	.switcher-body::before {
		content: "";
		position: absolute;
		inset: 4px;
		border-radius: 0 0 10px 10px;
		border: 1px dotted var(--v01-lace-inner);
		pointer-events: none;
	}

	.is-classic .switcher-lace-crown {
		display: none;
	}

	.is-classic .switcher-popover {
		padding: 0;
		filter: none;
	}

	.is-classic .switcher-body {
		padding: 0.75rem;
		border-radius: 1.15rem;
		border: 1px solid rgba(148, 163, 184, 0.28);
		background: var(--float-panel-bg, #ffffff);
		color: inherit;
		box-shadow: var(--mj-shadow-float);
	}

	.is-classic .switcher-body::before {
		display: none;
	}

	.switcher-popover.open-up {
		top: auto;
		bottom: calc(100% + 0.68rem);
		transform-origin: bottom right;
	}

	:global(.dark) .is-classic .switcher-body {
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
		border-bottom: 1.5px dashed var(--v01-lace-inner);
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
		gap: 0.38rem;
	}

	.switcher-option {
		position: relative;
		width: 100%;
		text-align: left;
		padding: 0.6rem 2rem 0.66rem 0.72rem;
		border-radius: 10px;
		border: 1.5px dashed transparent;
		background-color: color-mix(in srgb, var(--mj-paper-warm) 55%, var(--mj-paper));
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: inherit;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			transform 0.22s var(--v01-spring);
	}

	/* 悬停细点状蕾丝下划线（平滑克制，不泛滥波浪） */
	.switcher-option::after {
		content: "";
		position: absolute;
		left: 0.72rem;
		right: 0.72rem;
		bottom: 5px;
		height: 0;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-accent) 68%, transparent);
		transform: scaleX(0);
		transform-origin: left center;
		opacity: 0;
		pointer-events: none;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.18s ease;
	}

	.switcher-option:hover {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		transform: scale(1.015);
	}

	.switcher-option:hover::after,
	.switcher-option.is-selected::after {
		transform: scaleX(1);
		opacity: 0.92;
	}

	.switcher-option.is-selected {
		border-style: dashed;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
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
		padding: 0.06rem 0.38rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-accent, #df7b97);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink, #a94060);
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
		border-top: 1px dashed var(--v01-lace-inner);
		font-size: 0.69rem;
		color: var(--mj-ink-3);
		text-align: center;
	}

	@media (max-width: 640px) {
		.is-classic .switcher-label {
			display: none;
		}
	}
</style>
