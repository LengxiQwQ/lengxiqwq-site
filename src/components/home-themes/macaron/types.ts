import type { CommentConfig } from "@/types/commentConfig";

export type MacaronIconName =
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
	| "chart";

export type MacaronAccentKey =
	| "strawberry"
	| "mint"
	| "sky"
	| "lavender"
	| "lemon";

export interface MacaronNavItem {
	name: string;
	url: string;
	icon?: MacaronIconName;
	external?: boolean;
	badge?: string;
	children?: Array<{
		name: string;
		url: string;
		icon?: MacaronIconName;
		external?: boolean;
	}>;
}

export interface MacaronSiteSwitcherItem {
	title: string;
	url: string;
	key?: string;
	external?: boolean;
	disabled?: boolean;
}

export interface MacaronProfileLink {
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

export interface MacaronProfileData {
	avatar: string;
	name: string;
	bio: string;
	intro: string;
	links: MacaronProfileLink[];
}

export interface MacaronAnnouncementData {
	content: string;
	closable: boolean;
	link?: {
		enable: boolean;
		text: string;
		url: string;
		external?: boolean;
	};
}

export interface MacaronTrack {
	name: string;
	artist: string;
	url: string;
	cover: string;
	lrc?: string;
}

export interface MacaronCategory {
	name: string;
	count: number;
	url: string;
}

export interface MacaronTag {
	name: string;
	count: number;
}

export interface MacaronProjectLink {
	label: string;
	url: string;
	kind: "github" | "site";
	githubRepo?: string;
	buildStars?: number;
	starsText?: string;
	disabled?: boolean;
}

export interface MacaronProject {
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
	links?: MacaronProjectLink[];
}

export interface MacaronPost {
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

export interface MacaronDynamicItem {
	id: string;
	text: string;
	published: string;
	publishedTs: number;
	location?: string;
	pinned?: boolean;
	hasImages?: boolean;
	url: string;
}

export interface MacaronFriendItem {
	title: string;
	desc: string;
	siteurl: string;
	imgurl: string;
}

export interface MacaronAlbumPreview {
	id: string;
	name: string;
	location: string;
	date: string;
	cover: string;
	url: string;
}

export interface MacaronStatsData {
	postCount: number;
	projectCount: number;
	dynamicCount: number;
	friendCount: number;
	totalWords: number;
	siteStartDate: string;
	lastUpdated: string;
}

export interface MacaronActivityEntry {
	date: string; // YYYY-MM-DD
	count: number;
	titles: string[];
}

export interface MacaronHomeData {
	siteTitle: string;
	siteLogo: string;
	siteDescription: string;
	subtitles: string[];
	navLinks: MacaronNavItem[];
	siteSwitcher: MacaronSiteSwitcherItem[];
	profile: MacaronProfileData;
	announcement: MacaronAnnouncementData;
	playlist: MacaronTrack[];
	categories: MacaronCategory[];
	tags: MacaronTag[];
	projects: MacaronProject[];
	posts: MacaronPost[];
	dynamics: MacaronDynamicItem[];
	friends: MacaronFriendItem[];
	albums: MacaronAlbumPreview[];
	stats: MacaronStatsData;
	activityMap: Record<string, MacaronActivityEntry>;
	commentConfig: CommentConfig;
	initialPage: number;
}
