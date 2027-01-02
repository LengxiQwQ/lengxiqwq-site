/**
 * 手账家族数据契约（与全站中立契约 `@/themes/contracts` 同源映射，消除双份类型漂移）。
 * 保留所有历史 `Macaron*` 导出别名以确保零破坏兼容，同时保留手账专属 `MacaronAccentKey`。
 */
export type {
	SiteActivityEntry as MacaronActivityEntry,
	SiteAlbumPreview as MacaronAlbumPreview,
	SiteAnnouncementData as MacaronAnnouncementData,
	SiteCategory as MacaronCategory,
	SiteDynamicItem as MacaronDynamicItem,
	SiteFriendItem as MacaronFriendItem,
	SiteFullShellData as MacaronShellData,
	SiteHomeData as MacaronHomeData,
	SiteIconName as MacaronIconName,
	SiteInfoData as MacaronSiteInfoData,
	SiteLayoutMode as MacaronShellLayout,
	SiteNavItem as MacaronNavItem,
	SitePostSummary as MacaronPost,
	SiteProfileData as MacaronProfileData,
	SiteProfileLink as MacaronProfileLink,
	SiteProject as MacaronProject,
	SiteProjectLink as MacaronProjectLink,
	SiteShellData as MacaronBaseShellData,
	SiteStatsData as MacaronStatsData,
	SiteSwitcherItem as MacaronSiteSwitcherItem,
	SiteTag as MacaronTag,
	SiteTrack as MacaronTrack,
} from "@/themes/contracts";

export type MacaronAccentKey =
	| "strawberry"
	| "mint"
	| "sky"
	| "lavender"
	| "lemon";
