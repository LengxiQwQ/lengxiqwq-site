import type {
	FamilyPresentation,
	PageDescriptor,
	ThemeFamilyDefinition,
} from "@/themes/contracts";

/**
 * 原版流萤界面家族声明（与 Macaron 平级，消费中立 ThemeFamilyDefinition 契约）：
 * 保留全部原版 Astro 导航、壁纸横幅、吸顶、目录、双侧栏、阅读与音乐交互，
 * 公共能力（主题解析、壁纸目录、搜索/音频服务、独立浮层）由 core/services 统一提供。
 */
export const FIREFLY_FAMILY: ThemeFamilyDefinition = {
	id: "firefly",
	name: "流萤家族",
	description:
		"经典通透卡片、动漫壁纸横幅与原版双侧栏结构，支持同家族皮肤分支无重建热切",
	chromeHost: "astro-static",
	hasCustomHomeFeed: false,
	resolvePresentation(page: PageDescriptor): FamilyPresentation {
		if (page.isExempt) {
			return {
				family: "firefly",
				chromeHost: "astro-static",
				hasCustomHomeFeed: false,
				effectiveLayout: page.layout,
				scrollOwner: page.scrollOwner,
				regions: {
					hero: false,
					topbar: false,
					leftRail: false,
					rightRail: false,
					footer: false,
					floatingControls: false,
				},
			};
		}
		if (page.layout === "workspace") {
			return {
				family: "firefly",
				chromeHost: "astro-static",
				hasCustomHomeFeed: false,
				effectiveLayout: "workspace",
				scrollOwner: "workspace",
				regions: {
					hero: false,
					topbar: true,
					leftRail: false,
					rightRail: false,
					footer: false,
					floatingControls: false,
				},
			};
		}
		return {
			family: "firefly",
			chromeHost: "astro-static",
			hasCustomHomeFeed: false,
			effectiveLayout: page.layout,
			scrollOwner: page.scrollOwner,
			regions: {
				hero: page.isHome && page.layout !== "single",
				topbar: true,
				leftRail: page.layout === "three-col" || page.layout === "two-col-left",
				rightRail:
					page.layout === "three-col" || page.layout === "two-col-right",
				footer: true,
				floatingControls: true,
			},
		};
	},
};
