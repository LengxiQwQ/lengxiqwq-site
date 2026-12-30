<script lang="ts">
import type { Snippet } from "svelte";

interface Props {
	open: boolean;
	placement?: "down" | "up";
	align?: "left" | "right";
	tapeTone?: "pink" | "mint" | "sky" | "lemon" | "lavender" | "none";
	width?: string;
	ariaLabel?: string;
	role?: "menu" | "dialog" | "region";
	class?: string;
	children?: Snippet;
}

let {
	open,
	placement = "down",
	align = "right",
	tapeTone = "sky",
	width = "16.5rem",
	ariaLabel,
	role = "menu",
	class: className = "",
	children,
}: Props = $props();
</script>

{#if open}
	<div
		class={`ui-dd-popover ${className}`.trim()}
		class:open-up={placement === "up"}
		class:align-left={align === "left"}
		style={`--ui-dd-w:${width}`}
		{role}
		aria-label={ariaLabel}
	>
		{#if tapeTone !== "none"}
			<span class={`mj-tape mj-tape-${tapeTone} ui-dd-washi`} aria-hidden="true"></span>
		{/if}
		<div class="ui-dropdown-surface ui-dd-body">
			{#if children}
				{@render children()}
			{/if}
		</div>
	</div>
{/if}

<style>
	.ui-dd-popover {
		position: absolute;
		top: calc(100% + 0.68rem);
		right: 0;
		width: var(--ui-dd-w, 16.5rem);
		padding-top: 6px;
		z-index: 90;
		filter: drop-shadow(0 12px 24px rgba(68, 42, 38, 0.16));
		transform-origin: top right;
		animation: uiDdPop 0.2s var(--ui-ease, cubic-bezier(0.25, 0.1, 0.25, 1));
	}

	:global(html.dark) .ui-dd-popover {
		filter: drop-shadow(0 14px 30px rgba(6, 2, 12, 0.58));
	}

	.ui-dd-popover.align-left {
		right: auto;
		left: 0;
		transform-origin: top left;
	}

	.ui-dd-popover.open-up {
		top: auto;
		bottom: calc(100% + 0.68rem);
		transform-origin: bottom right;
	}

	.ui-dd-popover.open-up.align-left {
		transform-origin: bottom left;
	}

	.ui-dd-washi {
		top: -2px;
		left: 50%;
		transform: translateX(-50%) rotate(-1.5deg);
		width: 58px;
		height: 14px;
		z-index: 4;
	}

	.ui-dd-body {
		position: relative;
	}

	@keyframes uiDdPop {
		from {
			opacity: 0;
			transform: translateY(-5px) scale(0.96);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
</style>