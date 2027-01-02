import type {
	FamilyPresentation,
	PageDescriptor,
	ThemeFamilyDefinition,
} from "@/themes/contracts";

/** 手账界面家族声明（与 Firefly 平级，消费中立 ThemeFamilyDefinition 契约） */
export const MACARON_FAMILY: ThemeFamilyDefinition = {
	id: "macaron",
	name: "马卡龙手账家族",
	description: "点阵手账纸、手工毛边纸页、三栏锁底工作区与多款主题皮肤",
	chromeHost: "persistent-slots",
	hasCustomHomeFeed: true,
	resolvePresentation(page: PageDescriptor): FamilyPresentation {
		// 聊天室暂固定采用原版流萤外观（纯绿工作区 + 原版顶栏），离开后自动恢复用户所选的手账系主题
		if (page.layout === "workspace" || page.kind === "chat") {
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
		const showHero = !page.isExempt && page.layout !== "single";
		return {
			family: "macaron",
			chromeHost: "persistent-slots",
			hasCustomHomeFeed: true,
			effectiveLayout: page.layout,
			scrollOwner: page.scrollOwner,
			regions: {
				...page.regions,
				hero: showHero,
			},
		};
	},
};
