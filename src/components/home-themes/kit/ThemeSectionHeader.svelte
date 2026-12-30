<script lang="ts">
import type { Snippet } from "svelte";
import MacaronIcon from "../macaron/MacaronIcon.svelte";

interface Props {
	title: string;
	tone?: "accent" | "mint" | "sky" | "lemon" | "lavender";
	compact?: boolean;
	moreLabel?: string;
	moreHref?: string;
	class?: string;
	actions?: Snippet;
}

let {
	title,
	tone = "accent",
	compact = false,
	moreLabel,
	moreHref,
	class: className = "",
	actions,
}: Props = $props();

const toneClass = $derived(tone === "accent" ? "" : `tone-${tone}`);
</script>

<div class={`${compact ? "mj-rail-divider" : "mj-notebook-divider"} ${className}`.trim()}>
	<h2 class={`mj-divider-tag ${toneClass}`.trim()}>{title}</h2>
	<span class="mj-divider-line" aria-hidden="true"></span>
	{#if actions}
		{@render actions()}
	{:else if moreLabel && moreHref}
		<a href={moreHref} class="mj-divider-more">
			<span>{moreLabel}</span>
			<MacaronIcon name="arrow-right" size={compact ? 12 : 13} />
		</a>
	{/if}
</div>