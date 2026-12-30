<script lang="ts">
import type { Snippet } from "svelte";

interface Props {
	variant?: "stitched" | "soft" | "ghost" | "seal";
	size?: "xs" | "sm" | "md";
	tone?: "accent" | "mint" | "sky" | "lemon" | "lavender";
	href?: string;
	external?: boolean;
	type?: "button" | "submit" | "reset";
	active?: boolean;
	open?: boolean;
	disabled?: boolean;
	ariaLabel?: string;
	ariaExpanded?: boolean;
	ariaHaspopup?: "menu" | "listbox" | "dialog" | "true";
	class?: string;
	onclick?: (e: MouseEvent) => void;
	onmouseenter?: (e: MouseEvent) => void;
	onfocus?: (e: FocusEvent) => void;
	children?: Snippet;
}

let {
	variant = "stitched",
	size = "sm",
	tone = "accent",
	href,
	external = false,
	type = "button",
	active = false,
	open = false,
	disabled = false,
	ariaLabel,
	ariaExpanded,
	ariaHaspopup,
	class: className = "",
	onclick,
	onmouseenter,
	onfocus,
	children,
}: Props = $props();
</script>

{#if href}
	<a
		{href}
		target={external ? "_blank" : undefined}
		rel={external ? "noopener noreferrer" : undefined}
		class={`ui-btn ${className}`.trim()}
		class:is-active={active}
		class:is-open={open}
		data-variant={variant}
		data-size={size}
		data-tone={tone !== "accent" ? tone : undefined}
		aria-label={ariaLabel}
		{onclick}
		{onmouseenter}
		{onfocus}
	>
		{#if children}
			{@render children()}
		{/if}
	</a>
{:else}
	<button
		{type}
		class={`ui-btn ${className}`.trim()}
		class:is-active={active}
		class:is-open={open}
		data-variant={variant}
		data-size={size}
		data-tone={tone !== "accent" ? tone : undefined}
		aria-label={ariaLabel}
		aria-expanded={ariaExpanded}
		aria-haspopup={ariaHaspopup}
		{disabled}
		{onclick}
		{onmouseenter}
		{onfocus}
	>
		{#if children}
			{@render children()}
		{/if}
	</button>
{/if}