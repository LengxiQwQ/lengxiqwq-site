<script lang="ts">
import { onMount } from "svelte";
import { siteActions } from "@/core/siteActions";
import type { FamilyChromeSlotProps } from "@/themes/contracts";
import SiteStyleSwitcher from "./SiteStyleSwitcher.svelte";

let {
	slot,
	siteTitle,
	navLinks,
	currentPath,
	isDark,
	onToggleDark,
	shellData,
	profile,
	stats,
}: FamilyChromeSlotProps = $props();

const resolvedProfile = $derived(profile ?? shellData?.profile ?? null);
const resolvedStats = $derived(stats ?? shellData?.stats ?? null);

let mobileMenuOpen = $state(false);

const primaryLinks = $derived(
	navLinks
		.flatMap((item) =>
			item.children?.length
				? item.children.slice(0, 2)
				: item.url && item.url !== "#"
					? [item]
					: [],
		)
		.slice(0, 6),
);

function scheduleCloseMobileMenu() {
	setTimeout(() => {
		mobileMenuOpen = false;
	}, 0);
}

onMount(() => {
	const handleKeydown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && mobileMenuOpen) {
			mobileMenuOpen = false;
		}
	};
	const handleSwupReplace = () => {
		mobileMenuOpen = false;
	};
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:content:replace", handleSwupReplace);
	return () => {
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:content:replace", handleSwupReplace);
	};
});
</script>

{#if slot === "top"}
	<header class="generic-chrome-topbar" aria-label="站点导航栏">
		<div class="generic-chrome-inner">
			<a href="/" class="generic-chrome-brand">{siteTitle}</a>
			<nav class="generic-chrome-nav" aria-label="主导航">
				{#each primaryLinks as link (link.url)}
					<a
						href={link.url}
						class="generic-chrome-link"
						class:is-active={currentPath === link.url.replace(/\/+$/, "") || (link.url === "/" && currentPath === "/")}
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
					>
						{link.name}
					</a>
				{/each}
			</nav>
			<div class="generic-chrome-actions">
				<button
					type="button"
					class="generic-chrome-btn generic-chrome-menu-btn"
					aria-expanded={mobileMenuOpen}
					onclick={() => {
						mobileMenuOpen = !mobileMenuOpen;
					}}
				>
					{mobileMenuOpen ? "收起" : "导航"}
				</button>
				<button
					type="button"
					class="generic-chrome-btn"
					aria-label="打开全站搜索"
					onclick={() => siteActions.openSearch()}
				>
					搜索
				</button>
				<button
					type="button"
					class="generic-chrome-btn"
					aria-label={isDark ? "切换亮色模式" : "切换暗色模式"}
					onclick={onToggleDark}
				>
					{isDark ? "亮色" : "暗色"}
				</button>
				<SiteStyleSwitcher variant="macaron" placement="down" />
			</div>
		</div>
		{#if mobileMenuOpen}
			<nav class="generic-chrome-mobile-nav" aria-label="移动端主导航">
				{#each primaryLinks as link (link.url)}
					<a
						href={link.url}
						class="generic-chrome-mobile-link"
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
						onclick={scheduleCloseMobileMenu}
					>
						{link.name}
					</a>
				{/each}
			</nav>
		{/if}
	</header>
{:else if slot === "left" && resolvedProfile}
	<aside class="generic-chrome-rail" aria-label="站点信息栏">
		<div class="generic-chrome-card">
			<div class="generic-chrome-owner">{resolvedProfile.name}</div>
			{#if resolvedProfile.bio}
				<p class="generic-chrome-bio">{resolvedProfile.bio}</p>
			{/if}
		</div>
	</aside>
{:else if slot === "right" && resolvedStats}
	<aside class="generic-chrome-rail" aria-label="站点统计栏">
		<div class="generic-chrome-card">
			<div class="generic-chrome-stat-row">
				<span>文章</span>
				<strong>{resolvedStats.postCount}</strong>
			</div>
			<div class="generic-chrome-stat-row">
				<span>项目</span>
				<strong>{resolvedStats.projectCount}</strong>
			</div>
			<div class="generic-chrome-stat-row">
				<span>动态</span>
				<strong>{resolvedStats.dynamicCount}</strong>
			</div>
		</div>
	</aside>
{:else if slot === "bottom"}
	<footer class="generic-chrome-footer">
		<span>{siteTitle}</span>
	</footer>
{/if}

<style>
	.generic-chrome-topbar {
		position: sticky;
		top: 0;
		z-index: 80;
		width: 100%;
		background-color: var(--site-surface, var(--mj-paper, #ffffff));
		border-bottom: 1px solid var(--site-border, var(--mj-border, #e2e8f0));
		color: var(--site-ink, var(--mj-ink, #1e293b));
	}

	.generic-chrome-inner {
		max-width: 1120px;
		margin: 0 auto;
		min-height: 60px;
		padding: 0 1rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		box-sizing: border-box;
	}

	.generic-chrome-brand {
		font-weight: 700;
		color: inherit;
		text-decoration: none;
		white-space: nowrap;
	}

	.generic-chrome-nav {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		overflow-x: auto;
	}

	.generic-chrome-link {
		padding: 0.35rem 0.65rem;
		border-radius: 6px;
		font-size: 0.85rem;
		color: inherit;
		text-decoration: none;
		white-space: nowrap;
	}

	.generic-chrome-link.is-active,
	.generic-chrome-link:hover {
		background-color: var(--site-accent-soft, var(--mj-accent-soft, #eef2ff));
		color: var(--site-accent-ink, var(--mj-accent-ink, #3730a3));
	}

	.generic-chrome-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		flex-shrink: 0;
	}

	.generic-chrome-btn {
		height: 2rem;
		padding: 0 0.65rem;
		border-radius: 6px;
		border: 1px solid var(--site-border-strong, var(--mj-border-strong, #cbd5e1));
		background: transparent;
		color: inherit;
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
	}

	.generic-chrome-menu-btn {
		display: none;
	}

	.generic-chrome-mobile-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0.5rem 0.75rem 0.7rem;
		border-top: 1px solid var(--site-border, var(--mj-border, #e2e8f0));
	}

	.generic-chrome-mobile-link {
		padding: 0.32rem 0.65rem;
		border-radius: 6px;
		border: 1px solid var(--site-border, var(--mj-border, #e2e8f0));
		color: inherit;
		font-size: 0.8rem;
		text-decoration: none;
	}

	.generic-chrome-rail {
		width: 100%;
	}

	.generic-chrome-card {
		padding: 1rem;
		border-radius: 10px;
		border: 1px solid var(--site-border, var(--mj-border, #e2e8f0));
		background-color: var(--site-surface, var(--mj-paper, #ffffff));
		color: var(--site-ink, var(--mj-ink, #1e293b));
	}

	.generic-chrome-owner {
		font-weight: 700;
		font-size: 0.96rem;
		margin-bottom: 0.35rem;
	}

	.generic-chrome-bio {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.5;
		opacity: 0.8;
	}

	.generic-chrome-stat-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.25rem 0;
		font-size: 0.82rem;
	}

	.generic-chrome-footer {
		max-width: 1120px;
		margin: 2rem auto 1.5rem;
		padding: 1rem 1.25rem;
		text-align: center;
		font-size: 0.8rem;
		opacity: 0.75;
	}

	@media (width < 768px) {
		.generic-chrome-nav {
			display: none;
		}
		.generic-chrome-menu-btn {
			display: inline-flex;
			align-items: center;
		}
	}
</style>
