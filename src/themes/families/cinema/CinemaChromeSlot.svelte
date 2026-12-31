<script lang="ts">
import type { FamilyChromeSlotProps } from "@/themes/contracts";
import CinemaFooter from "./CinemaFooter.svelte";
import CinemaTopbar from "./CinemaTopbar.svelte";

let {
	slot,
	siteTitle,
	navLinks,
	currentPath,
	isDark,
	onToggleDark,
}: FamilyChromeSlotProps = $props();
</script>

{#if slot === "top"}
	<CinemaTopbar
		{siteTitle}
		{navLinks}
		{currentPath}
		{isDark}
		{onToggleDark}
	/>
{:else if slot === "bottom"}
	<CinemaFooter {siteTitle} />
{/if}
