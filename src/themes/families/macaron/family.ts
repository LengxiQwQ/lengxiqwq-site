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
		const showHero =
			!page.isExempt && page.layout !== "workspace" && page.layout !== "single";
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
