<script lang="ts">
import type { MacaronHomeData } from "../../macaron/types";
import CenterFeed from "./CenterFeed.svelte";
import Hero from "./Hero.svelte";
import Shell from "./Shell.svelte";
import "./theme.css";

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
</script>

<Shell {data} layout="three-col">
	{#snippet hero(shell)}
		<Hero
			siteTitle={data.siteTitle}
			subtitles={data.subtitles}
			avatar={data.profile.avatar}
			ownerName={data.profile.name}
			socialLinks={data.profile.links}
			onCopyToast={shell.showToast}
			onScrollToDesk={shell.scrollToDesk}
		/>
	{/snippet}

	{#snippet children(shell)}
		<CenterFeed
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
</Shell>
