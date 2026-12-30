<script lang="ts">
import type { Snippet } from "svelte";

interface Props {
	surface?: "paper-edge" | "card" | "stitched";
	interactive?: boolean;
	class?: string;
	ariaLabel?: string;
	children?: Snippet;
}

let {
	surface = "paper-edge",
	interactive = true,
	class: className = "",
	ariaLabel,
	children,
}: Props = $props();

const surfaceClass = $derived(
	surface === "paper-edge"
		? interactive
			? "mj-journal-sheet"
			: "mj-journal-sheet is-static"
		: surface === "stitched"
			? "mj-card mj-card-stitched"
			: "mj-card",
);
</script>

<div class={`${surfaceClass} ${className}`.trim()} aria-label={ariaLabel}>
	{#if children}
		{@render children()}
	{/if}
</div>