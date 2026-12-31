<script lang="ts">
import { getHomeFeedState, updateHomeFeedState } from "@/core/homeFeedState";
import type { SiteHomeData } from "@/themes/contracts";

interface Props {
	data: SiteHomeData;
}

let { data }: Props = $props();

const initialFeedState = getHomeFeedState();
let selectedCategory = $state<string | null>(initialFeedState.selectedCategory);
let selectedTag = $state<string | null>(initialFeedState.selectedTag);

const visiblePosts = $derived.by(() => {
	let list = data.posts;
	if (selectedCategory) {
		list = list.filter((p) => p.category === selectedCategory);
	}
	if (selectedTag) {
		list = list.filter((p) => p.tags.includes(selectedTag));
	}
	return list.slice(0, 8);
});

function clearFilters() {
	selectedCategory = null;
	selectedTag = null;
	updateHomeFeedState({ selectedCategory: null, selectedTag: null });
}
</script>

<section class="cinema-home-stage" aria-label="无侧栏影院家族首页">
	<div class="cinema-hero-banner">
		<div class="cinema-eyebrow">HETEROGENEOUS FAMILY SAMPLE · NO SIDEBARS</div>
		<h2 class="cinema-title">{data.siteTitle}</h2>
		<p class="cinema-desc">{data.siteDescription || data.profile.bio}</p>
		<div class="cinema-quick-row">
			<a href="/archive/" class="cinema-cta">浏览全部归档</a>
			<a href="/chat/" class="cinema-cta is-secondary">进入互联茶室</a>
			<a href="/projects/" class="cinema-cta is-secondary">查看项目</a>
		</div>
	</div>

	{#if selectedCategory || selectedTag}
		<div class="cinema-filter-bar" role="status">
			<span>
				当前筛选：{selectedCategory ? `分类「${selectedCategory}」` : ""}{selectedTag ? ` 标签 #${selectedTag}` : ""}
			</span>
			<button type="button" class="cinema-filter-clear" onclick={clearFilters}>
				清除筛选
			</button>
		</div>
	{/if}

	<div class="cinema-post-grid">
		{#each visiblePosts as post (post.id)}
			<a href={post.url} class="cinema-post-card" data-post-id={post.id}>
				<div class="cinema-post-meta">
					<span>{post.category || "文章"}</span>
					<span>{post.published}</span>
				</div>
				<h3 class="cinema-post-title">{post.title}</h3>
				{#if post.description}
					<p class="cinema-post-excerpt">{post.description}</p>
				{/if}
			</a>
		{/each}
	</div>
</section>

<style>
	.cinema-home-stage {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}

	.cinema-hero-banner {
		padding: 2.2rem 2rem;
		border-radius: 14px;
		background: var(--site-surface);
		border: 1px solid var(--site-border);
	}

	.cinema-eyebrow {
		font-size: 0.72rem;
		letter-spacing: 0.14em;
		color: var(--site-accent-ink);
		font-weight: 700;
		margin-bottom: 0.5rem;
	}

	.cinema-title {
		margin: 0 0 0.55rem;
		font-size: clamp(1.7rem, 3vw, 2.3rem);
		font-weight: 800;
		color: var(--site-ink);
	}

	.cinema-desc {
		margin: 0 0 1.25rem;
		color: var(--site-ink-dim);
		font-size: 0.95rem;
		line-height: 1.65;
	}

	.cinema-quick-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.65rem;
	}

	.cinema-cta {
		display: inline-flex;
		align-items: center;
		padding: 0.5rem 1rem;
		border-radius: 8px;
		background: var(--site-accent-soft);
		border: 1px solid var(--site-border-strong);
		color: var(--site-accent-ink);
		font-weight: 700;
		font-size: 0.85rem;
		text-decoration: none;
	}

	.cinema-cta.is-secondary {
		background: var(--site-surface-warm);
		color: var(--site-ink);
	}

	.cinema-filter-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.65rem 1rem;
		border-radius: 10px;
		background: var(--site-surface);
		border: 1px solid var(--site-border);
		font-size: 0.84rem;
		color: var(--site-ink-dim);
	}

	.cinema-filter-clear {
		padding: 0.25rem 0.65rem;
		border-radius: 6px;
		border: 1px solid var(--site-border-strong);
		background: var(--site-accent-soft);
		color: var(--site-accent-ink);
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
	}

	.cinema-post-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
	}

	@media (width < 768px) {
		.cinema-post-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.cinema-post-card {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		padding: 1.25rem 1.35rem;
		border-radius: 12px;
		background: var(--site-surface);
		border: 1px solid var(--site-border);
		text-decoration: none;
		color: inherit;
		transition: border-color 0.18s ease, transform 0.18s ease;
	}

	.cinema-post-card:hover {
		border-color: var(--site-accent);
		transform: scale(1.01);
	}

	.cinema-post-meta {
		display: flex;
		justify-content: space-between;
		font-size: 0.74rem;
		color: var(--site-ink-mute);
	}

	.cinema-post-title {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 700;
		color: var(--site-ink);
	}

	.cinema-post-excerpt {
		margin: 0;
		font-size: 0.84rem;
		line-height: 1.55;
		color: var(--site-ink-dim);
	}
</style>
