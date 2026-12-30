<script lang="ts">
import MacaronIcon from "../macaron/MacaronIcon.svelte";
import type { MacaronIconName } from "../macaron/types";

interface Props {
	icon: MacaronIconName;
	label: string;
	iconSize?: number;
	size?: "sm" | "md";
	variant?: "dashed-circle" | "soft-circle" | "ghost";
	active?: boolean;
	open?: boolean;
	disabled?: boolean;
	ariaExpanded?: boolean;
	ariaHaspopup?: "menu" | "listbox" | "dialog" | "true";
	class?: string;
	onclick?: (e: MouseEvent) => void;
}

let {
	icon,
	label,
	iconSize = 16,
	size = "md",
	variant = "dashed-circle",
	active = false,
	open = false,
	disabled = false,
	ariaExpanded,
	ariaHaspopup,
	class: className = "",
	onclick,
}: Props = $props();
</script>

<button
	type="button"
	class={`ui-icon-btn ${className}`.trim()}
	class:is-active={active}
	class:is-open={open}
	data-variant={variant}
	data-size={size}
	aria-label={label}
	aria-expanded={ariaExpanded}
	aria-haspopup={ariaHaspopup}
	{disabled}
	{onclick}
>
	<MacaronIcon name={icon} size={iconSize} />
</button>