import type { Component } from "svelte";
import type { CommentConfig } from "@/types/commentConfig";

/** 站点页面语义种类（与视觉家族无关） */
export type PageKind =
	| "home"
	| "post"
	| "archive"
	| "chat"
	| "not-found"
	| "subpage"
	| "exempt";

/** 桌面/响应空间布局模式 */
export type SiteLayoutMode =
	| "three-col"
	| "two-col-left"
	| "two-col-right"
	| "single"
	| "workspace";

/** 滚动责任归属：document 为常规文档滚动，workspace 为应用内部滚动 */
export type PageScrollOwner = "document" | "workspace";

/** 页面对常驻区域的需求描述 */
export interface PageRegionVisibility {
	hero: boolean;
	topbar: boolean;
	leftRail: boolean;
	rightRail: boolean;
	footer: boolean;
	floatingControls: boolean;
}

/** 页面级显式语义声明（供 404.astro 等路由显式覆盖路径预判） */
export interface PageDescriptorHint {
	kind?: PageKind;
	layout?: SiteLayoutMode;
}

/** 页面级微缩 Hero 标题与元信息（供常驻 Hero 在非首页展示标题与文章信息） */
export interface PageHeroMeta {
	title: string;
	description?: string;
	category?: string;
	published?: string;
	words?: number;
	minutes?: number;
	isPost?: boolean;
}

/** 统一页面描述契约：Astro SSR、首帧脚本与 Swup 运行时读取同一份派生结果 */
export interface PageDescriptor {
	pathname: string;
	kind: PageKind;
	isHome: boolean;
	pageNumber: number | null;
	isExempt: boolean;
	isAdapted: boolean;
	layout: SiteLayoutMode;
	scrollOwner: PageScrollOwner;
	regions: PageRegionVisibility;
}

/** 跨家族通用的语义图标名称集合 */
export type SiteIconName =
	| "search"
	| "music"
	| "sun"
	| "moon"
	| "palette"
	| "menu"
	| "close"
	| "chevron-down"
	| "chevron-right"
	| "chevron-left"
	| "arrow-right"
	| "external"
	| "pin"
	| "play"
	| "pause"
	| "prev"
	| "next"
	| "list-music"
	| "repeat"
	| "repeat-one"
	| "shuffle"
	| "sparkle"
	| "reset"
	| "sticker"
	| "image"
	| "plus"
	| "check"
	| "copy"
	| "mail"
	| "github"
	| "bilibili"
	| "youtube"
	| "qq"
	| "chat"
	| "rocket"
	| "book"
	| "tag"
	| "folder"
	| "clock"
	| "calendar"
	| "heart"
	| "camera"
	| "list"
	| "grid"
	| "rss"
	| "receipt"
	| "comment"
	| "feather"
	| "tea"
	| "lock"
	| "sort"
	| "volume"
	| "volume-off"
	| "lyrics"
	| "lyrics-off"
	| "bell"
	| "bell-off"
	| "arrow-down"
	| "arrow-up"
	| "stamp"
	| "gift"
	| "fortune"
	| "refresh"
	| "star"
	| "send"
	| "home"
	| "article"
	| "group"
	| "user"
	| "info"
	| "archive"
	| "layers"
	| "atom"
	| "link"
	| "aperture"
	| "train"
	| "cyclone"
	| "timeline"
	| "devices"
	| "bookmark"
	| "film"
	| "gamepad"
	| "chart"
	| "cloud"
	| "wrench";

export interface SiteNavItem {
	name: string;
	url: string;
	icon?: SiteIconName;
	external?: boolean;
	badge?: string;
	children?: Array<{
		name: string;
		url: string;
		icon?: SiteIconName;
		external?: boolean;
	}>;
}

export interface SiteSwitcherItem {
	title: string;
	url: string;
	key?: string;
	external?: boolean;
	disabled?: boolean;
	disabledLabel?: string;
}

export interface SiteProfileLink {
	name: string;
	icon: string;
	url: string;
	copyText?: string;
	isMailto?: boolean;
	encodedEmail?: string;
	isQQ?: boolean;
	isQmUrl?: boolean;
	qqNumber?: string;
}

export interface SiteProfileData {
	avatar: string;
	name: string;
	bio: string;
	intro: string;
	links: SiteProfileLink[];
}

export interface SiteAnnouncementData {
	content: string;
	closable: boolean;
	link?: {
		enable: boolean;
		text: string;
		url: string;
		external?: boolean;
	};
}

export interface SiteTrack {
	name: string;
	artist: string;
	url: string;
	cover: string;
	lrc?: string;
}

export interface SiteCategory {
	name: string;
	count: number;
	url: string;
}

export interface SiteTag {
	name: string;
	count: number;
}

export interface SiteProjectLink {
	label: string;
	url: string;
	kind: "github" | "site" | "video";
	icon?: SiteIconName;
	githubRepo?: string;
	buildStars?: number;
	starsText?: string;
	disabled?: boolean;
}

export interface SiteProject {
	id: string;
	title: string;
	description: string;
	image: string;
	status: string;
	statusLabel: string;
	published?: string;
	tags: string[];
	url: string;
	githubUrl?: string;
	githubRepo?: string;
	buildStars?: number;
	starsText?: string;
	siteUrl?: string;
	links?: SiteProjectLink[];
}

export interface SitePostSummary {
	id: string;
	title: string;
	description: string;
	url: string;
	published: string;
	publishedTs: number;
	category: string;
	tags: string[];
	image: string;
	pinned: boolean;
	words: number;
	minutes: number;
	password: boolean;
}

export interface SiteDynamicItem {
	id: string;
	text: string;
	published: string;
	publishedTs: number;
	location?: string;
	pinned?: boolean;
	hasImages?: boolean;
	url: string;
}

export interface SiteFriendItem {
	title: string;
	desc: string;
	siteurl: string;
	imgurl: string;
}

export interface SiteAlbumPreview {
	id: string;
	name: string;
	location: string;
	date: string;
	cover: string;
	url: string;
}

export interface SiteStatsData {
	postCount: number;
	projectCount: number;
	dynamicCount: number;
	friendCount: number;
	totalWords: number;
	siteStartDate: string;
	lastUpdated: string;
}

/** 站点构建平台、托管平台与运行环境元信息（原版流萤与手账家族共用单一真源） */
export interface SiteInfoData {
	buildPlatform: string;
	hostingPlatform: string;
	autoDetectHosting: boolean;
	blogVersion: string;
	blogRepoUrl: string;
	licenseName: string;
	siteDomain: string;
	astroVersion: string;
	nodeVersion: string;
	pnpmVersion: string;
	buildTime: string;
	systemInfo: string;
}

export interface SiteActivityEntry {
	date: string;
	count: number;
	titles: string[];
}

/**
 * 轻量子页面共享外壳数据契约（与具体视觉家族无关）
 * 非首页页面可省略全量文章/标签列表，由公共搜索服务按需懒加载。
 */
export interface SiteShellData {
	siteTitle: string;
	siteLogo: string;
	siteDescription: string;
	subtitles?: string[];
	navLinks: SiteNavItem[];
	siteSwitcher: SiteSwitcherItem[];
	profile: SiteProfileData;
	announcement: SiteAnnouncementData;
	playlist: SiteTrack[];
	categories?: SiteCategory[];
	tags?: SiteTag[];
	projects?: SiteProject[];
	posts?: SitePostSummary[];
	dynamics: SiteDynamicItem[];
	friends: SiteFriendItem[];
	albums: SiteAlbumPreview[];
	stats: SiteStatsData;
	siteInfo?: SiteInfoData;
	activityMap: Record<string, SiteActivityEntry>;
	commentConfig: CommentConfig;
}

/** 完整站点外壳数据契约（含全量文章、分类、标签与项目，供首页与扩展家族消费） */
export interface SiteFullShellData extends SiteShellData {
	subtitles: string[];
	categories: SiteCategory[];
	tags: SiteTag[];
	projects: SiteProject[];
	posts: SitePostSummary[];
}

/** 统一首页数据契约（与视觉家族无关） */
export interface SiteHomeData extends SiteFullShellData {
	initialPage: number;
}

/** 统一首页主题主体组件契约 */
export type SiteHomeComponent = Component<{ data: SiteHomeData }>;
