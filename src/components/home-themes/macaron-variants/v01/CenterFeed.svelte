<script lang="ts">
import { onMount, untrack } from "svelte";
import { CURATED_EMPTY_STICKER } from "../../macaron/curatedStickers";
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import type {
	MacaronCategory,
	MacaronPost,
	MacaronProject,
} from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";

interface Props {
	projects: MacaronProject[];
	posts: MacaronPost[];
	categories: MacaronCategory[];
	selectedCategory: string | null;
	selectedTag: string | null;
	initialPage: number;
	onSelectCategory: (cat: string | null) => void;
	onSelectTag: (tag: string | null) => void;
	onOpenSearch: () => void;
}

let {
	projects,
	posts,
	categories,
	selectedCategory,
	selectedTag,
	initialPage,
	onSelectCategory,
	onSelectTag,
	onOpenSearch,
}: Props = $props();

const PAGE_SIZE = 6;

let viewMode = $state<"list" | "grid">("list");
let sortBy = $state<"latest" | "words">("latest");
let currentPage = $state(Math.max(1, untrack(() => initialPage) || 1));
let prevFilterSig: string | null = null;

const featuredProjects = $derived(projects.slice(0, 2));

onMount(() => {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("lengxi:github-stars-refresh"));
	}
});

const filteredPosts = $derived.by(() => {
	let list = posts;
	if (selectedCategory) {
		list = list.filter((p) => p.category === selectedCategory);
	}
	if (selectedTag) {
		list = list.filter((p) => p.tags.includes(selectedTag));
	}
	if (sortBy === "words") {
		return [...list].sort((a, b) => b.words - a.words);
	}
	return list;
});

const totalPages = $derived(
	Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE)),
);

const paginatedPosts = $derived.by(() => {
	const safePage = Math.min(currentPage, totalPages);
	const start = (safePage - 1) * PAGE_SIZE;
	return filteredPosts.slice(start, start + PAGE_SIZE);
});

$effect(() => {
	const sig = `${selectedCategory ?? ""}|${selectedTag ?? ""}|${sortBy}`;
	if (prevFilterSig === null) {
		prevFilterSig = sig;
		return;
	}
	if (sig !== prevFilterSig) {
		prevFilterSig = sig;
		currentPage = 1;
	}
});

function formatWords(words: number): string {
	if (!words || words <= 0) return "";
	if (words >= 1000) return `${(words / 1000).toFixed(1)}k 字`;
	return `${words} 字`;
}

function goPage(p: number, shouldScroll = true) {
	playZakkaSfx("paper");
	currentPage = Math.max(1, Math.min(totalPages, p));
	if (shouldScroll) {
		const feedEl = document.getElementById("mj-articles-anchor");
		if (feedEl) {
			feedEl.scrollIntoView({ behavior: "smooth", block: "start" });
		}
	}
}
</script>

<div class="av01-center-feed">
	<!-- 1. 精选自制项目（蕾丝书签角探出 + 草莓籽缝边点亮 + 缎带波浪下划线，零 translateY 抖动） -->
	{#if featuredProjects.length > 0}
		<section class="av01-projects-section" aria-label="精选项目">
			<div class="mj-notebook-divider">
				<h2 class="mj-divider-tag">精选项目</h2>
				<span class="mj-divider-line" aria-hidden="true"></span>
				<a href="/projects/" class="mj-divider-more">
					<span>全部项目</span>
					<MacaronIcon name="arrow-right" size={14} />
				</a>
			</div>

			<div class="av01-projects-grid">
				{#each featuredProjects as proj (proj.id)}
					{@const extraSiteLink = proj.links?.find((l) => !l.disabled && l.kind === "site")}
					<article class="mj-journal-sheet av01-project-card">
						<!-- 内层草莓籽虚线边框（悬停温柔点亮） -->
						<span class="av01-card-stitch" aria-hidden="true"></span>
						<!-- 右上角蕾丝丝带书签角（悬停优雅垂展） -->
						<span class="av01-lace-bookmark" aria-hidden="true"></span>

						<a href={proj.url} class="av01-project-cover">
							{#if proj.image}
								<img src={proj.image} alt={proj.title} loading="lazy" decoding="async" />
							{/if}
							<span class="av01-hang-tag" class:is-dev={proj.status === "developing"}>
								<i class="av01-hang-hole" aria-hidden="true"></i>
								<span>{proj.statusLabel}</span>
							</span>
						</a>

						<div class="av01-project-body">
							<div class="av01-project-head">
								<a href={proj.url} class="av01-project-title">{proj.title}</a>
								{#if proj.published}
									<time class="av01-project-date mj-tabular">{proj.published}</time>
								{/if}
							</div>

							{#if proj.tags.length > 0}
								<div class="av01-project-tags" aria-label="项目技术与分类标签">
									{#each proj.tags as t (t)}
										<span class="av01-mini-tag">{t}</span>
									{/each}
								</div>
							{/if}

							<p class="av01-project-desc">{proj.description}</p>

							<div class="av01-project-foot">
								<div class="av01-project-links">
									{#if proj.githubUrl && proj.githubRepo}
										<a
											href={proj.githubUrl}
											target="_blank"
											rel="noopener noreferrer"
											data-github-star-repo={proj.githubRepo.toLowerCase()}
											data-build-stars={proj.buildStars}
											aria-label={`${proj.title} GitHub (${proj.githubRepo}) - ${proj.starsText ?? "—"} stars`}
											class="av01-gh-star-pill"
										>
											<span class="av01-gh-main">
												<MacaronIcon name="github" size={14} />
												<span>GitHub</span>
											</span>
											<span class="av01-gh-sep" aria-hidden="true"></span>
											<span class="av01-gh-num">
												<MacaronIcon name="star" size={13} />
												<span class="github-star-count mj-tabular">{proj.starsText ?? "—"}</span>
											</span>
										</a>
									{:else if proj.githubUrl}
										<a
											href={proj.githubUrl}
											target="_blank"
											rel="noopener noreferrer"
											class="av01-proj-ext"
										>
											<MacaronIcon name="github" size={13} />
											<span>GitHub</span>
										</a>
									{/if}

									{#if extraSiteLink}
										<a
											href={extraSiteLink.url}
											target="_blank"
											rel="noopener noreferrer"
											class="av01-proj-ext"
										>
											<MacaronIcon name="external" size={13} />
											<span>{extraSiteLink.label}</span>
										</a>
									{/if}
								</div>

								<a href={proj.url} class="av01-proj-detail">
									<span>详情</span>
									<MacaronIcon name="chevron-right" size={13} />
								</a>
							</div>
						</div>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<!-- 2. 文章随笔阅读流 -->
	<section id="mj-articles-anchor" class="av01-articles-section" aria-label="博客文章">
		<div class="mj-notebook-divider">
			<h2 class="mj-divider-tag tone-mint">文章随笔</h2>
			<span class="mj-divider-line" aria-hidden="true"></span>
			<span class="av01-divider-count mj-tabular">共 {filteredPosts.length} 篇</span>
		</div>

		<div class="mj-journal-sheet is-static av01-filter-strip">
			<div class="av01-filter-pills" role="tablist" aria-label="按分类筛选文章">
				<button
					type="button"
					role="tab"
					aria-selected={selectedCategory === null}
					class="av01-filter-pill"
					class:is-active={selectedCategory === null}
					onclick={() => {
						playZakkaSfx("paper");
						onSelectCategory(null);
					}}
				>
					<span>全部</span>
					<span class="av01-pill-count mj-tabular">{posts.length}</span>
				</button>
				{#each categories as cat (cat.name)}
					<button
						type="button"
						role="tab"
						aria-selected={selectedCategory === cat.name}
						class="av01-filter-pill"
						class:is-active={selectedCategory === cat.name}
						onclick={() => {
							playZakkaSfx("paper");
							onSelectCategory(selectedCategory === cat.name ? null : cat.name);
						}}
					>
						<span>{cat.name}</span>
						<span class="av01-pill-count mj-tabular">{cat.count}</span>
					</button>
				{/each}
			</div>

			<div class="av01-filter-actions">
				<button
					type="button"
					class="av01-soft-btn av01-mini-action"
					aria-label={sortBy === "latest" ? "切换按字数排序" : "切换按最新排序"}
					onclick={() => {
						playZakkaSfx("paper");
						sortBy = sortBy === "latest" ? "words" : "latest";
					}}
				>
					<MacaronIcon name="sort" size={14} />
					<span>{sortBy === "latest" ? "最新" : "字数"}</span>
				</button>

				<div class="av01-view-switch" role="group" aria-label="切换列表与双列视图">
					<button
						type="button"
						class="av01-view-btn"
						class:is-active={viewMode === "list"}
						aria-label="舒适列表视图"
						onclick={() => {
							playZakkaSfx("paper");
							viewMode = "list";
						}}
					>
						<MacaronIcon name="list" size={14} />
					</button>
					<button
						type="button"
						class="av01-view-btn"
						class:is-active={viewMode === "grid"}
						aria-label="双列手账视图"
						onclick={() => {
							playZakkaSfx("paper");
							viewMode = "grid";
						}}
					>
						<MacaronIcon name="grid" size={14} />
					</button>
				</div>

				<button type="button" class="av01-soft-btn av01-mini-action is-icon" aria-label="搜索文章" onclick={onOpenSearch}>
					<MacaronIcon name="search" size={14} />
				</button>
			</div>
		</div>

		{#if selectedTag || selectedCategory}
			<div class="av01-active-filter-bar">
				<span>当前筛选：</span>
				{#if selectedCategory}
					<button type="button" class="av01-active-chip" onclick={() => onSelectCategory(null)}>
						<span>分类：{selectedCategory}</span>
						<MacaronIcon name="close" size={12} />
					</button>
				{/if}
				{#if selectedTag}
					<button type="button" class="av01-active-chip is-tag" onclick={() => onSelectTag(null)}>
						<span>#{selectedTag}</span>
						<MacaronIcon name="close" size={12} />
					</button>
				{/if}
			</div>
		{/if}

		{#if paginatedPosts.length === 0}
			<div class="mj-journal-sheet av01-empty-posts">
				<img
					src={CURATED_EMPTY_STICKER}
					alt=""
					width="76"
					height="76"
					loading="lazy"
					decoding="async"
				/>
				<p>这组标签下面还没记笔记，点下方重置即可看全部糖纸手账~</p>
				<button
					type="button"
					class="av01-lace-btn av01-reset-btn"
					onclick={() => {
						onSelectCategory(null);
						onSelectTag(null);
					}}
				>
					查看全部文章
				</button>
			</div>
		{:else}
			<div class="av01-posts-flow" class:is-grid={viewMode === "grid"}>
				{#each paginatedPosts as post, pIdx (post.id)}
					<article class="mj-journal-sheet av01-post-card" class:is-pinned={post.pinned}>
						<!-- 内层草莓籽虚线边框 & 右上角蕾丝丝带书签角 -->
						<span class="av01-card-stitch" aria-hidden="true"></span>
						<span class={`av01-lace-bookmark tone-${pIdx % 4}`} aria-hidden="true"></span>

						<!-- 活页纸左侧 3 枚装订打孔 + 草莓虚线边栏线 -->
						<span class="av01-post-holes" aria-hidden="true"><i></i><i></i><i></i></span>
						<span class="av01-post-margin" aria-hidden="true"></span>

						<div class="av01-post-main">
							<div class="av01-post-meta">
								{#if post.pinned}
									<span class="mj-seal-chip is-dashed">置顶</span>
								{/if}
								{#if post.category}
									<button
										type="button"
										class="av01-post-cat"
										onclick={() => onSelectCategory(post.category)}
									>
										{post.category}
									</button>
								{/if}
								<time class="av01-post-date mj-tabular">{post.published}</time>
								{#if post.words > 0}
									<span class="av01-meta-sep" aria-hidden="true">·</span>
									<span class="mj-tabular">{formatWords(post.words)}</span>
								{/if}
								{#if post.minutes > 0}
									<span class="av01-meta-sep" aria-hidden="true">·</span>
									<span class="mj-tabular">约 {post.minutes} 分钟</span>
								{/if}
							</div>

							<h3 class="av01-post-title">
								<a href={post.url} class="av01-post-title-link" class:is-warm={post.pinned}>
									<span>{post.title}</span>
									{#if post.password}
										<span class="av01-lock-icon"><MacaronIcon name="lock" size={15} /></span>
									{/if}
								</a>
							</h3>

							{#if post.description}
								<p class="av01-post-excerpt">{post.description}</p>
							{/if}

							<div class="av01-post-foot">
								<div class="av01-post-tags">
									{#each post.tags.slice(0, 4) as tag (tag)}
										<button
											type="button"
											class="mj-washi-tag"
											class:is-selected={selectedTag === tag}
											onclick={() => {
												playZakkaSfx("sticker");
												onSelectTag(selectedTag === tag ? null : tag);
											}}
										>
											#{tag}
										</button>
									{/each}
								</div>
								<a href={post.url} class="av01-read-more">
									<span>阅读全文</span>
									<MacaronIcon name="arrow-right" size={13} />
								</a>
							</div>
						</div>

						{#if post.image}
							<a href={post.url} class="av01-post-cover" aria-label={post.title}>
								<img src={post.image} alt={post.title} loading="lazy" decoding="async" />
							</a>
						{/if}
					</article>
				{/each}
			</div>
		{/if}

		<!-- 柔和粉彩蕾丝花环 / 缝线椭圆分页条（绝无厚重深纯色块！） -->
		<nav class="av01-pagination" aria-label="文章分页">
			<div class="av01-page-ovals">
				<button
					type="button"
					class="av01-page-btn is-nav"
					disabled={currentPage <= 1}
					aria-label="上一页"
					onclick={() => goPage(currentPage - 1)}
				>
					<MacaronIcon name="chevron-left" size={15} />
				</button>

				{#each Array.from({ length: totalPages }, (_, i) => i + 1) as p (p)}
					<button
						type="button"
						class="av01-page-btn mj-tabular"
						class:is-current={p === currentPage}
						aria-current={p === currentPage ? "page" : undefined}
						onclick={() => goPage(p)}
					>
						<span class="av01-page-num">{p}</span>
					</button>
				{/each}

				<button
					type="button"
					class="av01-page-btn is-nav"
					disabled={currentPage >= totalPages}
					aria-label="下一页"
					onclick={() => goPage(currentPage + 1)}
				>
					<MacaronIcon name="chevron-right" size={15} />
				</button>
			</div>

			<a href="/archive/" class="av01-lace-btn av01-archive-link">
				<span>查看全部归档</span>
				<MacaronIcon name="arrow-right" size={14} />
			</a>
		</nav>
	</section>
</div>

<style>
	.av01-center-feed {
		display: flex;
		flex-direction: column;
		gap: 1.65rem;
		padding-top: 0.45rem;
	}

	.av01-divider-count {
		margin-bottom: 0.14rem;
		font-family: var(--mj-font-mono);
		font-size: 0.74rem;
		color: var(--mj-ink-3);
		white-space: nowrap;
	}

	/* =====================================================================
	   独特悬停编排：蕾丝书签角垂展 + 内缝边框柔亮 + 标题波浪丝带线（零 translateY 抖动）
	   ===================================================================== */
	.av01-projects-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.05rem;
	}

	.av01-project-card {
		position: relative;
		display: flex;
		flex-direction: column;
		padding: 0.92rem;
		border-radius: 10px;
	}

	.av01-card-stitch {
		position: absolute;
		inset: 5px;
		border-radius: 7px;
		border: 1.25px dashed transparent;
		pointer-events: none;
		z-index: 1;
		transition: border-color 0.24s ease;
	}

	.av01-project-card:hover .av01-card-stitch,
	.av01-post-card:hover .av01-card-stitch {
		border-color: color-mix(in srgb, var(--mj-accent) 52%, transparent);
	}

	/* 右上角蕾丝丝带书签角（常态乖巧露角，悬停优雅向下垂展，严禁移出外框边界） */
	.av01-lace-bookmark {
		--bm-color: var(--mj-pink);
		--bm-soft: var(--mj-pink-soft);
		position: absolute;
		top: 0;
		right: 18px;
		width: 18px;
		height: 26px;
		z-index: 6;
		background-color: var(--bm-soft);
		border: 1.25px dashed var(--bm-color);
		border-top: none;
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 76%, 0 100%);
		transform-origin: top center;
		transform: scaleY(0.54);
		opacity: 0.72;
		pointer-events: none;
		transition:
			transform 0.32s var(--av01-spring),
			opacity 0.22s ease;
	}

	.av01-lace-bookmark.tone-1 { --bm-color: var(--mj-mint); --bm-soft: var(--mj-mint-soft); }
	.av01-lace-bookmark.tone-2 { --bm-color: var(--mj-sky); --bm-soft: var(--mj-sky-soft); }
	.av01-lace-bookmark.tone-3 { --bm-color: var(--mj-lavender); --bm-soft: var(--mj-lavender-soft); }

	.av01-project-card:hover .av01-lace-bookmark,
	.av01-post-card:hover .av01-lace-bookmark {
		transform: scaleY(1);
		opacity: 1;
	}

	.av01-project-cover {
		position: relative;
		z-index: 2;
		display: block;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
		overflow: hidden;
		background: var(--av01-paper-inset);
		border: 1px solid var(--mj-border);
	}

	.av01-project-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		transition: transform 0.38s var(--av01-ease), filter 0.24s ease;
	}

	:global(html.dark) .av01-project-cover img,
	:global(html.dark) .av01-post-cover img {
		filter: brightness(0.9) contrast(1.02);
	}

	.av01-project-card:hover .av01-project-cover img {
		transform: scale(1.035);
	}

	.av01-hang-tag {
		position: absolute;
		top: 9px;
		right: 9px;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.16rem 0.5rem 0.16rem 0.4rem;
		border-radius: 6px;
		background-color: var(--av01-paper);
		border: 1.2px dashed color-mix(in srgb, var(--mj-mint) 68%, var(--mj-border));
		box-shadow: 0 2px 6px rgba(64, 34, 46, 0.1);
		color: var(--mj-mint-ink);
		font-size: 0.68rem;
		font-weight: 700;
	}

	.av01-hang-tag.is-dev {
		border-color: color-mix(in srgb, var(--mj-seal) 62%, var(--mj-border));
		color: var(--mj-seal-ink);
	}

	.av01-hang-hole {
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--av01-bg);
		border: 1px solid currentColor;
	}

	.av01-project-body {
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		flex: 1;
		padding: 0.82rem 0.32rem 0.22rem;
	}

	.av01-project-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	/* 卡片悬停时联动标题丝带波浪下划线顺滑书写 */
	.av01-project-title,
	.av01-post-title-link {
		position: relative;
		display: inline-block;
		max-width: 100%;
		color: var(--mj-ink);
		text-decoration: none;
		padding-bottom: 5px;
		transition: color 0.2s ease;
	}

	.av01-project-title {
		font-family: var(--mj-font-display);
		font-size: 1.05rem;
		font-weight: 700;
		line-height: 1.44;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.av01-project-title::after,
	.av01-post-title-link::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 6px;
		background-image: var(--av01-wave-accent);
		background-repeat: repeat-x;
		background-size: 20px 6px;
		clip-path: inset(0 100% 0 0);
		opacity: 0.78;
		pointer-events: none;
		transition: clip-path 0.52s var(--av01-ease), opacity 0.2s ease;
	}

	.av01-post-title-link.is-warm::after {
		background-image: var(--av01-wave-lemon);
	}

	.av01-project-card:hover .av01-project-title,
	.av01-project-title:focus-visible,
	.av01-post-card:hover .av01-post-title-link,
	.av01-post-title-link:focus-visible {
		color: var(--mj-accent-ink);
	}

	.av01-project-card:hover .av01-project-title::after,
	.av01-project-title:focus-visible::after,
	.av01-post-card:hover .av01-post-title-link::after,
	.av01-post-title-link:focus-visible::after {
		clip-path: inset(0 0% 0 0);
		opacity: 0.96;
	}

	.av01-project-date {
		flex-shrink: 0;
		font-family: var(--mj-font-mono);
		font-size: 0.7rem;
		color: var(--mj-ink-3);
	}

	.av01-project-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.34rem;
		margin-top: 0.44rem;
	}

	.av01-mini-tag {
		padding: 0.12rem 0.48rem;
		border-radius: 5px;
		background-color: var(--av01-paper-blush);
		border: 1px dashed color-mix(in srgb, var(--av01-stitch-muted) 80%, transparent);
		color: var(--mj-ink-2);
		font-size: 0.69rem;
		font-weight: 600;
		line-height: 1.3;
		white-space: nowrap;
	}

	.av01-project-desc {
		margin: 0.5rem 0 0.78rem;
		font-size: 0.83rem;
		line-height: 1.64;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		flex: 1;
	}

	.av01-project-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		padding-top: 0.58rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-project-links {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.av01-gh-star-pill {
		display: inline-flex;
		align-items: stretch;
		border-radius: 8px;
		border: 1.4px dashed var(--av01-stitch);
		background-color: var(--av01-paper);
		color: var(--mj-accent-ink);
		font-size: 0.73rem;
		font-weight: 700;
		text-decoration: none;
		overflow: hidden;
		transition: border-color 0.18s ease, background-color 0.18s ease;
	}

	.av01-gh-star-pill:hover {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
	}

	.av01-gh-main {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.24rem 0.5rem 0.24rem 0.54rem;
	}

	.av01-gh-sep {
		width: 1px;
		border-left: 1px dashed color-mix(in srgb, var(--mj-accent) 44%, transparent);
	}

	.av01-gh-num {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
		padding: 0.24rem 0.52rem 0.24rem 0.46rem;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 50%, var(--av01-paper));
		font-family: var(--mj-font-mono);
		font-weight: 700;
	}

	.av01-proj-ext {
		display: inline-flex;
		align-items: center;
		gap: 0.26rem;
		padding: 0.24rem 0.58rem;
		border-radius: 8px;
		border: 1.4px dashed var(--av01-stitch-muted);
		background-color: var(--av01-paper);
		color: var(--mj-ink-2);
		font-size: 0.73rem;
		font-weight: 600;
		text-decoration: none;
		transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease;
	}

	.av01-proj-ext:hover {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 70%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	.av01-proj-detail {
		display: inline-flex;
		align-items: center;
		gap: 0.1rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		text-decoration: none;
		margin-left: auto;
		transition: gap 0.2s var(--av01-ease);
	}

	.av01-proj-detail:hover { gap: 0.28rem; }

	/* 筛选条 */
	.av01-articles-section {
		scroll-margin-top: calc(var(--mj-nav-h) + 1.2rem);
	}

	.av01-filter-strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.58rem 0.84rem;
		margin-bottom: 1.15rem;
	}

	.av01-filter-pills {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.38rem;
	}

	.av01-filter-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
		height: 1.98rem;
		padding: 0 0.74rem;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.81rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
	}

	.av01-filter-pill:hover,
	.av01-filter-pill.is-active {
		background-color: var(--mj-accent-soft);
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.av01-pill-count {
		font-family: var(--mj-font-mono);
		font-size: 0.69rem;
		opacity: 0.76;
	}

	.av01-filter-actions {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.av01-mini-action {
		gap: 0.28rem;
		height: 1.96rem;
		padding: 0 0.64rem;
		font-size: 0.75rem;
		font-weight: 700;
	}

	.av01-mini-action.is-icon {
		width: 1.96rem;
		padding: 0;
		border-radius: 999px;
	}

	.av01-view-switch {
		display: inline-flex;
		gap: 2px;
		padding: 2px;
		border-radius: 8px;
		border: 1px solid var(--mj-border);
		background-color: var(--av01-paper-blush);
	}

	.av01-view-btn {
		width: 1.76rem;
		height: 1.66rem;
		border-radius: 6px;
		border: none;
		background: transparent;
		color: var(--mj-ink-3);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		transition: background-color 0.16s ease, color 0.16s ease;
	}

	.av01-view-btn:hover,
	.av01-view-btn.is-active {
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.av01-active-filter-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
		margin-bottom: 0.85rem;
		padding: 0 0.2rem;
		font-size: 0.78rem;
		color: var(--mj-ink-3);
	}

	.av01-active-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.6rem;
		border-radius: 7px;
		border: 1px dashed var(--mj-accent);
		background-color: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.76rem;
		font-weight: 700;
		cursor: pointer;
	}

	.av01-active-chip.is-tag {
		border-color: var(--mj-lavender);
		background-color: var(--mj-lavender-soft);
		color: var(--mj-lavender-ink);
	}

	/* 文章卡片流 */
	.av01-posts-flow {
		display: flex;
		flex-direction: column;
		gap: 1.32rem;
	}

	.av01-posts-flow.is-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.24rem 1.05rem;
	}

	.av01-post-card {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 216px;
		gap: 1.25rem;
		padding: 1.24rem 1.38rem 1.24rem 2.95rem;
		align-items: stretch;
	}

	.av01-post-card:not(:has(.av01-post-cover)) {
		grid-template-columns: minmax(0, 1fr);
	}

	.av01-posts-flow.is-grid .av01-post-card {
		display: flex;
		flex-direction: column-reverse;
		gap: 0.9rem;
		padding: 1.08rem 1.15rem 1.18rem 2.75rem;
	}

	.av01-post-card.is-pinned {
		--mj-sheet-bg: color-mix(in srgb, var(--mj-lemon-note) 38%, var(--av01-paper));
	}

	.av01-post-holes {
		position: absolute;
		top: 22px;
		bottom: 22px;
		left: 11px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		pointer-events: none;
		z-index: 3;
	}

	.av01-post-holes i {
		display: block;
		width: 11px;
		height: 11px;
		border-radius: 999px;
		background: var(--av01-bg);
		border: 1.25px solid color-mix(in srgb, var(--av01-lace-stroke) 82%, var(--mj-border-strong));
		box-shadow: inset 0 1px 2px rgba(84, 46, 56, 0.14);
	}

	.av01-post-margin {
		position: absolute;
		top: 12px;
		bottom: 12px;
		left: 30px;
		width: 0;
		border-left: 1.2px dashed color-mix(in srgb, var(--mj-accent) 34%, transparent);
		pointer-events: none;
		z-index: 3;
	}

	.av01-post-main {
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.av01-post-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.42rem;
		margin-bottom: 0.5rem;
		font-size: 0.76rem;
		color: var(--mj-ink-3);
	}

	.av01-post-cat {
		padding: 0.12rem 0.52rem;
		border-radius: 6px;
		border: 1px dashed color-mix(in srgb, var(--mj-sky) 55%, transparent);
		background-color: var(--mj-sky-soft);
		color: var(--mj-sky-ink);
		font-size: 0.71rem;
		font-weight: 700;
		cursor: pointer;
	}

	.av01-meta-sep { opacity: 0.48; }

	.av01-post-title {
		margin: 0 0 0.52rem;
		font-family: var(--mj-font-display);
		font-size: 1.14rem;
		font-weight: 700;
		line-height: 1.5;
		color: var(--mj-ink);
	}

	.av01-lock-icon {
		display: inline-flex;
		vertical-align: middle;
		margin-left: 0.26rem;
		color: var(--mj-ink-3);
	}

	.av01-post-excerpt {
		margin: 0 0 0.88rem;
		font-size: 0.91rem;
		line-height: 1.76;
		color: var(--mj-ink-2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		flex: 1;
	}

	.av01-post-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-top: auto;
	}

	.av01-post-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.av01-read-more {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.24rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
		text-decoration: none;
		padding: 0.08rem 0.22rem 0.2rem;
		transition: gap 0.22s var(--av01-ease);
	}

	.av01-read-more:hover { gap: 0.42rem; }

	.av01-post-cover {
		position: relative;
		z-index: 2;
		display: block;
		width: 216px;
		height: 142px;
		align-self: center;
		padding: 5px;
		border-radius: 10px;
		background-color: var(--av01-paper);
		border: 1.2px dashed color-mix(in srgb, var(--av01-lace-stroke) 62%, var(--mj-border));
		box-shadow: 0 4px 10px -5px rgba(84, 46, 56, 0.16);
		overflow: hidden;
		flex-shrink: 0;
	}

	.av01-posts-flow.is-grid .av01-post-cover {
		width: 100%;
		height: auto;
		align-self: stretch;
		aspect-ratio: 16 / 9;
	}

	.av01-post-cover img {
		width: 100%;
		height: 100%;
		border-radius: 6px;
		object-fit: cover;
		display: block;
		transition: transform 0.38s var(--av01-ease);
	}

	.av01-post-card:hover .av01-post-cover img {
		transform: scale(1.04);
	}

	.av01-empty-posts {
		padding: 2.4rem 1.5rem;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.7rem;
		color: var(--mj-ink-2);
	}

	.av01-reset-btn {
		padding: 0.44rem 0.98rem;
		color: var(--mj-accent-ink);
		font-size: 0.82rem;
		font-weight: 700;
	}

	/* 柔和粉彩蕾丝花环 / 缝线椭圆分页条（严禁沉重实心大色块！） */
	.av01-pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 1.48rem;
		padding-top: 0.96rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-page-ovals {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
	}

	.av01-page-btn {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2.42rem;
		height: 2.1rem;
		padding: 0 0.56rem;
		border-radius: 999px;
		border: 1.3px dashed color-mix(in srgb, var(--av01-stitch-muted) 88%, transparent);
		background-color: var(--av01-paper);
		color: var(--mj-ink-2);
		font-family: var(--mj-font-mono);
		font-size: 0.84rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			background-color 0.18s ease,
			color 0.18s ease,
			box-shadow 0.2s ease;
	}

	.av01-page-btn.is-nav {
		min-width: 2.15rem;
		padding: 0;
	}

	.av01-page-btn:hover:not(:disabled),
	.av01-page-btn:focus-visible:not(:disabled) {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	/* 当前页：粉彩蕾丝双环缝线椭圆 + 顶部小草莓籽点缀（零厚重实心块） */
	.av01-page-btn.is-current {
		border: 1.6px dashed var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 84%, var(--av01-paper));
		color: var(--mj-accent-ink);
		font-weight: 800;
		box-shadow:
			inset 0 0 0 2.5px var(--av01-paper),
			0 0 0 2.5px color-mix(in srgb, var(--mj-accent-soft) 74%, transparent);
	}

	.av01-page-btn.is-current::before {
		content: "";
		position: absolute;
		top: -3.5px;
		left: 50%;
		transform: translateX(-50%);
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--mj-accent);
		border: 1px solid var(--av01-paper);
	}

	.av01-page-btn:disabled {
		opacity: 0.34;
		cursor: not-allowed;
	}

	.av01-archive-link {
		gap: 0.34rem;
		padding: 0.44rem 0.94rem;
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 700;
	}

	@media (max-width: 720px) {
		.av01-projects-grid,
		.av01-posts-flow.is-grid {
			grid-template-columns: 1fr;
		}
		.av01-post-card {
			display: flex;
			flex-direction: column-reverse;
			gap: 0.85rem;
			padding: 1rem 1.05rem 1rem 2.55rem;
		}
		.av01-post-cover {
			width: 100%;
			height: auto;
			align-self: stretch;
			aspect-ratio: 16 / 9;
		}
	}
</style>
