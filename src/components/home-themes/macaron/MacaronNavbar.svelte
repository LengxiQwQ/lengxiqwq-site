<script lang="ts">
import { onMount, untrack } from "svelte";
import { normalizeThemePathname } from "../routes";
import SiteStyleSwitcher from "../SiteStyleSwitcher.svelte";
import MacaronIcon from "./MacaronIcon.svelte";
import type {
	MacaronAccentKey,
	MacaronNavItem,
	MacaronSiteSwitcherItem,
} from "./types";
import { BRAND_LOGO_STORAGE_KEY, BRAND_LOGOS } from "./variantAssets";
import { playZakkaSfx } from "./zakkaSfx";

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

let activeLogoId = $state<string>(BRAND_LOGOS[0].id);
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

const activeBrandLogo = $derived(
	BRAND_LOGOS.find((item) => item.id === activeLogoId) ?? BRAND_LOGOS[0],
);

function selectBrandLogo(id: string) {
	activeLogoId = id;
	playZakkaSfx("sticker");
	try {
		localStorage.setItem(BRAND_LOGO_STORAGE_KEY, id);
	} catch {}
}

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
	}, 150);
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
	try {
		const savedLogo = localStorage.getItem(BRAND_LOGO_STORAGE_KEY);
		if (savedLogo && BRAND_LOGOS.some((l) => l.id === savedLogo)) {
			activeLogoId = savedLogo;
		}
	} catch {}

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

<!-- 吸顶状态监听哨兵 -->
<div class="mj-nav-sentinel" bind:this={sentinelEl} aria-hidden="true"></div>

<header
	class="mj-navbar-wrap"
	class:is-pinned={isPinned || !hasHero}
	bind:this={headerEl}
>
	<nav class="mj-navbar" aria-label="主导航">
		<!-- 左侧：2.5D 融合吉祥物招牌 + 扇贝蕾丝糖纸折叠品牌面板 -->
		<div class="mj-brand-box">
			<button
				type="button"
				class="mj-brand-lockup"
				class:is-open={siteMenuOpen}
				aria-haspopup="menu"
				aria-expanded={siteMenuOpen}
				aria-label={`${siteTitle}（切换招牌徽章或访问分店）`}
				onclick={toggleSiteMenu}
			>
				<span class="mj-brand-mascot-wrap">
					<img
						src={activeBrandLogo.src}
						alt={activeBrandLogo.label}
						class="mj-brand-mascot"
						width="46"
						height="46"
						decoding="async"
					/>
				</span>
				<span class="mj-brand-wordmark">
					<span class="mj-brand-title">{siteTitle}</span>
					<span class="mj-brand-craft-tag">草莓糖纸手账</span>
				</span>
				<span class="mj-brand-caret" class:open={siteMenuOpen}>
					<MacaronIcon name="chevron-down" size={13} />
				</span>
			</button>

			{#if siteMenuOpen}
				<div
					class="mj-menu-panel mj-site-panel"
					class:is-up={menuPlacement === "up"}
					role="menu"
				>
					<div class="mj-lace-scallop-cap" aria-hidden="true">
						<span class="mj-scallop-crest"></span>
						<svg class="mj-cap-bow" viewBox="0 0 72 18" width="66" height="16">
							<path d="M4 9h20M48 9h20" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
							<path d="M36 9 C31 4, 25 4.5, 26 9 C25 13.5, 31 14, 36 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
							<path d="M36 9 C41 4, 47 4.5, 46 9 C47 13.5, 41 14, 36 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
							<circle cx="36" cy="9" r="2.6" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" />
							<circle cx="18" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
							<circle cx="54" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
						</svg>
					</div>

					<div class="mj-candy-body">
						<div class="mj-menu-section">
							<div class="mj-menu-head">
								<span>小店招牌徽章</span>
								<span class="mj-head-hint">{activeBrandLogo.label}</span>
							</div>
							<div class="mj-logo-picker" role="group" aria-label="切换导航栏品牌徽章">
								{#each BRAND_LOGOS as logo (logo.id)}
									{@const selected = logo.id === activeBrandLogo.id}
									<button
										type="button"
										class="mj-logo-option"
										class:is-selected={selected}
										aria-pressed={selected}
										onclick={() => selectBrandLogo(logo.id)}
									>
										<img
											src={logo.src}
											alt={logo.label}
											width="44"
											height="44"
											loading="lazy"
											decoding="async"
										/>
										<span class="mj-logo-opt-name">{logo.label}</span>
										{#if selected}
											<span class="mj-logo-opt-check" aria-hidden="true">
												<MacaronIcon name="check" size={11} />
											</span>
										{/if}
									</button>
								{/each}
							</div>
						</div>

						{#if siteSwitcher.length > 0}
							<div class="mj-menu-section is-branches">
								<div class="mj-menu-head">
									<span>杂货铺分店</span>
								</div>
								<div class="mj-menu-list">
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
							</div>
						{/if}
					</div>
				</div>
			{/if}
		</div>

		<!-- 中间：全站分组导航（蕾丝糖纸斜纹洗光 + 手绘波浪下划线 + 扇贝蕾丝糖纸折页菜单） -->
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
							class:is-active={isNavGroupActive(link)}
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
								<!-- 扇贝花边糖纸折页顶饰 + 手绘蝴蝶结浆果花 -->
								<div class="mj-lace-scallop-cap" aria-hidden="true">
									<span class="mj-scallop-crest"></span>
									<svg class="mj-cap-bow" viewBox="0 0 64 18" width="58" height="16">
										<path d="M4 9h17M43 9h17" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
										<path d="M32 9 C27 4.2, 21.5 4.8, 22.5 9 C21.5 13.2, 27 13.8, 32 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
										<path d="M32 9 C37 4.2, 42.5 4.8, 41.5 9 C42.5 13.2, 37 13.8, 32 9 Z" fill="var(--v01-ribbon-fill)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.35" stroke-linejoin="round" />
										<circle cx="32" cy="9" r="2.5" fill="var(--v01-blossom-center)" stroke="var(--v01-ribbon-stroke)" stroke-width="1.25" />
										<circle cx="15" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
										<circle cx="49" cy="9" r="1.4" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="0.9" />
									</svg>
								</div>

								<div class="mj-candy-body is-compact">
									<div class="mj-menu-list is-dropdown">
										{#each link.children as child (child.name)}
											<a
												href={child.url}
												target={child.external ? "_blank" : undefined}
												rel={child.external ? "noopener noreferrer" : undefined}
												class="mj-menu-item"
												class:is-current={isNavUrlActive(child.url, child.external)}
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
								</div>
							</div>
						{/if}
					</div>
				{:else}
					<a
						href={link.url}
						target={link.external ? "_blank" : undefined}
						rel={link.external ? "noopener noreferrer" : undefined}
						class="mj-nav-link"
						class:is-active={isNavUrlActive(link.url, link.external)}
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

		<!-- 右侧双层蕾丝虚线糖纸工具按键组 -->
		<div class="mj-tools">
			<button
				type="button"
				class="v01-lace-btn mj-tool-btn mj-search-icon-btn"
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
				class="v01-lace-btn mj-tool-btn mj-music-btn"
				class:is-playing={isPlayingMusic}
				aria-label={isPlayingMusic ? "暂停背景音乐" : "播放背景音乐"}
				onclick={onToggleMusic}
			>
				<MacaronIcon name="music" size={16} />
			</button>

			<button
				type="button"
				class="v01-lace-btn mj-tool-btn mj-sfx-btn"
				class:is-playing={sfxEnabled}
				aria-label={sfxEnabled ? "关闭杂货铺轻音效" : "开启杂货铺风铃与盖章轻音效"}
				onclick={onToggleSfx}
			>
				<MacaronIcon name={sfxEnabled ? "bell" : "bell-off"} size={15} />
			</button>

			<button
				type="button"
				class="v01-lace-btn mj-tool-btn mj-theme-mode-btn"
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
					class="v01-lace-btn mj-tool-btn mj-palette-btn"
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
						<div class="mj-lace-scallop-cap" aria-hidden="true">
							<span class="mj-scallop-crest"></span>
							<svg class="mj-cap-bow" viewBox="0 0 64 18" width="56" height="16">
								<path d="M5 9h16M43 9h16" stroke="var(--v01-ribbon-stroke)" stroke-width="1.2" stroke-dasharray="2.5 2.5" stroke-linecap="round" />
								<circle cx="32" cy="9" r="3.6" fill="var(--v01-blossom-petal)" stroke="var(--v01-blossom-stroke)" stroke-width="1.2" />
								<circle cx="32" cy="9" r="1.4" fill="var(--v01-blossom-center)" />
							</svg>
						</div>
						<div class="mj-candy-body">
							<div class="mj-menu-section">
								<div class="mj-menu-head">
									<span>糖纸配色盒</span>
								</div>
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
											{#if activeAccent === item.key}
												<span class="mj-palette-check"><MacaronIcon name="check" size={13} /></span>
											{/if}
										</button>
									{/each}
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>

			<SiteStyleSwitcher variant="macaron" placement={menuPlacement} />

			<button
				type="button"
				class="v01-lace-btn mj-tool-btn mj-mobile-trigger"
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
					<img
						src={activeBrandLogo.src}
						alt={activeBrandLogo.label}
						width="36"
						height="36"
						loading="lazy"
						decoding="async"
					/>
					<div class="mj-drawer-brand-text">
						<span>{siteTitle}</span>
						<small>{activeBrandLogo.label}</small>
					</div>
				</div>
				<button
					type="button"
					class="v01-lace-btn mj-tool-btn"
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

				<!-- 移动端品牌徽章快切 -->
				<div class="mj-drawer-prefs">
					<div class="mj-drawer-group-title">招牌徽章</div>
					<div class="mj-drawer-logo-row">
						{#each BRAND_LOGOS as logo (logo.id)}
							<button
								type="button"
								class="mj-drawer-logo-btn"
								class:is-selected={logo.id === activeBrandLogo.id}
								aria-label={`切换品牌徽章：${logo.label}`}
								onclick={() => selectBrandLogo(logo.id)}
							>
								<img src={logo.src} alt={logo.label} width="36" height="36" loading="lazy" decoding="async" />
							</button>
						{/each}
					</div>
				</div>

				<!-- 移动端配色与轻音效切换 -->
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
		background-color: color-mix(in srgb, var(--mj-paper) 98%, transparent);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border-top: 1.5px dashed var(--v01-lace-outer);
		border-bottom: 1.5px dashed var(--v01-lace-outer);
		box-shadow: 0 -4px 16px rgba(72, 42, 52, 0.06), 0 3px 10px rgba(72, 42, 52, 0.05);
		transition:
			box-shadow 0.22s ease,
			border-color 0.22s ease,
			background-color 0.22s ease;
	}

	/* 内层细点状蕾丝边线 */
	.mj-navbar-wrap::before {
		content: "";
		position: absolute;
		top: 3px;
		left: 0;
		right: 0;
		border-top: 1px dotted var(--v01-lace-inner);
		pointer-events: none;
	}

	.mj-navbar-wrap.is-pinned {
		border-top-color: transparent;
		border-bottom-color: var(--v01-lace-outer);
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

	/* 左侧 2.5D 融合吉祥物招牌 */
	.mj-brand-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.mj-brand-lockup {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		height: 2.65rem;
		padding: 0 0.74rem 0 0.26rem;
		border-radius: 999px;
		border: 1.5px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		cursor: pointer;
		transition:
			border-color 0.18s ease,
			border-style 0.18s ease,
			color 0.18s ease,
			transform 0.24s var(--v01-spring);
	}

	.mj-brand-lockup:hover,
	.mj-brand-lockup.is-open {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.02);
	}

	.mj-brand-mascot-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.85rem;
		height: 2.85rem;
		margin: -0.35rem 0;
		flex-shrink: 0;
	}

	.mj-brand-mascot {
		width: 48px;
		height: 48px;
		object-fit: contain;
		filter: drop-shadow(0 3px 4px rgba(64, 42, 32, 0.16));
		transition: transform 0.26s var(--v01-spring);
	}

	.mj-brand-lockup:hover .mj-brand-mascot,
	.mj-brand-lockup.is-open .mj-brand-mascot {
		transform: rotate(-4deg) scale(1.07);
	}

	.mj-brand-wordmark {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		line-height: 1.1;
		gap: 0.14rem;
	}

	.mj-brand-title {
		font-family: var(--mj-font-display);
		font-size: 0.98rem;
		font-weight: 800;
		letter-spacing: 0.02em;
		white-space: nowrap;
	}

	.mj-brand-craft-tag {
		display: inline-flex;
		align-items: center;
		padding: 0.04rem 0.38rem;
		border-radius: 999px;
		border: 1px dashed var(--v01-lace-outer);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe);
		color: var(--mj-accent-ink);
		font-size: 0.58rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		line-height: 1.25;
	}

	.mj-brand-caret {
		display: inline-flex;
		color: var(--mj-ink-3);
		margin-left: 0.05rem;
		transition: transform 0.2s ease, color 0.16s ease;
	}

	.mj-brand-caret.open {
		transform: rotate(180deg);
		color: var(--mj-accent-ink);
	}

	/* 中间导航：蕾丝糖纸斜纹洗光 + 手绘波浪下划线（零厚重实色底块） */
	.mj-nav-links {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.36rem;
	}

	.mj-nav-group {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.mj-nav-link {
		--nav-stripe: var(--v01-candy-stripe);
		--nav-edge: var(--mj-accent);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		gap: 0.34rem;
		height: 2.28rem;
		padding: 0 0.78rem;
		border: 1.5px dashed transparent;
		border-radius: 999px;
		background: transparent;
		color: var(--mj-ink-2);
		font-size: 0.875rem;
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition:
			color 0.18s ease,
			border-color 0.18s ease,
			border-style 0.18s ease,
			transform 0.26s var(--v01-spring);
	}

	/* 克制精致的细蕾丝虚线底边（居中向两侧平滑展开，无波浪泛滥） */
	.mj-nav-link::after {
		content: "";
		position: absolute;
		left: 0.68rem;
		right: 0.68rem;
		bottom: 4px;
		height: 0;
		border-bottom: 1.5px dashed var(--nav-edge);
		transform: scaleX(0);
		transform-origin: center;
		opacity: 0;
		pointer-events: none;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.2s ease;
	}

	.mj-nav-links > :nth-child(2n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(2n) {
		--nav-stripe: var(--v01-candy-stripe-mint);
		--nav-edge: var(--mj-mint);
	}

	.mj-nav-links > :nth-child(3n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(3n) {
		--nav-stripe: var(--v01-candy-stripe-lemon);
		--nav-edge: var(--mj-lemon);
	}

	.mj-nav-links > :nth-child(5n) .mj-nav-link,
	.mj-nav-links > .mj-nav-link:nth-child(5n) {
		--nav-stripe: var(--v01-candy-stripe-sky);
		--nav-edge: var(--mj-sky);
	}

	.mj-nav-link:hover,
	.mj-nav-link.is-open {
		border-style: dotted;
		border-color: var(--nav-edge);
		background-color: var(--mj-paper);
		background-image: var(--nav-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-ink);
		transform: scale(1.03);
	}

	.mj-nav-link:hover::after,
	.mj-nav-link.is-open::after,
	.mj-nav-link.is-active::after {
		transform: scaleX(1);
		opacity: 0.94;
	}

	.mj-nav-ico {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--mj-ink-3);
		flex-shrink: 0;
		transition: color 0.16s ease, transform 0.2s var(--v01-spring);
	}

	.mj-nav-link:hover .mj-nav-ico,
	.mj-nav-link.is-open .mj-nav-ico,
	.mj-nav-link.is-active .mj-nav-ico {
		color: var(--mj-accent-ink);
		transform: scale(1.1);
	}

	.mj-nav-links .mj-nav-link.is-active {
		--nav-stripe: var(--v01-candy-stripe);
		--nav-edge: var(--mj-accent);
		border-color: color-mix(in srgb, var(--mj-accent) 55%, transparent);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		font-weight: 700;
	}

	.mj-nav-badge {
		font-size: 0.64rem;
		font-weight: 700;
		padding: 0.05rem 0.38rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-mint);
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe-mint);
		color: var(--mj-mint-ink);
		line-height: 1.35;
	}

	.mj-nav-caret {
		display: inline-flex;
		opacity: 0.72;
		transition: transform 0.2s ease;
	}

	.mj-nav-caret.open {
		transform: rotate(180deg);
	}

	/* =====================================================================
	   核心亮点：扇贝蕾丝糖纸折叠下拉菜单（.mj-menu-panel）
	   顶部真实扇贝蕾丝冠边 + 手绘蝴蝶结饰花 + 可见草莓糖霜波点底纸 +
	   虚线缝边分隔 + 悬停波浪蕾丝底线与透亮糖果斜纹（绝非厚重纯色条！）
	   ===================================================================== */
	.mj-menu-panel {
		position: absolute;
		top: calc(100% + 0.68rem);
		left: 0;
		min-width: 12.2rem;
		padding-top: 9px;
		background: transparent;
		filter: drop-shadow(0 12px 26px rgba(68, 38, 48, 0.2));
		z-index: 80;
		overflow: visible;
		animation: mjDropDown 0.14s var(--v01-spring) both;
	}

	:global(html.dark) .mj-menu-panel {
		filter: drop-shadow(0 14px 32px rgba(6, 2, 12, 0.62));
	}

	/* 隐形悬停桥梁，防滑向下拉菜单途中闪关 */
	.mj-menu-panel::before {
		content: "";
		position: absolute;
		left: -6px;
		right: -6px;
		top: -0.95rem;
		height: 1.15rem;
	}

	.mj-menu-panel.is-up {
		top: auto;
		bottom: calc(100% + 0.68rem);
		animation: mjDropUp 0.2s var(--v01-spring);
	}

	.mj-menu-panel.is-up::before {
		top: auto;
		bottom: -0.95rem;
	}

	.mj-lace-scallop-cap {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 22px;
		margin: 0;
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border-left: 1.5px dashed var(--v01-lace-outer);
		border-right: 1.5px dashed var(--v01-lace-outer);
		z-index: 2;
	}

	.mj-scallop-crest {
		position: absolute;
		top: -10px;
		left: -1.5px;
		right: -1.5px;
		height: 11px;
		background-image: var(--v01-lace-scallop-top);
		background-repeat: repeat-x;
		background-size: 20px 11px;
		pointer-events: none;
	}

	.mj-cap-bow {
		position: relative;
		z-index: 2;
		display: block;
	}

	.mj-candy-body {
		position: relative;
		border-radius: 0 0 14px 14px;
		border: 1.5px dashed var(--v01-lace-outer);
		border-top: 1px dotted var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
	}


	.mj-site-panel {
		width: 18rem;
	}

	.mj-menu-section {
		position: relative;
		z-index: 1;
		padding: 0.56rem 0.68rem 0.66rem;
	}

	.mj-menu-section.is-branches {
		border-top: 1.5px dashed var(--v01-lace-inner);
		padding-top: 0.52rem;
	}

	.mj-nav-dropdown {
		left: 50%;
		transform: translateX(-50%);
		min-width: 11.8rem;
		animation: mjDropDownC 0.14s var(--v01-spring) both;
	}

	.mj-nav-dropdown.is-up {
		animation: mjDropUpC 0.14s var(--v01-spring) both;
	}

	@keyframes mjDropDown {
		from { opacity: 0; transform: translateY(-5px) scale(0.97); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}
	@keyframes mjDropUp {
		from { opacity: 0; transform: translateY(5px) scale(0.97); }
		to { opacity: 1; transform: translateY(0) scale(1); }
	}
	@keyframes mjDropDownC {
		from { opacity: 0; transform: translate(-50%, -5px) scale(0.97); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}
	@keyframes mjDropUpC {
		from { opacity: 0; transform: translate(-50%, 5px) scale(0.97); }
		to { opacity: 1; transform: translate(-50%, 0) scale(1); }
	}

	.mj-menu-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.08rem 0.3rem 0.42rem;
		margin-bottom: 0.38rem;
		border-bottom: 1.5px dashed var(--v01-lace-inner);
		font-family: var(--mj-font-display);
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--mj-accent-ink);
	}

	.mj-head-hint {
		font-family: var(--mj-font-body);
		font-size: 0.66rem;
		font-weight: 600;
		color: var(--mj-ink-3);
	}

	/* 4 枚招牌徽章 2x2 切换格 */
	.mj-logo-picker {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.4rem;
	}

	.mj-logo-option {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.24rem;
		padding: 0.46rem 0.36rem 0.42rem;
		border-radius: 10px;
		border: 1.5px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		cursor: pointer;
		transition:
			border-color 0.16s ease,
			border-style 0.16s ease,
			color 0.16s ease,
			transform 0.22s var(--v01-spring);
	}

	.mj-logo-option:hover,
	.mj-logo-option.is-selected {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		color: var(--mj-accent-ink);
		transform: scale(1.03);
	}

	.mj-logo-option img {
		width: 44px;
		height: 44px;
		object-fit: contain;
		filter: drop-shadow(0 2px 3px rgba(64, 42, 32, 0.14));
	}

	.mj-logo-opt-name {
		font-size: 0.69rem;
		font-weight: 700;
		white-space: nowrap;
	}

	.mj-logo-opt-check {
		position: absolute;
		top: 5px;
		right: 6px;
		color: var(--mj-accent-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.mj-menu-list {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 0.22rem;
	}

	.mj-menu-list.is-dropdown {
		padding: 0.48rem 0.56rem 0.56rem;
	}

	/* 菜单条目：透亮淡彩细纹 + 细密点状蕾丝下划线（克制平顺，绝不滥用大波浪） */
	.mj-menu-item {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		padding: 0.46rem 0.64rem 0.5rem;
		border-radius: 9px;
		border: 1px dashed transparent;
		color: var(--mj-ink);
		font-size: 0.84rem;
		font-weight: 600;
		text-decoration: none;
		transition:
			border-color 0.16s ease,
			border-style 0.16s ease,
			color 0.16s ease;
	}

	.mj-menu-item::after {
		content: "";
		position: absolute;
		left: 0.64rem;
		right: 0.64rem;
		bottom: 4px;
		height: 0;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-accent) 68%, transparent);
		transform: scaleX(0);
		transform-origin: left center;
		opacity: 0;
		pointer-events: none;
		transition:
			transform 0.36s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.18s ease;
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
		transition: color 0.16s ease, transform 0.2s var(--v01-spring);
	}

	.mj-menu-item:hover .mj-menu-ico,
	.mj-menu-item.is-current .mj-menu-ico {
		color: var(--mj-accent-ink);
		transform: scale(1.1);
	}

	.mj-menu-item:hover,
	.mj-menu-item.is-current {
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		border-style: dotted;
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
	}

	.mj-menu-item:hover::after,
	.mj-menu-item.is-current::after {
		transform: scaleX(1);
		opacity: 0.94;
	}

	.mj-menu-item.is-disabled {
		opacity: 0.52;
		cursor: not-allowed;
	}

	.mj-menu-tag {
		font-size: 0.67rem;
		padding: 0.06rem 0.4rem;
		border-radius: 999px;
		border: 1px dashed var(--mj-border-strong);
		background: var(--mj-paper-warm);
		color: var(--mj-ink-3);
	}

	.mj-menu-ext,
	.mj-menu-check {
		display: inline-flex;
		opacity: 0.8;
	}

	/* 右侧双层蕾丝虚线圆润工具键 */
	.mj-tools {
		display: flex;
		align-items: center;
		gap: 0.44rem;
	}

	.mj-tool-btn {
		--tool-edge: var(--mj-accent);
		--tool-ink: var(--mj-accent-ink);
		--tool-stripe: var(--v01-candy-stripe);
		width: 2.26rem;
		height: 2.26rem;
		padding: 0;
		border-radius: 999px;
		color: var(--mj-ink-2);
	}

	.mj-search-icon-btn {
		--tool-edge: var(--mj-pink);
		--tool-ink: var(--mj-pink-ink);
		--tool-stripe: var(--v01-candy-stripe);
	}

	.mj-music-btn {
		--tool-edge: var(--mj-mint);
		--tool-ink: var(--mj-mint-ink);
		--tool-stripe: var(--v01-candy-stripe-mint);
	}

	.mj-sfx-btn {
		--tool-edge: var(--mj-lemon);
		--tool-ink: var(--mj-lemon-ink);
		--tool-stripe: var(--v01-candy-stripe-lemon);
	}

	.mj-theme-mode-btn {
		--tool-edge: var(--mj-sky);
		--tool-ink: var(--mj-sky-ink);
		--tool-stripe: var(--v01-candy-stripe-sky);
	}

	.mj-palette-btn {
		--tool-edge: var(--mj-lavender);
		--tool-ink: var(--mj-lavender-ink);
		--tool-stripe: var(--v01-candy-stripe-lavender);
	}

	.mj-tool-btn:hover,
	.mj-tool-btn.is-open {
		border-color: var(--tool-edge);
		background-image: var(--tool-stripe), var(--v01-sugar-dots-dense);
		color: var(--tool-ink);
		box-shadow: 0 2px 6px rgba(84, 58, 42, 0.08);
	}

	.mj-tool-btn :global(svg) {
		position: relative;
		z-index: 1;
		transition: transform 0.2s var(--v01-spring);
	}

	.mj-sfx-btn:hover :global(svg) {
		animation: mjBellRing 0.55s ease;
	}

	.mj-tool-btn.is-playing {
		border-style: dotted;
		border-color: var(--mj-mint);
		background-image: var(--v01-candy-stripe-mint), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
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
		width: 14rem;
	}

	.mj-palette-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.28rem;
	}

	.mj-palette-chip {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.44rem 0.58rem 0.5rem;
		border-radius: 9px;
		border: 1px dashed transparent;
		background: transparent;
		color: var(--mj-ink);
		font-size: 0.82rem;
		font-weight: 600;
		cursor: pointer;
		transition: border-color 0.16s ease, color 0.16s ease;
	}

	.mj-palette-chip::after {
		content: "";
		position: absolute;
		left: 0.58rem;
		right: 0.58rem;
		bottom: 4px;
		height: 0;
		border-bottom: 1.5px dotted color-mix(in srgb, var(--mj-accent) 68%, transparent);
		transform: scaleX(0);
		transform-origin: left center;
		opacity: 0;
		transition:
			transform 0.34s cubic-bezier(0.16, 1, 0.3, 1),
			opacity 0.18s ease;
	}

	.mj-palette-chip:hover,
	.mj-palette-chip.is-selected {
		background-color: var(--mj-paper);
		background-image: var(--v01-candy-stripe), var(--v01-sugar-dots-dense);
		background-size: auto, 10px 10px;
		border-style: dotted;
		border-color: var(--mj-accent);
		color: var(--mj-accent-ink);
	}

	.mj-palette-chip:hover::after,
	.mj-palette-chip.is-selected::after {
		transform: scaleX(1);
		opacity: 0.9;
	}

	.mj-palette-check {
		margin-left: auto;
		display: inline-flex;
	}

	.mj-swatch {
		width: 0.85rem;
		height: 0.85rem;
		border-radius: 999px;
		border: 1.5px solid var(--mj-paper);
		box-shadow: 0 0 0 1px rgba(57, 47, 45, 0.2);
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
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots), var(--v01-paper-grain);
		background-size: 16px 16px, 180px 180px;
		border-left: 1.5px dashed var(--v01-lace-outer);
		box-shadow: var(--mj-shadow-float);
		display: flex;
		flex-direction: column;
	}

	.mj-drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.85rem 1rem;
		border-bottom: 1.5px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper-warm);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
	}

	.mj-drawer-brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--mj-font-display);
		font-weight: 700;
	}

	.mj-drawer-brand img {
		width: 36px;
		height: 36px;
		object-fit: contain;
		filter: drop-shadow(0 2px 3px rgba(64, 42, 32, 0.14));
	}

	.mj-drawer-brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}

	.mj-drawer-brand-text small {
		font-family: var(--mj-font-body);
		font-size: 0.66rem;
		font-weight: 600;
		color: var(--mj-accent-ink);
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
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		border: 1.5px dashed var(--v01-lace-outer);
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
		border: 1px dashed var(--v01-lace-inner);
		background-color: var(--mj-paper);
		background-image: var(--v01-sugar-dots-dense);
		background-size: 10px 10px;
		color: var(--mj-ink-2);
		font-size: 0.82rem;
		font-weight: 500;
		text-decoration: none;
	}

	.mj-drawer-prefs {
		margin-top: 0.35rem;
		padding-top: 0.85rem;
		border-top: 1px dashed var(--v01-lace-inner);
	}

	.mj-drawer-logo-row {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.42rem;
	}

	.mj-drawer-logo-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.3rem;
		border-radius: 10px;
		border: 1.5px dashed var(--v01-lace-inner);
		background: var(--mj-paper);
		cursor: pointer;
	}

	.mj-drawer-logo-btn.is-selected {
		border-style: dotted;
		border-color: var(--mj-accent);
		background-image: var(--v01-candy-stripe);
	}

	.mj-drawer-logo-btn img {
		width: 34px;
		height: 34px;
		object-fit: contain;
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
		border: 1.5px dashed var(--v01-lace-inner);
		background: var(--mj-paper);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
	}

	.mj-drawer-swatch.is-selected {
		border-style: dotted;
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
		padding: 0 0.72rem;
		border-radius: 999px;
		border: 1.5px dashed var(--v01-lace-outer);
		background: var(--mj-paper);
		color: var(--mj-ink-2);
		font-size: 0.76rem;
		font-weight: 600;
		cursor: pointer;
	}

	.mj-drawer-sfx-btn.is-on {
		border-style: dotted;
		border-color: var(--mj-mint);
		background-image: var(--v01-candy-stripe-mint);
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
		.mj-palette-wrap,
		.mj-sfx-btn {
			display: none;
		}
		.mj-tool-btn {
			width: 2.02rem;
			height: 2.02rem;
		}
		.mj-brand-mascot-wrap {
			width: 2.3rem;
			height: 2.3rem;
		}
		.mj-brand-mascot {
			width: 38px;
			height: 38px;
		}
		.mj-brand-title {
			font-size: 0.88rem;
		}
		.mj-brand-craft-tag {
			display: none;
		}
	}
</style>
