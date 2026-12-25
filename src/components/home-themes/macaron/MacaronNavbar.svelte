<script lang="ts">
import { onMount } from "svelte";
import SiteStyleSwitcher from "../SiteStyleSwitcher.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type {
	MacaronAccentKey,
	MacaronNavItem,
	MacaronSiteSwitcherItem,
} from "./types";
import { playZakkaSfx } from "./zakkaSfx";

interface Props {
	siteTitle: string;
	siteLogo: string;
	navLinks: MacaronNavItem[];
	siteSwitcher: MacaronSiteSwitcherItem[];
	isDark: boolean;
	isPlayingMusic: boolean;
	sfxEnabled: boolean;
	activeAccent: MacaronAccentKey;
	onOpenSearch: () => void;
	onToggleMusic: () => void;
	onToggleDark: () => void;
	onToggleSfx: () => void;
	onChangeAccent: (accent: MacaronAccentKey) => void;
}

let {
	siteTitle,
	siteLogo,
	navLinks,
	siteSwitcher,
	isDark,
	isPlayingMusic,
	sfxEnabled,
	activeAccent,
	onOpenSearch,
	onToggleMusic,
	onToggleDark,
	onToggleSfx,
	onChangeAccent,
}: Props = $props();

const ACCENT_PRESETS: Array<{
	key: MacaronAccentKey;
	label: string;
	color: string;
}> = [
	{ key: "strawberry", label: "草莓奶昔", color: "#DF7B97" },
	{ key: "mint", label: "薄荷汽水", color: "#63B496" },
	{ key: "sky", label: "海盐晴空", color: "#6EAADC" },
	{ key: "lavender", label: "芋泥薰衣草", color: "#A690DC" },
	{ key: "lemon", label: "奶油柠檬", color: "#E7C055" },
];

let openDropdown = $state<string | null>(null);
let siteMenuOpen = $state(false);
let paletteOpen = $state(false);
let mobileDrawerOpen = $state(false);
let isPinned = $state(false);
let menuPlacement = $state<"up" | "down">("up");
let sentinelEl: HTMLDivElement | null = $state(null);
let headerEl: HTMLElement | null = $state(null);
let hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
let lastHoverOpenedName: string | null = null;
let lastHoverOpenedAt = 0;

function updateMenuPlacement() {
	if (!headerEl || typeof window === "undefined") return;
	const rect = headerEl.getBoundingClientRect();
	const spaceBelow = window.innerHeight - rect.bottom;
	const spaceAbove = rect.top;
	menuPlacement = spaceBelow < 320 && spaceAbove > spaceBelow ? "up" : "down";
}

function clearHoverCloseTimer() {
	if (hoverCloseTimer) {
		clearTimeout(hoverCloseTimer);
		hoverCloseTimer = null;
	}
}

function notifyCloseStyleSwitcher() {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new CustomEvent("mj:close-style-switcher"));
	}
}

function closeAllMenus() {
	clearHoverCloseTimer();
	openDropdown = null;
	siteMenuOpen = false;
	paletteOpen = false;
}

function handleGroupMouseEnter(name: string) {
	clearHoverCloseTimer();
	updateMenuPlacement();
	siteMenuOpen = false;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	if (openDropdown !== name) {
		lastHoverOpenedName = name;
		lastHoverOpenedAt = performance.now();
		openDropdown = name;
	}
}

function handleGroupMouseLeave(name: string) {
	clearHoverCloseTimer();
	hoverCloseTimer = setTimeout(() => {
		if (openDropdown === name) {
			openDropdown = null;
		}
	}, 150);
}

function toggleDropdown(name: string) {
	clearHoverCloseTimer();
	updateMenuPlacement();
	siteMenuOpen = false;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	// 刚由悬停展开 450ms 内的点击保持展开，避免“鼠标移上去再点击反而关掉”
	if (
		openDropdown === name &&
		lastHoverOpenedName === name &&
		performance.now() - lastHoverOpenedAt < 450
	) {
		lastHoverOpenedAt = 0;
		return;
	}
	lastHoverOpenedName = null;
	openDropdown = openDropdown === name ? null : name;
}

function toggleSiteMenu() {
	clearHoverCloseTimer();
	updateMenuPlacement();
	openDropdown = null;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
	siteMenuOpen = !siteMenuOpen;
}

function togglePalette() {
	clearHoverCloseTimer();
	updateMenuPlacement();
	openDropdown = null;
	siteMenuOpen = false;
	notifyCloseStyleSwitcher();
	paletteOpen = !paletteOpen;
}

// 移动端抽屉展开时锁定底层页面滚动，避免滚动穿透
$effect(() => {
	if (typeof document === "undefined") return;
	if (!mobileDrawerOpen) return;
	const prevOverflow = document.documentElement.style.overflow;
	document.documentElement.style.overflow = "hidden";
	return () => {
		document.documentElement.style.overflow = prevOverflow;
	};
});

onMount(() => {
	let observer: IntersectionObserver | null = null;
	if (sentinelEl && typeof IntersectionObserver !== "undefined") {
		observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				isPinned = !entry.isIntersecting && entry.boundingClientRect.top <= 1;
				updateMenuPlacement();
			},
			{ threshold: [0, 1] },
		);
		observer.observe(sentinelEl);
	}

	let placementRaf = 0;
	const schedulePlacementSync = () => {
		if (placementRaf) return;
		placementRaf = requestAnimationFrame(() => {
			placementRaf = 0;
			updateMenuPlacement();
		});
	};

	const onStyleSwitcherOpen = () => {
		closeAllMenus();
	};

	const onPointerDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement | null;
		if (!headerEl || !target) return;
		if (!headerEl.contains(target) || target.closest(".site-style-switcher")) {
			closeAllMenus();
		}
	};

	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			closeAllMenus();
			mobileDrawerOpen = false;
		}
	};

	updateMenuPlacement();
	window.addEventListener("scroll", schedulePlacementSync, { passive: true });
	window.addEventListener("resize", schedulePlacementSync, { passive: true });
	window.addEventListener("mj:style-switcher-open", onStyleSwitcherOpen);
	document.addEventListener("pointerdown", onPointerDown);
	document.addEventListener("keydown", onKeyDown);

	return () => {
		clearHoverCloseTimer();
		if (placementRaf) cancelAnimationFrame(placementRaf);
		observer?.disconnect();
		window.removeEventListener("scroll", schedulePlacementSync);
		window.removeEventListener("resize", schedulePlacementSync);
		window.removeEventListener("mj:style-switcher-open", onStyleSwitcherOpen);
		document.removeEventListener("pointerdown", onPointerDown);
		document.removeEventListener("keydown", onKeyDown);
	};
});
</script>

<!-- 吸顶状态监听哨兵（位于大壁纸与底边柜台导航之间） -->
<div class="mj-nav-sentinel" bind:this={sentinelEl} aria-hidden="true"></div>

<header
	class="mj-navbar-wrap"
	class:is-pinned={isPinned}
	class:open-up={!isPinned}
	bind:this={headerEl}
>
	<nav class="mj-navbar" aria-label="主导航">
		<!-- 左侧：圆润头像 + 站点名 + 多站点切换下拉 -->
		<div class="mj-brand-box">
			{#if siteSwitcher.length > 0}
				<button
					type="button"
					class="mj-brand-btn"
					aria-haspopup="menu"
					aria-expanded={siteMenuOpen}
					onclick={toggleSiteMenu}
				>
					<img src={siteLogo} alt={siteTitle} class="mj-brand-avatar" width="32" height="32" />
					<span class="mj-brand-title">{siteTitle}</span>
					<span class="mj-brand-caret" class:open={siteMenuOpen}>
						<MacaronIcon name="chevron-down" size={14} />
					</span>
				</button>

				{#if siteMenuOpen}
					<div class="mj-menu-panel mj-site-panel" class:is-up={menuPlacement === "up"} role="menu">
						<div class="mj-menu-head">杂货铺分店</div>
						{#each siteSwitcher as item (item.title)}
							{#if item.disabled}
								<div class="mj-menu-item is-disabled" role="menuitem" aria-disabled="true">
									<span>{item.title}</span>
									<span class="mj-menu-tag">筹备中</span>
								</div>
							{:else}
								<a
									href={item.url}
									target={item.external ? "_blank" : undefined}
									rel={item.external ? "noopener noreferrer" : undefined}
									class="mj-menu-item"
									class:is-current={!item.external && item.url === "/"}
									role="menuitem"
									onclick={closeAllMenus}
								>
									<span>{item.title}</span>
									{#if !item.external && item.url === "/"}
										<span class="mj-menu-check"><MacaronIcon name="check" size={14} /></span>
									{:else if item.external}
										<span class="mj-menu-ext"><MacaronIcon name="external" size={13} /></span>
									{/if}
								</a>
							{/if}
						{/each}
					</div>
				{/if}
			{:else}
				<a href="/" class="mj-brand-btn">
					<img src={siteLogo} alt={siteTitle} class="mj-brand-avatar" width="32" height="32" />
					<span class="mj-brand-title">{siteTitle}</span>
				</a>
			{/if}
		</div>

		<!-- 中间：全站分组导航 -->
		<div class="mj-nav-links" role="menubar">
			{#each navLinks as link (link.name)}
				{#if link.children && link.children.length > 0}
					<div
						class="mj-nav-group"
						onmouseenter={() => handleGroupMouseEnter(link.name)}
						onmouseleave={() => handleGroupMouseLeave(link.name)}
					>
						<button
							type="button"
							class="mj-nav-link"
							class:is-open={openDropdown === link.name}
							aria-haspopup="menu"
							aria-expanded={openDropdown === link.name}
							onclick={() => toggleDropdown(link.name)}
						>
							{#if link.icon}
								<span class="mj-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
							{/if}
							<span>{link.name}</span>
							<span class="mj-nav-caret" class:open={openDropdown === link.name}>
								<MacaronIcon name="chevron-down" size={13} />
							</span>
						</button>

						{#if openDropdown === link.name}
							<div
								class="mj-menu-panel mj-nav-dropdown"
								class:is-up={menuPlacement === "up"}
								role="menu"
							>
								{#each link.children as child (child.name)}
									<a
										href={child.url}
										target={child.external ? "_blank" : undefined}
										rel={child.external ? "noopener noreferrer" : undefined}
										class="mj-menu-item"
										role="menuitem"
										onclick={closeAllMenus}
									>
										<span class="mj-menu-label">
											{#if child.icon}
												<span class="mj-menu-ico"><MacaronIcon name={child.icon} size={15} /></span>
											{/if}
											<span>{child.name}</span>
										</span>
										{#if child.external}
											<span class="mj-menu-ext"><MacaronIcon name="external" size={13} /></span>
										{/if}
									</a>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					<a
						href={link.url}
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
						class="mj-nav-link"
						class:is-active={link.url === "/"}
						role="menuitem"
					>
						{#if link.icon}
							<span class="mj-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
						{/if}
						<span>{link.name}</span>
						{#if link.badge}
							<span class="mj-nav-badge">{link.badge}</span>
						{/if}
					</a>
				{/if}
			{/each}
		</div>

		<!-- 右侧工具组 -->
		<div class="mj-tools">
			<button
				type="button"
				class="mj-search-btn"
				aria-label="搜索全站文章与项目"
				onclick={() => {
					playZakkaSfx("paper");
					onOpenSearch();
				}}
			>
				<MacaronIcon name="search" size={15} />
				<span class="mj-search-text">搜索</span>
				<kbd class="mj-kbd">Ctrl K</kbd>
			</button>

			<button
				type="button"
				class="mj-icon-btn mj-music-btn"
				class:is-playing={isPlayingMusic}
				aria-label={isPlayingMusic ? "暂停背景音乐" : "播放背景音乐"}
				onclick={onToggleMusic}
			>
				<MacaronIcon name="music" size={16} />
			</button>

			<button
				type="button"
				class="mj-icon-btn mj-sfx-btn"
				class:is-playing={sfxEnabled}
				aria-label={sfxEnabled ? "关闭杂货铺轻音效" : "开启杂货铺风铃与盖章轻音效"}
				onclick={onToggleSfx}
			>
				<MacaronIcon name={sfxEnabled ? "bell" : "bell-off"} size={15} />
			</button>

			<button
				type="button"
				class="mj-icon-btn mj-theme-mode-btn"
				aria-label={isDark ? "切换到奶油亮色手账" : "切换到台灯暗夜手账"}
				onclick={() => {
					playZakkaSfx("paper");
					onToggleDark();
				}}
			>
				<MacaronIcon name={isDark ? "sun" : "moon"} size={16} />
			</button>

			<div class="mj-palette-wrap">
				<button
					type="button"
					class="mj-icon-btn mj-palette-btn"
					class:is-open={paletteOpen}
					aria-label="调整马卡龙强调色"
					aria-haspopup="menu"
					aria-expanded={paletteOpen}
					onclick={togglePalette}
				>
					<MacaronIcon name="palette" size={16} />
				</button>

				{#if paletteOpen}
					<div
						class="mj-menu-panel mj-palette-panel"
						class:is-up={menuPlacement === "up"}
						role="menu"
					>
						<div class="mj-menu-head">马卡龙点缀色</div>
						<div class="mj-palette-grid">
							{#each ACCENT_PRESETS as item (item.key)}
								<button
									type="button"
									class="mj-palette-chip"
									class:is-selected={activeAccent === item.key}
									onclick={() => {
										playZakkaSfx("sticker");
										onChangeAccent(item.key);
										paletteOpen = false;
									}}
								>
									<span class="mj-swatch" style={`background:${item.color}`}></span>
									<span>{item.label}</span>
								</button>
							{/each}
						</div>
					</div>
				{/if}
			</div>

			<SiteStyleSwitcher variant="macaron" placement={menuPlacement} />

			<button
				type="button"
				class="mj-icon-btn mj-mobile-trigger"
				aria-label="展开导航菜单"
				aria-expanded={mobileDrawerOpen}
				onclick={() => (mobileDrawerOpen = !mobileDrawerOpen)}
			>
				<MacaronIcon name={mobileDrawerOpen ? "close" : "menu"} size={18} />
			</button>
		</div>
	</nav>
</header>

<!-- 移动端抽屉导航 -->
{#if mobileDrawerOpen}
	<div class="mj-drawer-backdrop" role="presentation" onclick={() => (mobileDrawerOpen = false)}>
		<div
			class="mj-drawer"
			role="dialog"
			aria-modal="true"
			aria-label="站点导航菜单"
			onclick={(e) => e.stopPropagation()}
		>
			<div class="mj-drawer-head">
				<div class="mj-drawer-brand">
					<img src={siteLogo} alt={siteTitle} width="28" height="28" />
					<span>{siteTitle}</span>
				</div>
				<button
					type="button"
					class="mj-icon-btn"
					aria-label="关闭导航菜单"
					onclick={() => (mobileDrawerOpen = false)}
				>
					<MacaronIcon name="close" size={17} />
				</button>
			</div>

			<div class="mj-drawer-body">
				{#each navLinks as link (link.name)}
					{#if link.children && link.children.length > 0}
						<div class="mj-drawer-group">
							<div class="mj-drawer-group-title">
								{#if link.icon}
									<span class="mj-drawer-ico"><MacaronIcon name={link.icon} size={14} /></span>
								{/if}
								<span>{link.name}</span>
							</div>
							<div class="mj-drawer-grid">
								{#each link.children as child (child.name)}
									<a
										href={child.url}
										target={child.external ? "_blank" : undefined}
										rel={child.external ? "noopener noreferrer" : undefined}
										class="mj-drawer-chip"
										onclick={() => (mobileDrawerOpen = false)}
									>
										<span class="mj-drawer-chip-label">
											{#if child.icon}
												<span class="mj-drawer-ico"><MacaronIcon name={child.icon} size={14} /></span>
											{/if}
											<span>{child.name}</span>
										</span>
										{#if child.external}
											<MacaronIcon name="external" size={12} />
										{/if}
									</a>
								{/each}
							</div>
						</div>
					{:else}
						<a
							href={link.url}
							class="mj-drawer-primary-link"
							onclick={() => (mobileDrawerOpen = false)}
						>
							<span class="mj-drawer-primary-label">
								{#if link.icon}
									<span class="mj-drawer-ico"><MacaronIcon name={link.icon} size={16} /></span>
								{/if}
								<span>{link.name}</span>
							</span>
							{#if link.badge}
								<span class="mj-nav-badge">{link.badge}</span>
							{/if}
						</a>
					{/if}
				{/each}

				<!-- 移动端补全马卡龙 5 色配色与轻音效切换 -->
				<div class="mj-drawer-prefs">
					<div class="mj-drawer-group-title">主题配色与音效</div>
					<div class="mj-drawer-accent-row">
						{#each ACCENT_PRESETS as item (item.key)}
							<button
								type="button"
								class="mj-drawer-swatch"
								class:is-selected={activeAccent === item.key}
								aria-label={`切换到${item.label}配色`}
								onclick={() => {
									playZakkaSfx("sticker");
									onChangeAccent(item.key);
								}}
							>
								<span style={`background:${item.color}`}></span>
							</button>
						{/each}
						<button
							type="button"
							class="mj-drawer-sfx-btn"
							class:is-on={sfxEnabled}
							onclick={onToggleSfx}
						>
							<MacaronIcon name={sfxEnabled ? "bell" : "bell-off"} size={14} />
							<span>{sfxEnabled ? "音效开" : "静音"}</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.mj-nav-sentinel {
		height: 1px;
		width: 100%;
		margin-top: -1px;
		pointer-events: none;
	}

	.mj-navbar-wrap {
		position: sticky;
		top: 0;
		z-index: 65;
		width: 100%;
		background: color-mix(in srgb, var(--mj-paper) 98%, transparent);
		border-top: 1.5px solid var(--mj-border-strong);
		border-bottom: 1.5px solid var(--mj-border);
		box-shadow: 0 -4px 16px rgba(64, 44, 34, 0.07), 0 2px 10px rgba(64, 44, 34, 0.05);
		transition:
			box-shadow 0.22s ease,
			border-color 0.22s ease,
			background-color 0.22s ease;
	}

	/* 顶部细虚线缝边，像杂货铺手工柜台边沿 */
	.mj-navbar-wrap::before {
		content: "";
		position: absolute;
		top: 3px;
		left: 0;
		right: 0;
		border-top: 1px dashed var(--mj-stitch);
		pointer-events: none;
	}

	.mj-navbar-wrap.is-pinned {
		border-top-color: transparent;
		border-bottom-color: var(--mj-border-strong);
		box-shadow: var(--mj-shadow-card);
	}

	.mj-navbar-wrap.is-pinned::before {
		top: auto;
		bottom: 3px;
	}

	.mj-navbar {
		max-width: 1460px;
		margin: 0 auto;
		height: var(--mj-nav-h);
		padding: 0 1rem;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
	}

	.mj-brand-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.mj-brand-btn {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.28rem 0.62rem 0.28rem 0.28rem;
		border: none;
		background: transparent;
		color: var(--mj-ink);
		text-decoration: none;
		cursor: pointer;
		transition: color 0.18s ease;
	}

	/* 品牌名正背后微斜手绘荧光笔涂抹（放大居中） */
	.mj-brand-btn::after {
		content: "";
		position: absolute;
		left: 2.3rem;
		right: 0.32rem;
		top: 52%;
		height: 1.24rem;
		border-radius: 10px 4px 11px 5px / 5px 9px 4px 10px;
		background: var(--mj-accent-soft);
		z-index: -1;
		transform-origin: left center;
		transform: translateY(-50%) rotate(-1.3deg) scaleX(0);
		opacity: 0;
		transition:
			transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
			opacity 0.16s ease;
	}

	.mj-brand-btn:hover {
		color: var(--mj-accent-ink);
	}

	.mj-brand-btn:hover::after {
		transform: translateY(-50%) rotate(-1.3deg) scaleX(1);
		opacity: 1;
	}

	.mj-brand-avatar {
		width: 2rem;
		height: 2rem;
		border-radius: 999px;
		object-fit: cover;
		border: 2px solid var(--mj-paper);
		box-shadow: 0 0 0 1.5px var(--mj-accent);
		transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-brand-btn:hover .mj-brand-avatar {
		transform: scale(1.06);
	}

	.mj-brand-title {
		font-family: var(--mj-font-display);
		font-size: 0.98rem;
		font-weight: 700;
		letter-spacing: 0.01em;
		white-space: nowrap;
	}

	.mj-brand-caret {
		display: inline-flex;
		color: var(--mj-ink-3);
		transition: transform 0.2s ease;
	}

	.mj-brand-caret.open {
		transform: rotate(180deg);
	}

	.mj-nav-links {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.42rem;
	}

	.mj-nav-group {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	/* 主导航项：手绘微斜马卡龙荧光笔（适当放大并居中在文字背后） */
	.mj-nav-link {
		--hl-tilt: -1.6deg;
		--hl-color: var(--mj-accent-soft);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		height: 2.25rem;
		padding: 0 0.66rem;
		border: none;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.88rem;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition: color 0.18s ease;
	}

	.mj-nav-links > :nth-child(2n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(2n) {
		--hl-tilt: 1.3deg;
		--hl-color: var(--mj-mint-soft);
	}

	.mj-nav-links > :nth-child(3n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(3n) {
		--hl-tilt: -1.1deg;
		--hl-color: var(--mj-lemon-soft);
	}

	.mj-nav-links > :nth-child(5n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(5n) {
		--hl-tilt: 1.5deg;
		--hl-color: var(--mj-sky-soft);
	}

	.mj-nav-link::before {
		content: "";
		position: absolute;
		left: 0.12rem;
		right: 0.12rem;
		top: 52%;
		height: 1.28rem;
		border-radius: 10px 4px 11px 5px / 5px 9px 4px 10px;
		background: var(--hl-color);
		z-index: -1;
		transform-origin: left center;
		transform: translateY(-50%) rotate(var(--hl-tilt)) scaleX(0);
		opacity: 0;
		transition:
			transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
			opacity 0.16s ease,
			height 0.18s ease;
	}

	.mj-nav-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-ink-3);
		flex-shrink: 0;
		transition: color 0.16s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-nav-link:hover .mj-nav-ico,
	.mj-nav-link.is-open .mj-nav-ico,
	.mj-nav-link.is-active .mj-nav-ico {
		color: var(--mj-accent-ink);
	}

	.mj-nav-link:hover,
	.mj-nav-link.is-open {
		color: var(--mj-ink);
	}

	.mj-nav-link:hover::before,
	.mj-nav-link.is-open::before {
		transform: translateY(-50%) rotate(var(--hl-tilt)) scaleX(1);
		opacity: 0.96;
	}

	.mj-nav-link.is-active {
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.mj-nav-link.is-active::before {
		background: var(--mj-accent-soft);
		height: 1.38rem;
		transform: translateY(-50%) rotate(-1.5deg) scaleX(1);
		opacity: 1;
	}

	.mj-nav-link.is-active:hover::before {
		height: 1.46rem;
	}

	.mj-nav-badge {
		font-size: 0.66rem;
		font-weight: 700;
		padding: 0.08rem 0.42rem;
		border-radius: 6px;
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
		line-height: 1.35;
	}

	.mj-nav-caret {
		display: inline-flex;
		opacity: 0.7;
		transition: transform 0.2s ease;
	}

	.mj-nav-caret.open {
		transform: rotate(180deg);
	}

	/* 手账卡片下拉（自动支持向上/向下展开 + 透明桥接消除 8px 断层闪退） */
	.mj-menu-panel {
		position: absolute;
		top: calc(100% + 0.5rem);
		left: 0;
		min-width: 11.2rem;
		padding: 0.48rem;
		border-radius: 14px;
		border: 1px solid var(--mj-border-strong);
		background: var(--mj-paper);
		box-shadow: var(--mj-shadow-float);
		z-index: 80;
		animation: mjDropDown 0.16s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-menu-panel::before {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		top: -0.7rem;
		height: 0.7rem;
	}

	.mj-menu-panel.is-up {
		top: auto;
		bottom: calc(100% + 0.5rem);
		animation: mjDropUp 0.16s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-menu-panel.is-up::before {
		top: auto;
		bottom: -0.7rem;
	}

	.mj-nav-dropdown {
		left: 50%;
		transform: translateX(-50%);
		min-width: 10.5rem;
		animation: mjDropDownC 0.16s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-nav-dropdown.is-up {
		animation: mjDropUpC 0.16s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes mjDropDown {
		from { opacity: 0; transform: translateY(-4px); }
		to { opacity: 1; transform: translateY(0); }
	}
	@keyframes mjDropUp {
		from { opacity: 0; transform: translateY(4px); }
		to { opacity: 1; transform: translateY(0); }
	}
	@keyframes mjDropDownC {
		from { opacity: 0; transform: translate(-50%, -4px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}
	@keyframes mjDropUpC {
		from { opacity: 0; transform: translate(-50%, 4px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}

	.mj-menu-head {
		padding: 0.25rem 0.55rem 0.45rem;
		margin-bottom: 0.3rem;
		border-bottom: 1px dashed var(--mj-border);
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--mj-ink-3);
	}

	/* 下拉子菜单保持原本简洁清爽的高亮样式 */
	.mj-menu-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		padding: 0.46rem 0.62rem;
		border-radius: 9px;
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 500;
		text-decoration: none;
		transition: background-color 0.14s ease, color 0.14s ease;
	}

	.mj-menu-label {
		display: inline-flex;
		align-items: center;
		gap: 0.48rem;
		min-width: 0;
	}

	.mj-menu-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-ink-3);
		flex-shrink: 0;
		transition: color 0.14s ease;
	}

	.mj-menu-item:hover .mj-menu-ico,
	.mj-menu-item.is-current .mj-menu-ico {
		color: var(--mj-accent-ink);
	}

	.mj-menu-item:hover,
	.mj-menu-item.is-current {
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
	}

	.mj-menu-item.is-disabled {
		opacity: 0.52;
		cursor: not-allowed;
	}

	.mj-menu-tag {
		font-size: 0.68rem;
		padding: 0.08rem 0.38rem;
		border-radius: 999px;
		background: var(--mj-paper-inset);
		color: var(--mj-ink-3);
	}

	.mj-menu-ext,
	.mj-menu-check {
		display: inline-flex;
		opacity: 0.72;
	}

	.mj-tools {
		display: flex;
		align-items: center;
		gap: 0.44rem;
	}

	/* 搜索按钮：正常圆角矩形 + 虚线边框 + 微微倾斜一点点 */
	.mj-search-btn {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		height: 2.18rem;
		padding: 0 0.56rem 0 0.68rem;
		border-radius: 9px;
		border: 1.5px dashed var(--mj-border-strong);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		overflow: hidden;
		transform: rotate(-0.8deg);
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.18s ease,
			transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-search-btn::before {
		content: "";
		position: absolute;
		inset: 2px;
		border-radius: 6px;
		background: var(--mj-lemon-soft);
		z-index: -1;
		transform-origin: left center;
		transform: scaleX(0);
		transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-search-btn:hover {
		border-color: var(--mj-accent);
		border-style: solid;
		color: var(--mj-ink);
		transform: rotate(-0.8deg) scale(1.03);
	}

	.mj-search-btn:hover::before {
		transform: scaleX(1);
	}

	.mj-kbd {
		padding: 0.08rem 0.34rem;
		border-radius: 5px;
		border: 1px dashed var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-3);
		font-family: var(--mj-font-mono);
		font-size: 0.64rem;
	}

	/* 右侧工具按钮组：规整正常的圆角方形 / 圆形 + 虚线边框 + 微微旋转一点点角度 */
	.mj-icon-btn {
		--btn-tilt: 0deg;
		--btn-fill: var(--mj-accent-soft);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.18rem;
		height: 2.18rem;
		border-radius: 10px;
		border: 1.5px dashed var(--mj-border-strong);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		cursor: pointer;
		transform: rotate(var(--btn-tilt));
		transition:
			transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
			border-color 0.16s ease,
			border-style 0.16s ease,
			background-color 0.16s ease,
			color 0.16s ease;
	}

	.mj-music-btn {
		--btn-tilt: -2.2deg;
		--btn-fill: var(--mj-mint-soft);
		border-radius: 999px;
	}

	.mj-sfx-btn {
		--btn-tilt: 2deg;
		--btn-fill: var(--mj-lemon-soft);
		border-radius: 9px;
	}

	.mj-theme-mode-btn {
		--btn-tilt: -1.8deg;
		--btn-fill: var(--mj-sky-soft);
		border-radius: 9px;
	}

	.mj-palette-btn {
		--btn-tilt: 2.1deg;
		--btn-fill: var(--mj-lavender-soft);
		border-radius: 999px;
	}

	.mj-icon-btn:hover,
	.mj-icon-btn.is-open {
		border-color: var(--mj-accent);
		border-style: solid;
		background: var(--btn-fill);
		color: var(--mj-ink);
		transform: rotate(var(--btn-tilt)) scale(1.06);
	}

	.mj-icon-btn :global(svg) {
		transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.mj-icon-btn:hover :global(svg) {
		transform: scale(1.08);
	}

	.mj-sfx-btn:hover :global(svg) {
		animation: mjBellRing 0.55s ease;
	}

	.mj-icon-btn:active {
		transform: rotate(var(--btn-tilt)) scale(0.94);
	}

	.mj-icon-btn.is-playing {
		border-color: var(--mj-mint);
		border-style: solid;
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	.mj-music-btn.is-playing :global(svg) {
		animation: mjNoteSway 1.9s ease-in-out infinite;
	}

	@keyframes mjNoteSway {
		0%, 100% { transform: rotate(-6deg) scale(1); }
		50% { transform: rotate(7deg) scale(1.06); }
	}

	.mj-palette-wrap {
		position: relative;
	}

	.mj-palette-panel {
		left: auto;
		right: 0;
		width: 13.8rem;
		padding: 0.62rem;
	}

	.mj-palette-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.32rem;
	}

	.mj-palette-chip {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.42rem 0.58rem;
		border-radius: 10px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--mj-ink);
		font-size: 0.82rem;
		font-weight: 500;
		cursor: pointer;
	}

	.mj-palette-chip:hover {
		background: var(--mj-paper-warm);
	}

	.mj-palette-chip.is-selected {
		background: var(--mj-accent-soft);
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.mj-swatch {
		width: 0.85rem;
		height: 0.85rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-paper);
		box-shadow: 0 0 0 1px rgba(57, 47, 45, 0.16);
	}

	.mj-mobile-trigger {
		display: none;
	}

	/* 移动端抽屉 */
	.mj-drawer-backdrop {
		position: fixed;
		inset: 0;
		z-index: 120;
		background: rgba(34, 24, 28, 0.36);
		display: flex;
		justify-content: flex-end;
	}

	.mj-drawer {
		width: min(88vw, 22rem);
		height: 100%;
		background: var(--mj-paper);
		border-left: 1px solid var(--mj-border);
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
	}

	.mj-drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.9rem 1rem;
		border-bottom: 1px dashed var(--mj-border);
	}

	.mj-drawer-brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--mj-font-display);
		font-weight: 700;
	}

	.mj-drawer-brand img {
		border-radius: 999px;
		border: 1.5px solid var(--mj-accent);
	}

	.mj-drawer-body {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.mj-drawer-primary-link {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.7rem 0.85rem;
		border-radius: 12px;
		background: var(--mj-paper-warm);
		border: 1px solid var(--mj-border);
		color: var(--mj-ink);
		font-weight: 600;
		text-decoration: none;
	}

	.mj-drawer-primary-label,
	.mj-drawer-chip-label {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
	}

	.mj-drawer-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.mj-drawer-group-title {
		display: inline-flex;
		align-items: center;
		gap: 0.38rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-ink-3);
		margin-bottom: 0.45rem;
	}

	.mj-drawer-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.45rem;
	}

	.mj-drawer-chip {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.55rem 0.7rem;
		border-radius: 10px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 500;
		text-decoration: none;
	}

	.mj-drawer-prefs {
		margin-top: 0.35rem;
		padding-top: 0.85rem;
		border-top: 1px dashed var(--mj-border);
	}

	.mj-drawer-accent-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.mj-drawer-swatch {
		width: 1.95rem;
		height: 1.95rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-border);
		background: var(--mj-paper-warm);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.mj-drawer-swatch.is-selected {
		border-color: var(--mj-accent);
		box-shadow: 0 0 0 2px var(--mj-accent-ring);
	}

	.mj-drawer-swatch span {
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
	}

	.mj-drawer-sfx-btn {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		height: 1.95rem;
		padding: 0 0.7rem;
		border-radius: 999px;
		border: 1px solid var(--mj-border);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-2);
		font-size: 0.76rem;
		font-weight: 600;
		cursor: pointer;
	}

	.mj-drawer-sfx-btn.is-on {
		border-color: var(--mj-mint);
		background: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	@media (max-width: 1120px) {
		.mj-nav-links {
			display: none;
		}
		.mj-mobile-trigger {
			display: inline-flex;
		}
		.mj-tools {
			grid-column: 3;
		}
	}

	@media (max-width: 680px) {
		.mj-navbar {
			height: 58px;
			padding: 0 0.6rem;
			gap: 0.35rem;
		}
		.mj-tools {
			gap: 0.28rem;
		}
		.mj-search-text,
		.mj-kbd,
		.mj-palette-wrap,
		.mj-sfx-btn {
			display: none;
		}
		.mj-search-btn,
		.mj-icon-btn {
			width: 2.05rem;
			height: 2.05rem;
			padding: 0;
			justify-content: center;
		}
		.mj-brand-avatar {
			width: 1.75rem;
			height: 1.75rem;
		}
		.mj-brand-title {
			font-size: 0.88rem;
		}
	}
</style>
