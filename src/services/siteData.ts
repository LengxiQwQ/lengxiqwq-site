import { getCollection, render } from "astro:content";
import path from "node:path";
import {
	announcementConfig,
	backgroundWallpaper,
	commentConfig,
	galleryConfig,
	musicPlayerConfig,
	navBarConfig,
	profileConfig,
	siteConfig,
} from "@/config";
import { friendsConfig } from "@/config/friendsConfig";
import githubCardData from "@/constants/github-card-data.json";
import type {
	SiteActivityEntry,
	SiteFullShellData,
	SiteHomeData,
	SiteIconName,
	SiteNavItem,
	SitePostSummary,
	SiteProject,
	SiteShellData,
} from "@/themes/contracts";
import type { NavBarLink } from "@/types/config";
import {
	getCategoryList,
	getSortedPosts,
	getSortedProjects,
	getTagList,
} from "@/utils/content-utils";
import { formatDateToYYYYMMDD } from "@/utils/date-utils";
import {
	dynamicPlainText,
	dynamicSlug,
	sortDynamics,
} from "@/utils/dynamic-utils";
import { encodeMailto } from "@/utils/email-utils";
import { formatCount, parseGithubRepoFromUrl } from "@/utils/github-card-utils";
import { getRandomPostCardCovers } from "@/utils/image-utils";
import { resolveNavMenuLinks } from "@/utils/nav-menu-utils";
import {
	getProjectStatusMeta,
	resolveProjectImage,
} from "@/utils/projects-utils";
import { collectSiteInfoData } from "@/utils/site-info-utils";
import { ensureLocalThumbnail } from "@/utils/thumb-utils";
import { getPostUrlBySlug, removeFileExtension, url } from "@/utils/url-utils";

export interface SiteShellDataSliceOptions {
	/** 是否附带左栏热力日历活动映射（工作区/单栏/右栏布局页可按需关闭瘦身） */
	includeActivityMap?: boolean;
	/** 是否附带右栏动态与相册预览（工作区/单栏/左栏布局页可按需关闭瘦身） */
	includeRightRailData?: boolean;
	/** 是否附带项目列表元数据供全局搜索优先检索 */
	includeProjects?: boolean;
}

function mapNavIcon(
	rawIcon?: string,
	rawUrl?: string,
): SiteIconName | undefined {
	const icon = (rawIcon || "").toLowerCase();
	const routePath = (rawUrl || "").toLowerCase();
	if (routePath === "/chat/" || routePath === "/chat") return "tea";
	if (icon.includes("home")) return "home";
	if (icon.includes("rocket")) return "rocket";
	if (icon.includes("article")) return "article";
	if (icon.includes("group")) return "group";
	if (icon.includes("person")) return "user";
	if (icon.includes("info")) return "info";
	if (icon.includes("archive")) return "archive";
	if (icon.includes("folder")) return "folder";
	if (icon.includes("tag")) return "tag";
	if (icon.includes("layers")) return "layers";
	if (icon.includes("rss")) return "rss";
	if (icon.includes("atom")) return "atom";
	if (icon.includes("link")) return "link";
	if (icon.includes("moment")) return "aperture";
	if (icon.includes("chat")) return "comment";
	if (icon.includes("train")) return "train";
	if (icon.includes("cyclone")) return "cyclone";
	if (icon.includes("forum")) return "chat";
	if (icon.includes("photo")) return "camera";
	if (icon.includes("insights")) return "timeline";
	if (icon.includes("devices")) return "devices";
	if (icon.includes("bookmark")) return "bookmark";
	if (icon.includes("bilibili")) return "bilibili";
	if (icon.includes("movie")) return "film";
	if (icon.includes("reader") || icon.includes("book")) return "book";
	if (icon.includes("steam")) return "gamepad";
	if (icon.includes("favorite")) return "heart";
	if (icon.includes("history")) return "feather";
	if (icon.includes("leaderboard")) return "chart";
	if (icon.includes("github")) return "github";
	return undefined;
}

function mapNavLinks(links: NavBarLink[]): SiteNavItem[] {
	return links.map((link) => {
		const resolvedUrl =
			link.url === "#"
				? "#"
				: link.external || /^https?:\/\//.test(link.url)
					? link.url
					: url(link.url);

		const children = link.children
			?.map((child) => {
				if (typeof child === "number") return null;
				const childUrl =
					child.external || /^https?:\/\//.test(child.url)
						? child.url
						: url(child.url);
				return {
					name: child.name,
					url: childUrl,
					icon: mapNavIcon(child.icon, child.url),
					external: Boolean(child.external),
				};
			})
			.filter((c): c is NonNullable<typeof c> => c !== null);

		return {
			name: link.name,
			url: resolvedUrl,
			icon: mapNavIcon(link.icon, link.url),
			external: Boolean(link.external),
			children: children && children.length > 0 ? children : undefined,
		};
	});
}

function countPostWords(body: string | undefined): number {
	if (!body) return 0;
	const clean = body
		.replace(/```[\s\S]*?```/g, "")
		.replace(/`[^`]*`/g, "")
		.replace(/\s+/g, " ")
		.trim();
	const cn = clean.match(/[\u4e00-\u9fa5]/g) || [];
	const en = clean.match(/[a-zA-Z]/g) || [];
	return cn.length + en.length;
}

function addActivity(
	map: Record<string, SiteActivityEntry>,
	date: Date,
	title: string,
) {
	if (!date || Number.isNaN(date.getTime()) || date.getFullYear() <= 1970) {
		return;
	}
	const key = formatDateToYYYYMMDD(date);
	if (!map[key]) {
		map[key] = { date: key, count: 0, titles: [] };
	}
	map[key].count += 1;
	if (title && map[key].titles.length < 4) {
		map[key].titles.push(title);
	}
}

async function computeSharedSiteBase(options: {
	includeActivityMap: boolean;
	includeRightRailData: boolean;
	includeProjects: boolean;
}): Promise<{
	base: SiteShellData;
	allPosts: Awaited<ReturnType<typeof getSortedPosts>>;
}> {
	const [allPosts, allProjects, allDynamics] = await Promise.all([
		getSortedPosts(),
		getSortedProjects(),
		getCollection("dynamic"),
	]);

	const sortedDynamics = sortDynamics([...allDynamics]);
	const activityMap: Record<string, SiteActivityEntry> = {};

	let totalWords = 0;
	let latestDate: Date | null = null;

	for (const entry of allPosts) {
		totalWords += countPostWords(entry.body);
		const pub = new Date(entry.data.published);
		const actDate =
			entry.data.updated && entry.data.updated > pub
				? new Date(entry.data.updated)
				: pub;
		if (actDate.getFullYear() > 1970 && (!latestDate || actDate > latestDate)) {
			latestDate = actDate;
		}
		if (options.includeActivityMap) {
			addActivity(activityMap, pub, entry.data.title);
		}
	}

	const cachedGithubMap = githubCardData as Record<string, { stars?: number }>;

	const projects: SiteProject[] = options.includeProjects
		? await Promise.all(
				allProjects.map(async (entry) => {
					const slug = removeFileExtension(entry.id);
					let image = "";
					if (entry.data.image) {
						const rawImg = entry.data.image;
						if (
							/^(?:https?:)?\/\//i.test(rawImg) ||
							rawImg.startsWith("data:")
						) {
							image = rawImg;
						} else if (rawImg.startsWith("/")) {
							const thumb = await ensureLocalThumbnail(rawImg, {
								prefix: "project",
								width: 880,
								height: 495,
								quality: 86,
							});
							image = url(thumb);
						} else if (entry.filePath) {
							const absImg = path.resolve(
								path.dirname(path.resolve(process.cwd(), entry.filePath)),
								rawImg,
							);
							const thumb = await ensureLocalThumbnail(
								rawImg,
								{ prefix: "project", width: 880, height: 495, quality: 86 },
								absImg,
							);
							image = thumb.startsWith("/")
								? url(thumb)
								: await resolveProjectImage(rawImg, entry.filePath);
						} else {
							image = await resolveProjectImage(rawImg, entry.filePath);
						}
					}
					const statusMeta = entry.data.status
						? getProjectStatusMeta(entry.data.status)
						: null;

					const resolvedLinks = (entry.data.link || []).map((l) => {
						const repo = l.disabled ? null : parseGithubRepoFromUrl(l.value);
						const cached = repo ? cachedGithubMap[repo.toLowerCase()] : null;
						const buildStars =
							typeof cached?.stars === "number" ? cached.stars : undefined;
						const starsText =
							typeof buildStars === "number" ? formatCount(buildStars) : "—";
						const lowerIcon = (l.icon || "").toLowerCase();
						const lowerVal = (l.value || "").toLowerCase();
						const isBilibili =
							lowerIcon.includes("bilibili") ||
							lowerVal.includes("bilibili.com");
						const isYoutube =
							lowerIcon.includes("youtube") ||
							lowerVal.includes("youtube.com") ||
							lowerVal.includes("youtu.be");
						const isVideo =
							isBilibili ||
							isYoutube ||
							lowerIcon.includes("video") ||
							lowerIcon.includes("play") ||
							l.label.includes("视频");
						const kind = repo
							? ("github" as const)
							: isVideo
								? ("video" as const)
								: ("site" as const);
						const icon = repo
							? ("github" as const)
							: isBilibili
								? ("bilibili" as const)
								: isYoutube
									? ("youtube" as const)
									: isVideo
										? ("film" as const)
										: ("external" as const);
						return {
							label: l.label,
							url: l.value,
							kind,
							icon,
							githubRepo: repo || undefined,
							buildStars,
							starsText: repo ? starsText : undefined,
							disabled: Boolean(l.disabled),
						};
					});

					const githubLink = resolvedLinks.find(
						(l) => !l.disabled && l.kind === "github",
					);
					const siteLink = resolvedLinks.find(
						(l) => !l.disabled && l.kind === "site",
					);

					return {
						id: slug,
						title: entry.data.title,
						description: entry.data.description || "",
						image,
						status: entry.data.status || "",
						statusLabel: statusMeta?.label || "进行中",
						published: entry.data.published
							? formatDateToYYYYMMDD(new Date(entry.data.published))
							: undefined,
						tags: entry.data.tags || [],
						url: url(`/projects/${slug}/`),
						githubUrl: githubLink?.url,
						githubRepo: githubLink?.githubRepo,
						buildStars: githubLink?.buildStars,
						starsText: githubLink?.starsText,
						siteUrl: siteLink?.url,
						links: resolvedLinks,
					};
				}),
			)
		: [];

	for (const dyn of sortedDynamics) {
		const pub = new Date(dyn.data.published);
		if (pub.getFullYear() > 1970 && (!latestDate || pub > latestDate)) {
			latestDate = pub;
		}
		if (options.includeActivityMap) {
			const text = dynamicPlainText(dyn);
			addActivity(activityMap, pub, text.slice(0, 24) || "一条新动态");
		}
	}

	const dynamics = options.includeRightRailData
		? sortedDynamics.slice(0, 3).map((entry) => {
				const slug = dynamicSlug(entry.id);
				const pub = new Date(entry.data.published);
				return {
					id: slug,
					text: dynamicPlainText(entry) || "分享了一张照片",
					published: formatDateToYYYYMMDD(pub),
					publishedTs: pub.getTime(),
					location: entry.data.location?.trim() || "",
					pinned: Boolean(entry.data.pinned),
					hasImages: /!\[[^\]]*\]\([^)]+\)/.test(entry.body || ""),
					url: url(`/dynamic/#dynamic-${slug}`),
				};
			})
		: [];

	const enabledFriends = friendsConfig.filter(
		(f) => f.enabled !== false && !f.siteurl.includes("lengxiqwq.com"),
	);
	const friends = options.includeRightRailData
		? enabledFriends.map((f) => ({
				title: f.title,
				desc: f.desc || "",
				siteurl: f.siteurl,
				imgurl: f.imgurl || "",
			}))
		: [];

	const defaultAvatarPath =
		profileConfig.avatar || "/assets/images/avatar.webp";
	const defaultAvatarUrl = /^https?:\/\//.test(defaultAvatarPath)
		? defaultAvatarPath
		: url(defaultAvatarPath);

	const albums = options.includeRightRailData
		? await Promise.all(
				(galleryConfig.albums || []).slice(0, 3).map(async (a) => {
					const rawCover = a.cover || "";
					const optimizedCover = rawCover
						? await ensureLocalThumbnail(rawCover, {
								prefix: "album",
								width: 240,
								height: 240,
								quality: 86,
							})
						: "";
					return {
						id: a.id,
						name: a.name,
						location: a.location || "",
						date: a.date || "",
						cover: optimizedCover
							? /^https?:\/\//.test(optimizedCover)
								? optimizedCover
								: url(optimizedCover)
							: "",
						url: url(`/gallery/${a.id}/`),
					};
				}),
			)
		: [];

	const playlist = (musicPlayerConfig.local?.playlist || []).map((song) => ({
		name: song.name,
		artist: song.artist,
		url: /^https?:\/\//.test(song.url) ? song.url : url(song.url),
		cover: song.cover
			? /^https?:\/\//.test(song.cover)
				? song.cover
				: url(song.cover)
			: defaultAvatarUrl,
		lrc: song.lrc
			? /^https?:\/\//.test(song.lrc)
				? song.lrc
				: url(song.lrc)
			: undefined,
	}));

	const rawSubtitles = backgroundWallpaper.common?.homeText?.subtitle;
	const subtitles = Array.isArray(rawSubtitles)
		? rawSubtitles.map((s) => s.replace(/\s*✨\s*$/, "").trim()).filter(Boolean)
		: typeof rawSubtitles === "string" && rawSubtitles.trim()
			? [rawSubtitles.trim()]
			: [
					"Hi，很高兴遇见你！",
					"在技术与游戏之间反复横跳 (´• ω •`)",
					"暂时放弃游戏主线任务，狂刷技术副本中...",
					"Live Photo Box & Playlist Out 开发者",
					"梦想是打造自由度拉满的开放世界游戏",
				];

	const siteSwitcher = (navBarConfig.siteSwitcher?.items || []).map((item) => ({
		title: item.title,
		url: item.url.startsWith("http") ? item.url : url(item.url),
		key: item.key,
		external: item.external,
		disabled: item.disabled,
		disabledLabel: item.disabledLabel,
	}));

	const logoValue = siteConfig.navbar.logo?.value || defaultAvatarPath;
	const siteLogo = /^https?:\/\//.test(logoValue) ? logoValue : url(logoValue);

	return {
		allPosts,
		base: {
			siteTitle: siteConfig.title,
			siteLogo,
			siteDescription: siteConfig.description || "",
			subtitles,
			navLinks: mapNavLinks(resolveNavMenuLinks()),
			siteSwitcher,
			profile: {
				avatar: defaultAvatarUrl,
				name: profileConfig.name,
				bio: profileConfig.bio || "",
				intro:
					"一个大学牲的折腾记录站，喜欢做桌面与 Web 小工具，偶尔记点碎碎念。",
				links: (profileConfig.links || []).map((l) => {
					const isMailto = l.url.startsWith("mailto:");
					const isQQ =
						l.name.toLowerCase() === "qq" ||
						l.url.startsWith("tencent:") ||
						l.url.startsWith("mqqapi:") ||
						l.url.includes("qm.qq.com");
					const isQmUrl = l.url.includes("qm.qq.com");
					const qqNumber = isQQ
						? l.copyText ||
							l.url.match(/uin=(\d+)/)?.[1] ||
							(l.url.match(/^\d+$/) ? l.url : "")
						: "";
					return {
						name: l.name,
						icon: l.icon,
						url: isMailto ? "#" : l.url,
						copyText: l.copyText,
						isMailto,
						encodedEmail: isMailto ? encodeMailto(l.url) : undefined,
						isQQ,
						isQmUrl,
						qqNumber: qqNumber || undefined,
					};
				}),
			},
			announcement: {
				content: announcementConfig.content,
				closable: announcementConfig.closable ?? true,
				link: announcementConfig.link
					? {
							enable: Boolean(announcementConfig.link.enable),
							text: announcementConfig.link.text,
							url: announcementConfig.link.external
								? announcementConfig.link.url
								: url(announcementConfig.link.url),
							external: announcementConfig.link.external,
						}
					: undefined,
			},
			playlist,
			projects: options.includeProjects ? projects : undefined,
			dynamics,
			friends,
			albums,
			stats: {
				postCount: allPosts.length,
				projectCount: allProjects.length,
				dynamicCount: sortedDynamics.length,
				friendCount: enabledFriends.length,
				totalWords,
				siteStartDate: siteConfig.siteStartDate || "2026-09-19",
				lastUpdated: latestDate
					? formatDateToYYYYMMDD(latestDate)
					: siteConfig.siteStartDate || "2026-09-19",
			},
			siteInfo: options.includeRightRailData
				? collectSiteInfoData()
				: undefined,
			activityMap,
			commentConfig,
		},
	};
}

async function computeFullSiteShellData(): Promise<SiteFullShellData> {
	const [{ base, allPosts }, categories, tags] = await Promise.all([
		computeSharedSiteBase({
			includeActivityMap: true,
			includeRightRailData: true,
			includeProjects: true,
		}),
		getCategoryList(),
		getTagList(),
	]);

	const posts: SitePostSummary[] = await Promise.all(
		allPosts.map(async (entry) => {
			const { remarkPluginFrontmatter } = await render(entry);
			const words =
				typeof remarkPluginFrontmatter.words === "number" &&
				remarkPluginFrontmatter.words > 0
					? remarkPluginFrontmatter.words
					: countPostWords(entry.body);
			const minutes =
				typeof remarkPluginFrontmatter.minutes === "number" &&
				remarkPluginFrontmatter.minutes > 0
					? remarkPluginFrontmatter.minutes
					: Math.max(1, Math.round(words / 380));

			const pub = new Date(entry.data.published);
			const covers = getRandomPostCardCovers(entry.data.image, entry.id);
			const rawCover = covers[0] ?? "";
			const optimizedCover = rawCover
				? await ensureLocalThumbnail(rawCover, {
						prefix: "post",
						width: 720,
						height: 450,
						quality: 84,
					})
				: "";
			const resolvedCover = optimizedCover
				? /^https?:\/\//.test(optimizedCover)
					? optimizedCover
					: url(optimizedCover)
				: "";

			return {
				id: entry.id,
				title: entry.data.title,
				description:
					entry.data.description || remarkPluginFrontmatter.excerpt || "",
				url: getPostUrlBySlug(entry.id),
				published: formatDateToYYYYMMDD(pub),
				publishedTs: pub.getTime(),
				category: (entry.data.category || "").trim(),
				tags: entry.data.tags || [],
				image: resolvedCover,
				pinned: Boolean(entry.data.pinned),
				words,
				minutes,
				password: Boolean(entry.data.password),
			};
		}),
	);

	return {
		...base,
		subtitles: base.subtitles ?? [],
		projects: base.projects ?? [],
		categories: categories.map((c) => ({
			name: c.name,
			count: c.count,
			url: c.url,
		})),
		tags: tags.map((t) => ({ name: t.name, count: t.count })),
		posts,
	};
}

let prodFullShellPromise: Promise<SiteFullShellData> | null = null;
let prodSubpageShellPromise: Promise<SiteShellData> | null = null;

/** 中立全站外壳完整数据构建器（与任何视觉家族解耦，生产 SSG 自动进程内复用缓存） */
export async function buildSiteShellData(): Promise<SiteFullShellData> {
	if (import.meta.env.DEV) {
		return computeFullSiteShellData();
	}
	if (!prodFullShellPromise) {
		prodFullShellPromise = computeFullSiteShellData().catch((err) => {
			prodFullShellPromise = null;
			throw err;
		});
	}
	return prodFullShellPromise;
}

/**
 * 中立子页面与工作区外壳数据构建器（按路由布局需求精确切片）：
 * - `/chat/`（`workspace`）与 `/404/`（`single`）跳过 `activityMap` / `dynamics` / `albums` / `friends` 构建与缩略图生成；
 * - 常规博客子页保留静态首帧注入，避免重复 `render()` 全部首页文章；
 * - 跨 Swup 切往含侧栏的博客页时，由 `shellDataStore.ensureShellDataLoaded()` 单次补齐 `/api/theme-shell.json`。
 */
export async function buildSiteSubpageShellData(
	options: SiteShellDataSliceOptions = {},
): Promise<SiteShellData> {
	const {
		includeActivityMap = true,
		includeRightRailData = true,
		includeProjects = true,
	} = options;

	let base: SiteShellData;
	if (import.meta.env.DEV) {
		const computed = await computeSharedSiteBase({
			includeActivityMap,
			includeRightRailData,
			includeProjects,
		});
		base = computed.base;
	} else {
		if (!prodSubpageShellPromise) {
			prodSubpageShellPromise = computeSharedSiteBase({
				includeActivityMap: true,
				includeRightRailData: true,
				includeProjects: true,
			})
				.then((res) => res.base)
				.catch((err) => {
					prodSubpageShellPromise = null;
					throw err;
				});
		}
		base = await prodSubpageShellPromise;
	}

	return {
		siteTitle: base.siteTitle,
		siteLogo: base.siteLogo,
		siteDescription: base.siteDescription,
		subtitles: base.subtitles,
		navLinks: base.navLinks,
		siteSwitcher: base.siteSwitcher,
		profile: base.profile,
		announcement: base.announcement,
		playlist: base.playlist,
		projects: includeProjects ? base.projects : undefined,
		dynamics: includeRightRailData ? base.dynamics : [],
		friends: includeRightRailData ? base.friends : [],
		albums: includeRightRailData ? base.albums : [],
		stats: base.stats,
		siteInfo: includeRightRailData ? base.siteInfo : undefined,
		activityMap: includeActivityMap ? base.activityMap : {},
		commentConfig: base.commentConfig,
	};
}

/** 中立首页数据构建器（供 `[...page].astro` 与任意自定义首页家族共用） */
export async function buildSiteHomeData(
	initialPage = 1,
): Promise<SiteHomeData> {
	const shellData = await buildSiteShellData();
	return {
		...shellData,
		initialPage,
	};
}
