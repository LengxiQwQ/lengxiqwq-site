<script lang="ts">
import { onMount } from "svelte";
import MacaronCenterFeed from "./MacaronCenterFeed.svelte";
import MacaronPageShell from "./MacaronPageShell.svelte";
import {
	applyMotionPrefsToDom,
	clearMotionPrefsFromDom,
	readMotionPrefs,
} from "./motionPrefs";
import type { MacaronHomeData } from "./types";
import ZakkaGrandHero from "./ZakkaGrandHero.svelte";

interface Props {
	data: MacaronHomeData;
}

let { data }: Props = $props();

let selectedCategory = $state<string | null>(null);
let selectedTag = $state<string | null>(null);

function handleSelectCategory(cat: string | null) {
	selectedCategory = cat;
	if (cat !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

function handleSelectTag(tag: string | null) {
	selectedTag = tag;
	if (tag !== null) {
		const el = document.getElementById("mj-articles-anchor");
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}

onMount(() => {
	applyMotionPrefsToDom(readMotionPrefs());
	return () => {
		clearMotionPrefsFromDom();
	};
});
</script>

<MacaronPageShell {data} layout="three-col">
	{#snippet hero(shell)}
		<ZakkaGrandHero
			siteTitle={data.siteTitle}
			subtitles={data.subtitles}
			avatar={data.profile.avatar}
			ownerName={data.profile.name}
			socialLinks={data.profile.links}
			sfxEnabled={shell.sfxEnabled}
			onToggleSfx={shell.toggleSfx}
			onCopyToast={shell.showToast}
			onScrollToDesk={shell.scrollToDesk}
		/>
	{/snippet}

	{#snippet children(shell)}
		<MacaronCenterFeed
			projects={data.projects}
			posts={data.posts}
			categories={data.categories}
			{selectedCategory}
			{selectedTag}
			initialPage={data.initialPage}
			onSelectCategory={handleSelectCategory}
			onSelectTag={handleSelectTag}
			onOpenSearch={shell.openSearch}
		/>
	{/snippet}
</MacaronPageShell>
