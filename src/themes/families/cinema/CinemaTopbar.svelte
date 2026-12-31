<script lang="ts">
import { onMount } from "svelte";
import SiteStyleSwitcher from "@/components/home-themes/SiteStyleSwitcher.svelte";
import { siteActions } from "@/core/siteActions";
import type { SiteNavItem } from "@/themes/contracts";

interface Props {
	siteTitle: string;
	navLinks: SiteNavItem[];
	currentPath: string;
	isDark: boolean;
	onToggleDark: () => void;
}

let { siteTitle, navLinks, currentPath, isDark, onToggleDark }: Props =
	$props();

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
	const handleCloseOverlays = () => {
		mobileMenuOpen = false;
	};
	document.addEventListener("keydown", handleKeydown);
	document.addEventListener("swup:content:replace", handleSwupReplace);
	window.addEventListener("mj:close-nav-menus", handleCloseOverlays);
	return () => {
		document.removeEventListener("keydown", handleKeydown);
		document.removeEventListener("swup:content:replace", handleSwupReplace);
		window.removeEventListener("mj:close-nav-menus", handleCloseOverlays);
	};
});
</script>

<header class="cinema-topbar" aria-label="影院家族导航栏">
	<div class="cinema-topbar-inner">
		<a href="/" class="cinema-brand">
			<span class="cinema-brand-dot" aria-hidden="true"></span>
			<span class="cinema-brand-title">{siteTitle}</span>
			<span class="cinema-dev-pill">CINEMA · DEV</span>
		</a>

		<nav class="cinema-nav" aria-label="主导航">
			{#each primaryLinks as link (link.url)}
				<a
					href={link.url}
					class="cinema-nav-link"
					class:is-active={currentPath === link.url.replace(/\/+$/, "") || (link.url === "/" && currentPath === "/")}
					target={link.external ? "_blank" : undefined}
					rel={link.external ? "noopener noreferrer" : undefined}
				>
					{link.name}
				</a>
			{/each}
		</nav>

		<div class="cinema-actions">
			<button
				type="button"
				class="cinema-action-btn cinema-menu-btn"
				aria-label="展开站点导航菜单"
				aria-expanded={mobileMenuOpen}
				aria-controls="cinema-mobile-nav"
				onclick={() => {
					mobileMenuOpen = !mobileMenuOpen;
				}}
			>
				{mobileMenuOpen ? "收起" : "导航"}
			</button>
			<button
				type="button"
				class="cinema-action-btn"
				aria-label="打开全站搜索"
				onclick={() => siteActions.openSearch()}
			>
				搜索
			</button>
			<button
				type="button"
				class="cinema-action-btn"
				aria-label={isDark ? "切换亮色模式" : "切换暗色模式"}
				onclick={onToggleDark}
			>
				{isDark ? "亮色" : "暗色"}
			</button>
			<SiteStyleSwitcher variant="macaron" placement="down" />
		</div>
	</div>

	{#if mobileMenuOpen}
		<nav
			id="cinema-mobile-nav"
			class="cinema-mobile-nav"
			aria-label="移动端主导航"
		>
			{#each primaryLinks as link (link.url)}
				<a
					href={link.url}
					class="cinema-mobile-link"
					class:is-active={currentPath === link.url.replace(/\/+$/, "") || (link.url === "/" && currentPath === "/")}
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

<style>
	.cinema-topbar {
		position: sticky;
		top: 0;
		z-index: 80;
		width: 100%;
		background-color: var(--site-surface);
		border-bottom: 1px solid var(--site-border);
	}

	.cinema-topbar-inner {
		max-width: 1120px;
		margin: 0 auto;
		min-height: 64px;
		padding: 0 1.25rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		box-sizing: border-box;
	}

	.cinema-brand {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		font-weight: 700;
		font-size: 1rem;
		color: var(--site-ink);
		text-decoration: none;
		white-space: nowrap;
	}

	.cinema-brand-title {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.cinema-brand-dot {
		width: 0.65rem;
		height: 0.65rem;
		border-radius: 999px;
		background: var(--site-accent);
		flex-shrink: 0;
	}

	.cinema-dev-pill {
		font-size: 0.65rem;
		letter-spacing: 0.08em;
		padding: 0.12rem 0.42rem;
		border-radius: 4px;
		background: var(--site-accent-soft);
		color: var(--site-accent-ink);
		border: 1px solid var(--site-border-strong);
		flex-shrink: 0;
	}

	.cinema-nav {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		overflow-x: auto;
	}

	.cinema-nav-link {
		padding: 0.38rem 0.68rem;
		border-radius: 6px;
		font-size: 0.86rem;
		font-weight: 600;
		color: var(--site-ink-dim);
		text-decoration: none;
		white-space: nowrap;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.cinema-nav-link:hover,
	.cinema-nav-link.is-active {
		background: var(--site-accent-soft);
		color: var(--site-accent-ink);
	}

	.cinema-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		flex-shrink: 0;
	}

	.cinema-action-btn {
		height: 2.1rem;
		padding: 0 0.72rem;
		border-radius: 6px;
		border: 1px solid var(--site-border-strong);
		background: var(--site-surface-warm);
		color: var(--site-ink);
		font-size: 0.8rem;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}

	.cinema-action-btn:hover {
		background: var(--site-accent-soft);
		color: var(--site-accent-ink);
	}

	.cinema-menu-btn {
		display: none;
	}

	.cinema-mobile-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0.55rem 0.75rem 0.7rem;
		border-top: 1px solid var(--site-border);
		background: var(--site-surface-warm);
	}

	.cinema-mobile-link {
		padding: 0.36rem 0.7rem;
		border-radius: 6px;
		border: 1px solid var(--site-border);
		background: var(--site-surface);
		color: var(--site-ink);
		font-size: 0.8rem;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
	}

	.cinema-mobile-link.is-active {
		border-color: var(--site-accent);
		background: var(--site-accent-soft);
		color: var(--site-accent-ink);
	}

	@media (width < 768px) {
		.cinema-topbar-inner {
			min-height: 56px;
			padding: 0 0.75rem;
			gap: 0.4rem;
		}

		.cinema-brand {
			font-size: 0.88rem;
			gap: 0.35rem;
		}

		.cinema-dev-pill,
		.cinema-nav {
			display: none;
		}

		.cinema-menu-btn {
			display: inline-flex;
			align-items: center;
			justify-content: center;
		}

		.cinema-actions {
			gap: 0.28rem;
		}

		.cinema-action-btn {
			height: 1.95rem;
			padding: 0 0.48rem;
			font-size: 0.74rem;
		}
	}
</style>
