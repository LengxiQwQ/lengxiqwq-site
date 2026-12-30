import { navbarMode } from "@/config";
import {
	BANNER_HEIGHT,
	BANNER_HEIGHT_HOME,
	BANNER_HEIGHT_NON_HOME,
} from "@/constants/constants";
import { isBannerMode, isFullscreenMode } from "@/utils/banner-utils";
import { updateSidebarStickySpacing } from "@/utils/grid-layout-utils";

let backToTopBtn: HTMLElement | null = null;
let navbar: HTMLElement | null = null;

// 动态导航栏：记录上一次滚动位置，用于判断滚动方向（下滑隐藏 / 上滑显示）
let lastScrollTop = 0;

/** 同步动态导航栏基准滚动位置（切回原版流萤时调用，避免把当前 scrollY 误判为刚大幅下滑而立刻藏起顶栏） */
export function syncLastScrollTop(): void {
	if (typeof document === "undefined") return;
	lastScrollTop = document.documentElement.scrollTop || window.scrollY || 0;
}

/** 切回原版流萤时同步显形顶栏并锁定当前滚动基线，彻底杜绝动态顶栏因陈旧 lastScrollTop 误隐藏 */
export function revealClassicNavbarAndSyncScroll(): void {
	if (typeof document === "undefined") return;
	navbar = navbar ?? document.getElementById("navbar-wrapper");
	navbar?.classList.remove("navbar-hidden");
	document.body?.classList.remove("dynamic-navbar-hidden");
	lastScrollTop = document.documentElement.scrollTop || window.scrollY || 0;
}

/** 优化的滚动处理函数（从 Layout.astro 迁出；visit:end 切页后也会调用） */
export function scrollFunction(): void {
	if (
		document.documentElement.classList.contains("is-page-transitioning") ||
		document.documentElement.classList.contains("is-theme-switching") ||
		document.documentElement.hasAttribute("data-chat-page") ||
		document.documentElement.hasAttribute("data-home-theme-active")
	) {
		return;
	}

	backToTopBtn = backToTopBtn ?? document.getElementById("back-to-top-btn");
	navbar = navbar ?? document.getElementById("navbar-wrapper");
	const btnEl = backToTopBtn;
	const navEl = navbar;

	const scrollTop = document.documentElement.scrollTop;
	const bannerHeight = window.innerHeight * (BANNER_HEIGHT / 100);
	const navbarElement = document.getElementById("navbar");

	// 根据滚动位置动态更新侧边栏 sticky 间距
	updateSidebarStickySpacing();

	// 使用批量DOM操作优化性能
	const operations: (() => void)[] = [];

	if (btnEl) {
		operations.push(() => {
			if (scrollTop > bannerHeight) {
				btnEl.classList.remove("hide");
			} else {
				btnEl.classList.add("hide");
			}
		});
	}

	if (navbarMode === "fixed" && navEl) {
		operations.push(() => {
			navEl.classList.remove("navbar-hidden");
		});
	} else if (navbarMode === "dynamic" && navEl) {
		// 动态：下滑隐藏 / 轻微上滑立即显示 / 滚回顶部(<80px)常显
		const delta = scrollTop - lastScrollTop;
		lastScrollTop = scrollTop;
		operations.push(() => {
			const isHome = document.body.classList.contains("is-home");
			// 壁纸/hero 边界：banner 首页 65vh、非首页 45vh；fullscreen 仅首页整屏（100lvh），非首页无 hero 为 0。
			// 越过该边界才启用「下滑隐藏 / 上滑显示」。overHero 不 gate isHome，故非首页 banner 也会跨壁纸保持
			const heroBoundary = isFullscreenMode()
				? isHome
					? window.innerHeight
					: 0
				: isBannerMode()
					? window.innerHeight *
						((isHome ? BANNER_HEIGHT_HOME : BANNER_HEIGHT_NON_HOME) / 100)
					: 0;
			const overHero = scrollTop < heroBoundary;
			if (overHero || delta < 0 || scrollTop <= 80) {
				navEl.classList.remove("navbar-hidden");
			} else if (delta > 0 && scrollTop > 150) {
				navEl.classList.add("navbar-hidden");
			}
			document.body.classList.toggle(
				"dynamic-navbar-hidden",
				navEl.classList.contains("navbar-hidden"),
			);
		});
	} else if (navEl && (isBannerMode() || isFullscreenMode())) {
		// static + banner / fullscreen：跨壁纸保持，滚到内容区才释放
		operations.push(() => {
			const isHome = document.body.classList.contains("is-home");
			// fullscreen 首页内容在 100lvh（视图顶）；banner 按横幅高度阈值
			const threshold = isFullscreenMode()
				? window.innerHeight - 88
				: window.innerHeight *
						((isHome ? BANNER_HEIGHT_HOME : BANNER_HEIGHT_NON_HOME) / 100) -
					88;

			if (scrollTop >= threshold) {
				navEl.classList.add("navbar-hidden");
			} else {
				navEl.classList.remove("navbar-hidden");
			}
		});
	}

	if (navbarElement) {
		operations.push(() => {
			if (scrollTop > 8) {
				navbarElement.classList.add("navbar-sticky-shadow");
			} else {
				navbarElement.classList.remove("navbar-sticky-shadow");
			}
		});
	}

	// 批量执行DOM操作
	if (operations.length > 0) {
		requestAnimationFrame(() => {
			operations.forEach((op) => {
				op();
			});
		});
	}
}

let scrollTimeout: number;

/** 注册滚动 / 窗口尺寸监听并初始化滚动状态（从 Layout.astro 迁出） */
export function initScroll(): void {
	// 使用优化的滚动性能处理
	window.addEventListener(
		"scroll",
		() => {
			if (scrollTimeout) {
				cancelAnimationFrame(scrollTimeout);
			}
			scrollTimeout = requestAnimationFrame(scrollFunction);
		},
		{ passive: true },
	);

	// 初始化滚动状态（例如从历史位置恢复时）
	scrollFunction();
}
