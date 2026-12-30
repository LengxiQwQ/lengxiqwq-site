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
import { ensureLocalThumbnail } from "@/utils/thumb-utils";
import { getPostUrlBySlug, removeFileExtension, url } from "@/utils/url-utils";
import type {
	MacaronActivityEntry,
	MacaronBaseShellData,
	MacaronIconName,
	MacaronNavItem,
	MacaronPost,
	MacaronProject,
	MacaronShellData,
} from "./types";

function mapNavIcon(
	rawIcon?: string,
	rawUrl?: string,
): MacaronIconName | undefined {
	const icon = (rawIcon || "").toLowerCase();
	const path = (rawUrl || "").toLowerCase();
	if (path === "/chat/" || path === "/chat") return "tea";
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

function mapNavLinks(links: NavBarLink[]): MacaronNavItem[] {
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
	map: Record<string, MacaronActivityEntry>,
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

async function computeMacaronShellData(): Promise<MacaronShellData> {
	const [allPosts, allProjects, allDynamics, categories, tags] =
		await Promise.all([
			getSortedPosts(),
			getSortedProjects(),
			getCollection("dynamic"),
			getCategoryList(),
			getTagList(),
		]);

	const sortedDynamics = sortDynamics([...allDynamics]);
	const activityMap: Record<string, MacaronActivityEntry> = {};

	let totalWords = 0;
	let latestDate: Date | null = null;

	const posts: MacaronPost[] = await Promise.all(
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

			totalWords += countPostWords(entry.body);

			const pub = new Date(entry.data.published);
			const actDate =
				entry.data.updated && entry.data.updated > pub
					? new Date(entry.data.updated)
					: pub;
			if (
				actDate.getFullYear() > 1970 &&
				(!latestDate || actDate > latestDate)
			) {
				latestDate = actDate;
			}
			addActivity(activityMap, pub, entry.data.title);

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

	const cachedGithubMap = githubCardData as Record<string, { stars?: number }>;

	const projects: MacaronProject[] = await Promise.all(
		allProjects.map(async (entry) => {
			const slug = removeFileExtension(entry.id);
			let image = "";
			if (entry.data.image) {
				const rawImg = entry.data.image;
				if (/^(?:https?:)?\/\//i.test(rawImg) || rawImg.startsWith("data:")) {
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
					lowerIcon.includes("bilibili") || lowerVal.includes("bilibili.com");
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
	);

	for (const dyn of sortedDynamics) {
		const pub = new Date(dyn.data.published);
		if (pub.getFullYear() > 1970 && (!latestDate || pub > latestDate)) {
			latestDate = pub;
		}
		const text = dynamicPlainText(dyn);
		addActivity(activityMap, pub, text.slice(0, 24) || "一条新动态");
	}

	const dynamics = sortedDynamics.slice(0, 3).map((entry) => {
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
	});

	// 友邻列表（排除自身，透传全部已启用友邻供右侧橱窗随机抽取）
	const enabledFriends = friendsConfig.filter(
		(f) => f.enabled !== false && !f.siteurl.includes("lengxiqwq.com"),
	);
	const friends = enabledFriends.map((f) => ({
		title: f.title,
		desc: f.desc || "",
		siteurl: f.siteurl,
		imgurl: f.imgurl || "",
	}));

	const defaultAvatarPath =
		profileConfig.avatar || "/assets/images/avatar.webp";
	const defaultAvatarUrl = /^https?:\/\//.test(defaultAvatarPath)
		? defaultAvatarPath
		: url(defaultAvatarPath);

	const albums = await Promise.all(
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
	);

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
		categories: categories.map((c) => ({
			name: c.name,
			count: c.count,
			url: c.url,
		})),
		tags: tags.map((t) => ({ name: t.name, count: t.count })),
		projects,
		posts,
		dynamics,
		friends,
		albums,
		stats: {
			postCount: posts.length,
			projectCount: projects.length,
			dynamicCount: sortedDynamics.length,
			friendCount: enabledFriends.length,
			totalWords,
			siteStartDate: siteConfig.siteStartDate || "2026-09-19",
			lastUpdated: latestDate
				? formatDateToYYYYMMDD(latestDate)
				: siteConfig.siteStartDate || "2026-09-19",
		},
		activityMap,
		commentConfig,
	};
}

/**
 * 生产构建（SSG）进程内复用缓存：
 * 避免生成几十个分页/子页面时反复全量 render() Markdown 与重算统计；
 * dev 模式下跳过缓存，保证文章、动态与配置改动刷新即时生效。
 */
let prodShellDataPromise: Promise<MacaronShellData> | null = null;

export async function buildMacaronShellData(): Promise<MacaronShellData> {
	if (import.meta.env.DEV) {
		return computeMacaronShellData();
	}
	if (!prodShellDataPromise) {
		prodShellDataPromise = computeMacaronShellData().catch((err) => {
			prodShellDataPromise = null;
			throw err;
		});
	}
	return prodShellDataPromise;
}

export interface SubpageShellDataOptions {
	/** 是否附带左栏热力日历活动映射（当子页采用 two-col-right 或 single 布局时可设为 false 进一步瘦身） */
	includeActivityMap?: boolean;
	/** 是否附带右栏动态与相册预览（当子页采用 two-col-left 或 single 布局时可设为 false 进一步瘦身） */
	includeRightRailData?: boolean;
	/** 是否附带项目元数据供搜索弹窗优先检索（项目数通常很少，默认保留） */
	includeProjects?: boolean;
}

/**
 * 轻量子页面手账外壳数据构建器（推荐所有非首页子页面优先使用）：
 * - 复用 `buildMacaronShellData()` 的生产构建进程内缓存（零重复解析 Markdown）；
 * - 剔除全量 `posts` / `categories` / `tags` / `subtitles`，避免数十上百个文章详情页的静态 HTML 体积膨胀；
 * - 用户在子页面打开搜索弹窗时，由 `MacaronSearchModal` 自动懒拉取 `/api/allPostMeta.json` 并缓存。
 */
export async function buildMacaronSubpageShellData(
	options: SubpageShellDataOptions = {},
): Promise<MacaronBaseShellData> {
	const {
		includeActivityMap = true,
		includeRightRailData = true,
		includeProjects = true,
	} = options;
	const full = await buildMacaronShellData();
	return {
		siteTitle: full.siteTitle,
		siteLogo: full.siteLogo,
		siteDescription: full.siteDescription,
		subtitles: full.subtitles,
		navLinks: full.navLinks,
		siteSwitcher: full.siteSwitcher,
		profile: full.profile,
		announcement: full.announcement,
		playlist: full.playlist,
		projects: includeProjects ? full.projects : undefined,
		dynamics: includeRightRailData ? full.dynamics : [],
		friends: full.friends,
		albums: includeRightRailData ? full.albums : [],
		stats: full.stats,
		activityMap: includeActivityMap ? full.activityMap : {},
		commentConfig: full.commentConfig,
	};
}
