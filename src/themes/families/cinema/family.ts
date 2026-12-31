import type {
	FamilyPresentation,
	PageDescriptor,
	ThemeFamilyDefinition,
} from "@/themes/contracts";

/**
 * 仅限开发/测试的无侧栏全屏异构家族样例（cinema）：
 * - 通过中立 ThemeFamilyDefinition 声明非工作区有效布局为 single，并关闭 hero / 左右双侧栏；
 * - 100% 由宿主与首帧通用读取，无需在核心、首帧、槽位或既有家族中出现 "cinema" 特判。
 */
export const CINEMA_FAMILY: ThemeFamilyDefinition = {
	id: "cinema",
	name: "无侧栏影院家族（开发样例）",
	description:
		"无侧栏宽幅全屏异构阅读布局，验证独立家族接入全站导航、文章与聊天业务",
	chromeHost: "persistent-slots",
	hasCustomHomeFeed: true,
	resolvePresentation(page: PageDescriptor): FamilyPresentation {
		if (page.isExempt) {
			return {
				family: "cinema",
				chromeHost: "persistent-slots",
				hasCustomHomeFeed: true,
				effectiveLayout: "single",
				scrollOwner: "document",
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
		const isWorkspace = page.layout === "workspace";
		return {
			family: "cinema",
			chromeHost: "persistent-slots",
			hasCustomHomeFeed: true,
			effectiveLayout: isWorkspace ? "workspace" : "single",
			scrollOwner: isWorkspace ? "workspace" : "document",
			regions: {
				hero: false,
				topbar: true,
				leftRail: false,
				rightRail: false,
				footer: !isWorkspace,
				floatingControls: !isWorkspace,
			},
		};
	},
};
