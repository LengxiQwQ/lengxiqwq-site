<script lang="ts">
import { onMount, untrack } from "svelte";
import MacaronIcon from "../../macaron/MacaronIcon.svelte";
import type {
	MacaronAccentKey,
	MacaronNavItem,
	MacaronSiteSwitcherItem,
} from "../../macaron/types";
import { playZakkaSfx } from "../../macaron/zakkaSfx";
import { normalizeThemePathname } from "../../routes";
import SiteStyleSwitcher from "../../SiteStyleSwitcher.svelte";
import { ATELIER_V01_META } from "./assets";

interface Props {
	siteTitle: string;
	siteLogo: string;
	navLinks: MacaronNavItem[];
	siteSwitcher: MacaronSiteSwitcherItem[];
	currentPath?: string;
	hasHero?: boolean;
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
	siteLogo: _siteLogo,
	navLinks,
	siteSwitcher,
	currentPath = "/",
	hasHero = true,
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
let isPinned = $state(untrack(() => !hasHero));
let menuPlacement = $state<"up" | "down">(
	untrack(() => (hasHero ? "up" : "down")),
);
let sentinelEl: HTMLDivElement | null = $state(null);
let headerEl: HTMLElement | null = $state(null);
let hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
let lastHoverOpenedName: string | null = null;
let lastHoverOpenedAt = 0;

function isNavUrlActive(linkUrl: string, external?: boolean): boolean {
	if (external || !linkUrl || linkUrl === "#") return false;
	const current = normalizeThemePathname(currentPath);
	const target = normalizeThemePathname(linkUrl);
	if (target === "/") {
		return current === "/" || /^\/\d+$/.test(current);
	}
	return current === target || current.startsWith(`${target}/`);
}

function isNavGroupActive(link: MacaronNavItem): boolean {
	if (isNavUrlActive(link.url, link.external)) return true;
	return Boolean(
		link.children?.some((child) => isNavUrlActive(child.url, child.external)),
	);
}

function updateMenuPlacement() {
	if (!headerEl || typeof window === "undefined") return;
	const rect = headerEl.getBoundingClientRect();
	const spaceBelow = window.innerHeight - rect.bottom;
	const spaceAbove = rect.top;
	menuPlacement = spaceBelow < 340 && spaceAbove > spaceBelow ? "up" : "down";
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
	}, 160);
}

function toggleDropdown(name: string) {
	clearHoverCloseTimer();
	updateMenuPlacement();
	siteMenuOpen = false;
	paletteOpen = false;
	notifyCloseStyleSwitcher();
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
		if (!openDropdown && !siteMenuOpen && !paletteOpen) return;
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

<div class="av01-nav-sentinel" bind:this={sentinelEl} aria-hidden="true"></div>

<header
	class="av01-navbar-wrap"
	class:is-pinned={isPinned || !hasHero}
	bind:this={headerEl}
>
	<!-- 导航栏底部极细蕾丝糖纸装饰沿线 -->
	<span class="av01-navbar-lace-hem" aria-hidden="true"></span>

	<nav class="av01-navbar" aria-label="主导航">
		<!-- 左侧：草莓蕾丝糖纸招牌（定制徽章吉祥物与「冷汐的杂货铺」一体化设计） -->
		<div class="av01-brand-box">
			<button
				type="button"
				class="av01-brand-lockup"
				class:is-open={siteMenuOpen}
				aria-haspopup="menu"
				aria-expanded={siteMenuOpen}
				aria-label={`${siteTitle}（打开分店目录）`}
				onclick={toggleSiteMenu}
			>
				<span class="av01-brand-medallion">
					<img
						src={ATELIER_V01_META.brandLogoSrc}
						alt={ATELIER_V01_META.brandLogoAlt}
						class="av01-brand-mascot"
						width="46"
						height="46"
						decoding="async"
					/>
				</span>

				<span class="av01-brand-signboard">
					<span class="av01-brand-title">{siteTitle}</span>
					<svg class="av01-brand-ribbon" viewBox="0 0 112 10" width="96" height="9" aria-hidden="true">
						<path d="M2 5h38M72 5h38" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
						<path d="M56 5 C52.5 1.8, 48.2 2.2, 49 5 C48.2 7.8, 52.5 8.2, 56 5 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" stroke-linejoin="round" />
						<path d="M56 5 C59.5 1.8, 63.8 2.2, 63 5 C63.8 7.8, 59.5 8.2, 56 5 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.15" stroke-linejoin="round" />
						<circle cx="56" cy="5" r="1.8" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1" />
					</svg>
				</span>

				<span class="av01-brand-caret" class:open={siteMenuOpen}>
					<MacaronIcon name="chevron-down" size={13} />
				</span>
			</button>

			{#if siteMenuOpen}
				<div
					class="av01-envelope-menu av01-site-menu"
					class:is-up={menuPlacement === "up"}
					role="menu"
				>
					<div class="av01-envelope-flap" aria-hidden="true">
						<span class="av01-scallop-strip"></span>
						<svg class="av01-flap-bow" viewBox="0 0 74 18" width="68" height="16">
							<path d="M4 9h20M50 9h20" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
							<path d="M37 9 C32 4, 26 4.5, 27 9 C26 13.5, 32 14, 37 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
							<path d="M37 9 C42 4, 48 4.5, 47 9 C48 13.5, 42 14, 37 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
							<circle cx="37" cy="9" r="2.6" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
						</svg>
					</div>

					<div class="av01-envelope-inner">
						<div class="av01-envelope-head">
							<span>杂货铺分店目录</span>
							<span class="av01-head-chip">草莓蕾丝</span>
						</div>

						{#if siteSwitcher.length > 0}
							<div class="av01-menu-list">
								{#each siteSwitcher as item (item.title)}
									{#if item.disabled}
										<div class="av01-menu-item is-disabled" role="menuitem" aria-disabled="true">
											<span>{item.title}</span>
											<span class="av01-menu-badge">筹备中</span>
										</div>
									{:else}
										<a
											href={item.url}
											target={item.external ? "_blank" : undefined}
											rel={item.external ? "noopener noreferrer" : undefined}
											class="av01-menu-item"
											class:is-current={!item.external && item.url === "/"}
											role="menuitem"
											onclick={closeAllMenus}
										>
											<span class="av01-menu-item-left">
												<i class="av01-berry-dot" aria-hidden="true"></i>
												<span>{item.title}</span>
											</span>
											{#if !item.external && item.url === "/"}
												<span class="av01-menu-mark"><MacaronIcon name="check" size={14} /></span>
											{:else if item.external}
												<span class="av01-menu-ext"><MacaronIcon name="external" size={13} /></span>
											{/if}
										</a>
									{/if}
								{/each}
							</div>
						{/if}
					</div>
				</div>
			{/if}
		</div>

		<!-- 中间：缎带高亮导航组 + 扇贝糖纸信封下拉菜单 -->
		<div class="av01-nav-links" role="menubar">
			{#each navLinks as link (link.name)}
				{#if link.children && link.children.length > 0}
					<div
						class="av01-nav-group"
						role="none"
						onmouseenter={() => handleGroupMouseEnter(link.name)}
						onmouseleave={() => handleGroupMouseLeave(link.name)}
					>
						<button
							type="button"
							class="av01-nav-link"
							class:is-open={openDropdown === link.name}
							class:is-active={isNavGroupActive(link)}
							aria-haspopup="menu"
							aria-expanded={openDropdown === link.name}
							onclick={() => toggleDropdown(link.name)}
						>
							{#if link.icon}
								<span class="av01-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
							{/if}
							<span>{link.name}</span>
							<span class="av01-nav-caret" class:open={openDropdown === link.name}>
								<MacaronIcon name="chevron-down" size={13} />
							</span>
						</button>

						{#if openDropdown === link.name}
							<div
								class="av01-envelope-menu av01-nav-dropdown"
								class:is-up={menuPlacement === "up"}
								role="menu"
							>
								<div class="av01-envelope-flap" aria-hidden="true">
									<span class="av01-scallop-strip"></span>
									<svg class="av01-flap-bow" viewBox="0 0 64 18" width="58" height="16">
										<path d="M4 9h17M43 9h17" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
										<path d="M32 9 C27 4.2, 21.5 4.8, 22.5 9 C21.5 13.2, 27 13.8, 32 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
										<path d="M32 9 C37 4.2, 42.5 4.8, 41.5 9 C42.5 13.2, 37 13.8, 32 9 Z" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
										<circle cx="32" cy="9" r="2.4" fill="var(--av01-cream-gold)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" />
									</svg>
								</div>

								<div class="av01-envelope-inner is-compact">
									<div class="av01-menu-list">
										{#each link.children as child (child.name)}
											<a
												href={child.url}
												target={child.external ? "_blank" : undefined}
												rel={child.external ? "noopener noreferrer" : undefined}
												class="av01-menu-item"
												class:is-current={isNavUrlActive(child.url, child.external)}
												role="menuitem"
												onclick={closeAllMenus}
											>
												<span class="av01-menu-item-left">
													{#if child.icon}
														<span class="av01-menu-ico"><MacaronIcon name={child.icon} size={15} /></span>
													{/if}
													<span>{child.name}</span>
												</span>
												{#if child.external}
													<span class="av01-menu-ext"><MacaronIcon name="external" size={13} /></span>
												{/if}
											</a>
										{/each}
									</div>
								</div>
							</div>
						{/if}
					</div>
				{:else}
					<a
						href={link.url}
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
						class="av01-nav-link"
						class:is-active={isNavUrlActive(link.url, link.external)}
						role="menuitem"
					>
						{#if link.icon}
							<span class="av01-nav-ico"><MacaronIcon name={link.icon} size={15} /></span>
						{/if}
						<span>{link.name}</span>
						{#if link.badge}
							<span class="av01-nav-badge">{link.badge}</span>
						{/if}
					</a>
				{/if}
			{/each}
		</div>

		<!-- 右侧：蕾丝小方章工具组 + 糖纸调色盘信封 + 双主题切换器 -->
		<div class="av01-tools">
			<button
				type="button"
				class="av01-lace-btn av01-tool-btn"
				aria-label="搜索全站文章与项目（Ctrl K）"
				onclick={() => {
					playZakkaSfx("paper");
					onOpenSearch();
				}}
			>
				<MacaronIcon name="search" size={16} />
			</button>

			<button
				type="button"
				class="av01-lace-btn av01-tool-btn"
				class:is-playing={isPlayingMusic}
				aria-label={isPlayingMusic ? "暂停背景音乐" : "播放背景音乐"}
				onclick={onToggleMusic}
			>
				<MacaronIcon name="music" size={16} />
			</button>

			<button
				type="button"
				class="av01-lace-btn av01-tool-btn av01-sfx-btn"
				class:is-playing={sfxEnabled}
				aria-label={sfxEnabled ? "关闭杂货铺轻音效" : "开启杂货铺风铃与盖章轻音效"}
				onclick={onToggleSfx}
			>
				<MacaronIcon name={sfxEnabled ? "bell" : "bell-off"} size={15} />
			</button>

			<button
				type="button"
				class="av01-lace-btn av01-tool-btn"
				aria-label={isDark ? "切换到草莓奶油亮色手账" : "切换到台灯暗夜手账"}
				onclick={() => {
					playZakkaSfx("paper");
					onToggleDark();
				}}
			>
				<MacaronIcon name={isDark ? "sun" : "moon"} size={16} />
			</button>

			<div class="av01-palette-wrap">
				<button
					type="button"
					class="av01-lace-btn av01-tool-btn"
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
						class="av01-envelope-menu av01-palette-menu"
						class:is-up={menuPlacement === "up"}
						role="menu"
					>
						<div class="av01-envelope-flap" aria-hidden="true">
							<span class="av01-scallop-strip"></span>
							<svg class="av01-flap-bow" viewBox="0 0 64 18" width="56" height="16">
								<path d="M4 9h18M42 9h18" stroke="var(--av01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
								<circle cx="32" cy="9" r="3.5" fill="var(--av01-ribbon-fill)" stroke="var(--av01-ribbon-stroke)" stroke-width="1.25" />
								<circle cx="32" cy="9" r="1.4" fill="var(--av01-cream-gold)" />
							</svg>
						</div>

						<div class="av01-envelope-inner">
							<div class="av01-envelope-head">
								<span>糖纸配色盒</span>
							</div>
							<div class="av01-palette-grid">
								{#each ACCENT_PRESETS as item (item.key)}
									<button
										type="button"
										class="av01-palette-chip"
										class:is-selected={activeAccent === item.key}
										onclick={() => {
											playZakkaSfx("sticker");
											onChangeAccent(item.key);
											paletteOpen = false;
										}}
									>
										<span class="av01-swatch" style={`background:${item.color}`}></span>
										<span>{item.label}</span>
										{#if activeAccent === item.key}
											<span class="av01-palette-check"><MacaronIcon name="check" size={13} /></span>
										{/if}
									</button>
								{/each}
							</div>
						</div>
					</div>
				{/if}
			</div>

			<SiteStyleSwitcher variant="macaron" placement={menuPlacement} />

			<button
				type="button"
				class="av01-lace-btn av01-tool-btn av01-mobile-trigger"
				aria-label="展开导航菜单"
				aria-expanded={mobileDrawerOpen}
				onclick={() => (mobileDrawerOpen = !mobileDrawerOpen)}
			>
				<MacaronIcon name={mobileDrawerOpen ? "close" : "menu"} size={18} />
			</button>
		</div>
	</nav>
</header>

<!-- 移动端蕾丝糖纸抽屉菜单 -->
{#if mobileDrawerOpen}
	<div class="av01-drawer-backdrop" role="presentation" onclick={() => (mobileDrawerOpen = false)}>
		<div
			class="av01-drawer"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-label="站点导航菜单"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => {
				if (e.key === "Escape") mobileDrawerOpen = false;
			}}
		>
			<div class="av01-drawer-head">
				<div class="av01-drawer-brand">
					<img
						src={ATELIER_V01_META.brandLogoSrc}
						alt={ATELIER_V01_META.brandLogoAlt}
						width="38"
						height="38"
						loading="lazy"
						decoding="async"
					/>
					<div class="av01-drawer-brand-text">
						<span>{siteTitle}</span>
						<small>草莓蕾丝糖纸手账</small>
					</div>
				</div>
				<button
					type="button"
					class="av01-soft-btn is-ghost av01-tool-btn"
					aria-label="关闭导航菜单"
					onclick={() => (mobileDrawerOpen = false)}
				>
					<MacaronIcon name="close" size={17} />
				</button>
			</div>

			<div class="av01-drawer-body">
				{#each navLinks as link (link.name)}
					{#if link.children && link.children.length > 0}
						<div class="av01-drawer-group">
							<div class="av01-drawer-group-title">
								{#if link.icon}
									<span class="av01-drawer-ico"><MacaronIcon name={link.icon} size={14} /></span>
								{/if}
								<span>{link.name}</span>
							</div>
							<div class="av01-drawer-grid">
								{#each link.children as child (child.name)}
									<a
										href={child.url}
										target={child.external ? "_blank" : undefined}
										rel={child.external ? "noopener noreferrer" : undefined}
										class="av01-drawer-chip"
										onclick={() => (mobileDrawerOpen = false)}
									>
										<span class="av01-drawer-chip-label">
											{#if child.icon}
												<span class="av01-drawer-ico"><MacaronIcon name={child.icon} size={14} /></span>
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
							class="av01-drawer-primary"
							onclick={() => (mobileDrawerOpen = false)}
						>
							<span class="av01-drawer-primary-label">
								{#if link.icon}
									<span class="av01-drawer-ico"><MacaronIcon name={link.icon} size={16} /></span>
								{/if}
								<span>{link.name}</span>
							</span>
							{#if link.badge}
								<span class="av01-nav-badge">{link.badge}</span>
							{/if}
						</a>
					{/if}
				{/each}

				<div class="av01-drawer-prefs">
					<div class="av01-drawer-group-title">糖纸配色与音效</div>
					<div class="av01-drawer-accent-row">
						{#each ACCENT_PRESETS as item (item.key)}
							<button
								type="button"
								class="av01-drawer-swatch"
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
							class="av01-drawer-sfx-btn"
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
	.av01-nav-sentinel {
		height: 1px;
		width: 100%;
		margin-top: -1px;
		pointer-events: none;
	}

	.av01-navbar-wrap {
		position: sticky;
		top: 0;
		z-index: 65;
		width: 100%;
		background-color: color-mix(in srgb, var(--av01-paper) 97%, transparent);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		border-bottom: 1px solid var(--mj-border);
		box-shadow: 0 3px 12px rgba(108, 62, 74, 0.05);
		transition: box-shadow 0.22s ease, border-color 0.22s ease;
	}

	.av01-navbar-wrap.is-pinned {
		border-bottom-color: color-mix(in srgb, var(--av01-lace-stroke) 65%, var(--mj-border-strong));
		box-shadow: var(--av01-shadow-card);
	}

	.av01-navbar-lace-hem {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -7px;
		height: 7px;
		background-image: var(--av01-scallop-bottom);
		background-repeat: repeat-x;
		background-size: 20px 7px;
		opacity: 0.72;
		pointer-events: none;
	}

	.av01-navbar {
		max-width: 1460px;
		margin: 0 auto;
		height: var(--mj-nav-h);
		padding: 0 1rem;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
	}

	/* 左侧定制草莓蕾丝招牌 */
	.av01-brand-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.av01-brand-lockup {
		display: inline-flex;
		align-items: center;
		gap: 0.52rem;
		padding: 0.22rem 0.62rem 0.22rem 0.24rem;
		border-radius: 11px;
		border: 1.5px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		cursor: pointer;
		transition:
			border-color 0.2s ease,
			background-color 0.2s ease,
			transform 0.22s var(--av01-ease);
	}

	.av01-brand-lockup:hover,
	.av01-brand-lockup.is-open {
		border-color: var(--av01-stitch);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 52%, var(--av01-paper));
	}

	.av01-brand-medallion {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
		border-radius: 999px;
		background-color: var(--av01-paper-blush);
		border: 1.5px dashed color-mix(in srgb, var(--av01-ribbon-stroke) 55%, var(--mj-border));
		flex-shrink: 0;
		transition: transform 0.28s var(--av01-spring), border-color 0.2s ease;
	}

	.av01-brand-lockup:hover .av01-brand-medallion,
	.av01-brand-lockup.is-open .av01-brand-medallion {
		border-color: var(--mj-accent);
		transform: rotate(-4deg) scale(1.05);
	}

	.av01-brand-mascot {
		width: 46px;
		height: 46px;
		object-fit: contain;
		display: block;
		filter: drop-shadow(0 2px 4px rgba(84, 46, 56, 0.16));
	}

	.av01-brand-signboard {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1px;
		line-height: 1.15;
	}

	.av01-brand-title {
		font-family: var(--mj-font-display);
		font-size: 1.02rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--mj-ink);
		white-space: nowrap;
	}

	.av01-brand-ribbon {
		display: block;
		opacity: 0.88;
		transition: opacity 0.2s ease, transform 0.24s var(--av01-ease);
	}

	.av01-brand-lockup:hover .av01-brand-ribbon {
		opacity: 1;
		transform: scaleX(1.04);
	}

	.av01-brand-caret {
		display: inline-flex;
		color: var(--mj-ink-3);
		transition: transform 0.2s var(--av01-ease), color 0.18s ease;
	}

	.av01-brand-caret.open {
		transform: rotate(180deg);
		color: var(--mj-accent-ink);
	}

	/* 中间导航：缎带高亮展开 + 底部细点针脚 */
	.av01-nav-links {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.22rem;
		min-width: 0;
	}

	.av01-nav-group {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.av01-nav-link {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		height: 2.26rem;
		padding: 0 0.72rem;
		border-radius: 9px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.86rem;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition: color 0.18s ease, border-color 0.18s ease;
	}

	/* 居中向外铺开的柔彩糖纸缎带高亮 */
	.av01-nav-link::before {
		content: "";
		position: absolute;
		inset: 4px 4px;
		z-index: -1;
		border-radius: 7px;
		background-color: color-mix(in srgb, var(--mj-accent-soft) 84%, var(--av01-paper));
		background-image: var(--av01-candy-stripes);
		border: 1px dashed color-mix(in srgb, var(--mj-accent) 44%, transparent);
		transform: scaleX(0.35);
		opacity: 0;
		transition:
			transform 0.26s var(--av01-ease),
			opacity 0.18s ease;
	}

	.av01-nav-link::after {
		content: "";
		position: absolute;
		left: 16%;
		right: 16%;
		bottom: 1px;
		height: 2px;
		border-radius: 999px;
		background: var(--mj-accent);
		transform: scaleX(0);
		opacity: 0;
		transition: transform 0.26s var(--av01-ease), opacity 0.2s ease;
	}

	.av01-nav-link:hover,
	.av01-nav-link:focus-visible,
	.av01-nav-link.is-open,
	.av01-nav-link.is-active {
		color: var(--mj-accent-ink);
	}

	.av01-nav-link:hover::before,
	.av01-nav-link:focus-visible::before,
	.av01-nav-link.is-open::before,
	.av01-nav-link.is-active::before {
		transform: scaleX(1);
		opacity: 1;
	}

	.av01-nav-link.is-active::after {
		transform: scaleX(1);
		opacity: 0.8;
	}

	.av01-nav-ico {
		display: inline-flex;
		color: var(--mj-accent-ink);
		opacity: 0.84;
		transition: transform 0.22s var(--av01-spring), opacity 0.18s ease;
	}

	.av01-nav-link:hover .av01-nav-ico,
	.av01-nav-link.is-active .av01-nav-ico {
		opacity: 1;
		transform: scale(1.08);
	}

	.av01-nav-caret {
		display: inline-flex;
		opacity: 0.7;
		transition: transform 0.2s var(--av01-ease);
	}

	.av01-nav-caret.open {
		transform: rotate(180deg);
		opacity: 1;
	}

	.av01-nav-badge {
		padding: 0.04rem 0.36rem;
		border-radius: 5px;
		border: 1px dashed var(--mj-accent);
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.62rem;
		font-weight: 700;
		line-height: 1.25;
	}

	/* 扇贝蕾丝糖纸信封下拉面板（站点切换 / 导航分组 / 调色盘共用） */
	.av01-envelope-menu {
		position: absolute;
		top: calc(100% + 12px);
		left: 0;
		min-width: 12.2rem;
		z-index: 90;
		border-radius: 0 0 14px 14px;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		border: 1px solid color-mix(in srgb, var(--av01-lace-stroke) 78%, var(--mj-border-strong));
		border-top: none;
		box-shadow: var(--av01-shadow-float);
		animation: av01EnvelopeDrop 0.2s var(--av01-ease);
	}

	.av01-envelope-menu.is-up {
		top: auto;
		bottom: calc(100% + 12px);
		animation: av01EnvelopeRise 0.2s var(--av01-ease);
	}

	.av01-nav-dropdown {
		left: 50%;
		transform: translateX(-50%);
		min-width: 11.4rem;
		animation: av01EnvelopeDropCenter 0.2s var(--av01-ease);
	}

	.av01-nav-dropdown.is-up {
		animation: av01EnvelopeRiseCenter 0.2s var(--av01-ease);
	}

	.av01-site-menu {
		min-width: 13.8rem;
	}

	.av01-palette-menu {
		left: auto;
		right: 0;
		min-width: 12.6rem;
	}

	@keyframes av01EnvelopeDrop {
		from { opacity: 0; transform: translateY(-6px); }
		to { opacity: 1; transform: translateY(0); }
	}
	@keyframes av01EnvelopeRise {
		from { opacity: 0; transform: translateY(6px); }
		to { opacity: 1; transform: translateY(0); }
	}
	@keyframes av01EnvelopeDropCenter {
		from { opacity: 0; transform: translate(-50%, -6px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}
	@keyframes av01EnvelopeRiseCenter {
		from { opacity: 0; transform: translate(-50%, 6px); }
		to { opacity: 1; transform: translate(-50%, 0); }
	}

	/* 顶部扇贝蕾丝信封口盖 + 手绘蝴蝶结封蜡 */
	.av01-envelope-flap {
		position: relative;
		height: 22px;
		margin-top: -10px;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		pointer-events: none;
	}

	.av01-scallop-strip {
		position: absolute;
		left: -1px;
		right: -1px;
		top: 0;
		height: 11px;
		background-image: var(--av01-scallop-top);
		background-repeat: repeat-x;
		background-size: 24px 11px;
	}

	.av01-flap-bow {
		position: relative;
		z-index: 2;
		margin-bottom: -1px;
	}

	.av01-envelope-inner {
		margin: 0.25rem 0.45rem 0.48rem;
		padding: 0.48rem 0.5rem 0.5rem;
		border-radius: 10px;
		border: 1px dashed var(--av01-stitch-muted);
		background-color: color-mix(in srgb, var(--av01-paper-blush) 45%, var(--av01-paper));
	}

	.av01-envelope-inner.is-compact {
		padding: 0.34rem 0.36rem;
	}

	.av01-envelope-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.08rem 0.36rem 0.42rem;
		margin-bottom: 0.32rem;
		border-bottom: 1px dotted var(--av01-stitch-muted);
		font-family: var(--mj-font-display);
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--mj-ink-2);
	}

	.av01-head-chip {
		padding: 0.05rem 0.36rem;
		border-radius: 5px;
		background: var(--mj-accent-soft);
		color: var(--mj-accent-ink);
		font-size: 0.63rem;
	}

	.av01-menu-list {
		display: flex;
		flex-direction: column;
		gap: 0.16rem;
	}

	.av01-menu-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.46rem 0.58rem;
		border-radius: 8px;
		border: 1px dashed transparent;
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 600;
		text-decoration: none;
		transition:
			background-color 0.16s ease,
			border-color 0.16s ease,
			color 0.16s ease,
			padding-left 0.18s var(--av01-ease);
	}

	.av01-menu-item:hover:not(.is-disabled),
	.av01-menu-item:focus-visible:not(.is-disabled),
	.av01-menu-item.is-current {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 44%, transparent);
		color: var(--mj-accent-ink);
		padding-left: 0.72rem;
	}

	.av01-menu-item.is-disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.av01-menu-item-left {
		display: inline-flex;
		align-items: center;
		gap: 0.42rem;
		min-width: 0;
	}

	.av01-berry-dot {
		width: 5px;
		height: 5px;
		border-radius: 999px;
		background: var(--av01-berry-seed);
		flex-shrink: 0;
	}

	.av01-menu-ico,
	.av01-menu-mark {
		display: inline-flex;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.av01-menu-ext {
		display: inline-flex;
		color: var(--mj-ink-3);
		flex-shrink: 0;
	}

	.av01-menu-badge {
		padding: 0.04rem 0.36rem;
		border-radius: 5px;
		background: var(--mj-paper-warm);
		border: 1px solid var(--mj-border);
		font-size: 0.64rem;
		color: var(--mj-ink-3);
	}

	/* 右侧蕾丝方章工具栏 */
	.av01-tools {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.38rem;
	}

	.av01-tool-btn {
		width: 2.18rem;
		height: 2.18rem;
		padding: 0;
		border-radius: 999px;
		flex-shrink: 0;
	}

	.av01-palette-wrap {
		position: relative;
		display: inline-flex;
	}

	.av01-palette-grid {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.av01-palette-chip {
		display: flex;
		align-items: center;
		gap: 0.48rem;
		width: 100%;
		padding: 0.42rem 0.56rem;
		border-radius: 8px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
	}

	.av01-palette-chip:hover,
	.av01-palette-chip.is-selected {
		background-color: color-mix(in srgb, var(--mj-accent-soft) 72%, var(--av01-paper));
		border-color: color-mix(in srgb, var(--mj-accent) 46%, transparent);
		color: var(--mj-accent-ink);
	}

	.av01-swatch {
		width: 0.86rem;
		height: 0.86rem;
		border-radius: 999px;
		border: 1.5px solid var(--av01-paper);
		box-shadow: 0 0 0 1px rgba(64, 42, 48, 0.2);
	}

	.av01-palette-check {
		margin-left: auto;
		display: inline-flex;
	}

	.av01-mobile-trigger {
		display: none;
	}

	/* 移动端抽屉 */
	.av01-drawer-backdrop {
		position: fixed;
		inset: 0;
		z-index: 120;
		background: rgba(38, 24, 30, 0.36);
		display: flex;
		justify-content: flex-end;
	}

	.av01-drawer {
		width: min(88vw, 22rem);
		height: 100%;
		background-color: var(--av01-paper);
		background-image: var(--av01-cotton-grain);
		background-size: 180px 180px;
		border-left: 1px solid var(--mj-border-strong);
		box-shadow: var(--av01-shadow-float);
		display: flex;
		flex-direction: column;
	}

	.av01-drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.85rem 1rem;
		border-bottom: 1px dashed var(--av01-stitch-muted);
		background-color: var(--av01-paper-blush);
	}

	.av01-drawer-brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--mj-font-display);
		font-weight: 700;
	}

	.av01-drawer-brand img {
		width: 38px;
		height: 38px;
		object-fit: contain;
	}

	.av01-drawer-brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.18;
	}

	.av01-drawer-brand-text small {
		font-family: var(--mj-font-body);
		font-size: 0.66rem;
		font-weight: 600;
		color: var(--mj-accent-ink);
	}

	.av01-drawer-body {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.av01-drawer-primary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.68rem 0.84rem;
		border-radius: 11px;
		background: var(--av01-paper);
		border: 1px dashed var(--av01-stitch-muted);
		color: var(--mj-ink);
		font-weight: 600;
		text-decoration: none;
	}

	.av01-drawer-primary:hover {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	.av01-drawer-primary-label,
	.av01-drawer-chip-label {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
	}

	.av01-drawer-ico {
		display: inline-flex;
		color: var(--mj-accent-ink);
		flex-shrink: 0;
	}

	.av01-drawer-group-title {
		display: inline-flex;
		align-items: center;
		gap: 0.36rem;
		font-size: 0.76rem;
		font-weight: 700;
		color: var(--mj-ink-3);
		margin-bottom: 0.42rem;
	}

	.av01-drawer-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.45rem;
	}

	.av01-drawer-chip {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.54rem 0.68rem;
		border-radius: 10px;
		border: 1px dashed var(--av01-stitch-muted);
		background: var(--av01-paper);
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 500;
		text-decoration: none;
	}

	.av01-drawer-chip:hover {
		border-color: var(--mj-accent);
		background-color: color-mix(in srgb, var(--mj-accent-soft) 68%, var(--av01-paper));
		color: var(--mj-accent-ink);
	}

	.av01-drawer-prefs {
		margin-top: 0.35rem;
		padding-top: 0.85rem;
		border-top: 1px dashed var(--av01-stitch-muted);
	}

	.av01-drawer-accent-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.av01-drawer-swatch {
		width: 1.95rem;
		height: 1.95rem;
		border-radius: 999px;
		border: 1.5px dashed var(--mj-border-strong);
		background: var(--av01-paper);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.av01-drawer-swatch.is-selected {
		border-color: var(--mj-accent);
		background-color: var(--mj-accent-soft);
	}

	.av01-drawer-swatch span {
		width: 1.05rem;
		height: 1.05rem;
		border-radius: 999px;
	}

	.av01-drawer-sfx-btn {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		height: 1.95rem;
		padding: 0 0.7rem;
		border-radius: 8px;
		border: 1px dashed var(--mj-border-strong);
		background: var(--av01-paper);
		color: var(--mj-ink-2);
		font-size: 0.76rem;
		font-weight: 600;
		cursor: pointer;
	}

	.av01-drawer-sfx-btn.is-on {
		border-color: var(--mj-mint);
		background-color: var(--mj-mint-soft);
		color: var(--mj-mint-ink);
	}

	@media (max-width: 1120px) {
		.av01-nav-links {
			display: none;
		}
		.av01-mobile-trigger {
			display: inline-flex;
		}
		.av01-tools {
			grid-column: 3;
		}
	}

	@media (max-width: 680px) {
		.av01-navbar {
			height: 58px;
			padding: 0 0.6rem;
			gap: 0.35rem;
		}
		.av01-tools {
			gap: 0.28rem;
		}
		.av01-palette-wrap,
		.av01-sfx-btn {
			display: none;
		}
		.av01-tool-btn {
			width: 2rem;
			height: 2rem;
		}
		.av01-brand-medallion {
			width: 38px;
			height: 38px;
		}
		.av01-brand-mascot {
			width: 36px;
			height: 36px;
		}
		.av01-brand-title {
			font-size: 0.88rem;
		}
		.av01-brand-ribbon {
			width: 78px;
		}
	}
</style>
