import type {
	ChatActiveThreadItem,
	ChatMentionCandidate,
	ChatMentionEntity,
	ChatMessageRecord,
	ChatOnlineMember,
	ChatReplyRef,
	ChatSessionUser,
	ImageAttachment,
	RoomMusicState,
} from "./chatTypes";
import type { MusicAudience } from "./services/wsClient";

export function isChatMockMode(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return new URLSearchParams(window.location.search).get("mock") === "1";
	} catch {
		return false;
	}
}

export const MOCK_CURRENT_USER: ChatSessionUser = {
	userKey: "mock-lengxi",
	authType: "waline",
	name: "冷汐 · 预览模式",
	avatar: "/assets/decor/atelier-v01/brand-logo.webp",
	url: "https://lengxiqwq.com",
	badge: "站长",
	badgeType: "host",
	customBadges: [{ text: "手账铺主", color: "gold" }],
	isAdmin: false,
	status: "正在调试全站主题与点歌台",
	bio: "本地预览模式（纯内存交互，不会请求线上聊天室或点歌台接口）",
	location: "燕麦茶室",
};

const NOW_BASE = Date.now();
const MIN = 60_000;

export const MOCK_ONLINE_MEMBERS: ChatOnlineMember[] = [
	{
		...MOCK_CURRENT_USER,
		roomId: "chat",
		status: "听歌中",
		connectedAt: NOW_BASE - 48 * MIN,
		isFocused: true,
		presenceMode: "local",
		device: "Desktop",
	},
	{
		userKey: "mock-chino",
		authType: "waline",
		name: "智乃",
		avatar: "/assets/decor/footer/chino.webp",
		url: "https://lengxiqwq.com/friends/",
		badge: "咖啡师",
		badgeType: "accent",
		customBadges: [{ text: "Rabbit House", color: "site" }],
		isAdmin: false,
		roomId: "chat",
		status: "手冲蓝山中",
		bio: "安静看书、磨豆子、听轻音乐",
		connectedAt: NOW_BASE - 36 * MIN,
		isFocused: true,
		presenceMode: "local",
		device: "Desktop",
	},
	{
		userKey: "mock-bocchi",
		authType: "waline",
		name: "后藤一里",
		avatar: "/assets/decor/footer/bocchi.webp",
		url: "https://lengxiqwq.com/about/",
		badge: "吉他手",
		badgeType: "tag",
		customBadges: [{ text: "结束乐队", color: "gray" }],
		isAdmin: false,
		roomId: "chat",
		status: "躲在纸箱里练琴",
		bio: "正在练习新的吉他 solo 段落",
		connectedAt: NOW_BASE - 29 * MIN,
		isFocused: true,
		presenceMode: "local",
		device: "Desktop",
	},
	{
		userKey: "matrix:@nijika:rain-tea.example",
		authType: "guest",
		name: "伊地知虹夏",
		avatar: "/assets/decor/footer/nijika.webp",
		url: "https://lengxiqwq.com/friends/",
		site: "听雨茶室",
		siteUrl: "https://lengxiqwq.com/friends/",
		matrixSender: "@nijika:rain-tea.example",
		badge: "鼓手",
		badgeType: "accent",
		isAdmin: false,
		roomId: "interconnect",
		status: "元气满满",
		bio: "STARRY 演出排班表负责人",
		connectedAt: NOW_BASE - 22 * MIN,
		isFocused: true,
		presenceMode: "matrix",
		device: "Matrix",
	},
	{
		userKey: "matrix:@ryo:detached.example",
		authType: "guest",
		name: "山田凉",
		avatar: "/assets/decor/footer/ryo.webp",
		url: "https://lengxiqwq.com/friends/",
		site: "Detached",
		siteUrl: "https://lengxiqwq.com/friends/",
		matrixSender: "@ryo:detached.example",
		badge: "贝斯手",
		badgeType: "tag",
		isAdmin: false,
		roomId: "interconnect",
		status: "发呆中",
		bio: "在旧唱片店淘黑胶",
		connectedAt: NOW_BASE - 17 * MIN,
		isFocused: false,
		presenceMode: "matrix",
		device: "Matrix",
	},
];

export const MOCK_MENTION_DIRECTORY: ChatMentionCandidate[] =
	MOCK_ONLINE_MEMBERS.map((member) => ({
		userKey: member.userKey,
		authType: member.authType,
		name: member.name,
		avatar: member.avatar,
		url: member.url,
		badge: member.badge,
		badgeType: member.badgeType,
		customBadges: member.customBadges,
		isAdmin: member.isAdmin,
		online: true,
		connectedAt: member.connectedAt,
		isFocused: member.isFocused,
		presenceMode: member.presenceMode,
		site: member.site,
		siteUrl: member.siteUrl,
		status: member.status,
		bio: member.bio,
		lastSeenAt: NOW_BASE - 2 * MIN,
		matrixSender: member.matrixSender,
	}));

function buildChatRoomMessages(): ChatMessageRecord[] {
	const t = Date.now();
	return [
		{
			id: 1001,
			msgUid: "mock-chat-pin-1",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			content:
				"欢迎来到 **燕麦手账茶室（本地预览模式）**！右上角可以直接切换全站 5 套主题皮肤，也可以在下方尝试发消息或点击表情回应，所有操作仅保存在当前浏览器内存，不会触碰线上服务器。",
			attachments: [],
			createdAt: t - 34 * MIN,
			isPinned: true,
			reactions: {
				"🍵": ["mock-chino", "mock-bocchi", "mock-lengxi"],
				"❤️": ["mock-chino", "matrix:@nijika:rain-tea.example"],
			},
		},
		{
			id: 1002,
			msgUid: "mock-chat-2",
			kind: "user",
			msgType: "text",
			userKey: "mock-chino",
			name: "智乃",
			avatar: "/assets/decor/footer/chino.webp",
			url: "https://lengxiqwq.com/friends/",
			badge: "咖啡师",
			badgeType: "accent",
			customBadges: [{ text: "Rabbit House", color: "site" }],
			isAdmin: false,
			content: "刚冲好一壶浅烘耶加雪菲，配燕麦点阵手账纸的暖光底色刚刚好。",
			attachments: [],
			createdAt: t - 26 * MIN,
			reactions: {
				"👍": ["mock-lengxi", "mock-bocchi"],
			},
		},
		{
			id: 1003,
			msgUid: "mock-chat-3",
			kind: "user",
			msgType: "text",
			userKey: "mock-chino",
			name: "智乃",
			avatar: "/assets/decor/footer/chino.webp",
			url: "https://lengxiqwq.com/friends/",
			badge: "咖啡师",
			badgeType: "accent",
			customBadges: [{ text: "Rabbit House", color: "site" }],
			isAdmin: false,
			content:
				"顺便往右边点歌台放了一首午后 Lo-Fi，切到暗色台灯模式看气泡对比度也很柔和。",
			attachments: [],
			createdAt: t - 25 * MIN - 20_000,
			threadSummary: {
				count: 3,
				latestReply: {
					msgUid: "mock-chat-3-reply-3",
					userKey: "mock-bocchi",
					name: "后藤一里",
					avatar: "/assets/decor/footer/bocchi.webp",
					content: "这首副歌部分的吉他泛音太治愈了，单曲循环中！",
					createdAt: t - 18 * MIN,
				},
				participants: [
					{
						userKey: "mock-lengxi",
						name: MOCK_CURRENT_USER.name,
						avatar: MOCK_CURRENT_USER.avatar,
					},
					{
						userKey: "mock-bocchi",
						name: "后藤一里",
						avatar: "/assets/decor/footer/bocchi.webp",
					},
				],
			},
		},
		{
			id: 1004,
			msgUid: "mock-chat-4",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			content:
				"这轮把全站皮肤变量和聊天室 `--skin-*` 令牌做了双向桥接，换肤时完全不刷新页面也不打断音乐播放：",
			attachments: [],
			createdAt: t - 21 * MIN,
		},
		{
			id: 1005,
			msgUid: "mock-chat-5",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			content: [
				"核心只用声明 `data-theme-skin` 语义令牌即可热切换：",
				"```css",
				':root[data-chat-page][data-theme-skin="zakka-paper"] {',
				"  --skin-canvas: #f6efe4;",
				"  --skin-bubble: #fffdf8;",
				"  --skin-bubble-self: #fdebf0;",
				"}",
				"```",
				"- 亮色是燕麦点阵手账纸 + 草莓奶昔气泡",
				"- 暗色自动切到深夜暖光台灯莓果紫灰",
			].join("\n"),
			attachments: [],
			createdAt: t - 20 * MIN - 15_000,
			reactions: {
				"🎉": ["mock-chino", "mock-bocchi", "mock-lengxi"],
				"👀": ["matrix:@ryo:detached.example"],
			},
		},
		{
			id: 1006,
			msgUid: "mock-chat-6",
			kind: "user",
			msgType: "text",
			userKey: "mock-bocchi",
			name: "后藤一里",
			avatar: "/assets/decor/footer/bocchi.webp",
			url: "https://lengxiqwq.com/about/",
			badge: "吉他手",
			badgeType: "tag",
			customBadges: [{ text: "结束乐队", color: "gray" }],
			isAdmin: false,
			replyTo: {
				msgUid: "mock-chat-5",
				userKey: MOCK_CURRENT_USER.userKey,
				name: MOCK_CURRENT_USER.name,
				content: "核心只用声明 `data-theme-skin` 语义令牌即可热切换……",
			},
			content:
				"@冷汐 · 预览模式 刚才在 390px 手机端试了下，顶栏按钮没有挤在一起，气泡圆角和行距读起来特别舒服！",
			attachments: [],
			mentionKeys: [MOCK_CURRENT_USER.userKey],
			mentionEntities: [
				{
					offset: 0,
					length: 10,
					userKey: MOCK_CURRENT_USER.userKey,
				},
			],
			createdAt: t - 14 * MIN,
			reactions: {
				"❤️": ["mock-lengxi", "mock-chino"],
			},
		},
		{
			id: 1007,
			msgUid: "mock-chat-7",
			kind: "user",
			msgType: "text",
			userKey: "mock-bocchi",
			name: "后藤一里",
			avatar: "/assets/decor/footer/bocchi.webp",
			url: "https://lengxiqwq.com/about/",
			badge: "吉他手",
			badgeType: "tag",
			customBadges: [{ text: "结束乐队", color: "gray" }],
			isAdmin: false,
			content: "",
			attachments: [
				{
					type: "image",
					url: "/assets/stickers/bmoji/bmoji_give_love.png",
					name: "比心",
					width: 128,
					height: 128,
					isSticker: true,
				},
			],
			createdAt: t - 13 * MIN - 30_000,
			reactions: {
				"👍": ["mock-lengxi"],
			},
		},
		{
			id: 1008,
			msgUid: "mock-chat-8",
			kind: "user",
			msgType: "text",
			userKey: "mock-chino",
			name: "智乃",
			avatar: "/assets/decor/footer/chino.webp",
			url: "https://lengxiqwq.com/friends/",
			badge: "咖啡师",
			badgeType: "accent",
			customBadges: [{ text: "Rabbit House", color: "site" }],
			isAdmin: false,
			content:
				"等会儿可以点右上角的皮肤切换器，把马卡龙手账、草莓蕾丝糖纸、海盐汽水玻璃珠和霓虹磁带音像店都轮流体验一遍。",
			attachments: [],
			createdAt: t - 7 * MIN,
		},
		{
			id: 1009,
			msgUid: "mock-chat-9",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			replyTo: {
				msgUid: "mock-chat-8",
				userKey: "mock-chino",
				name: "智乃",
				content:
					"等会儿可以点右上角的皮肤切换器，把马卡龙手账、草莓蕾丝糖纸、海盐汽水玻璃珠和霓虹磁带音像店都轮流体验一遍。",
			},
			content:
				"好呀！而且在左侧切到 `#互联茶室` 也能查看联邦跨站消息和另一组示例对话。",
			attachments: [],
			createdAt: t - 3 * MIN,
			reactions: {
				"🍵": ["mock-chino", "mock-bocchi"],
			},
		},
	];
}

function buildInterconnectRoomMessages(): ChatMessageRecord[] {
	const t = Date.now();
	return [
		{
			id: 2001,
			msgUid: "mock-inter-pin-1",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			content:
				"**#互联茶室 预览公告**：这里展示跨站 Matrix 联邦成员徽章、来源站点标签、代码块与多线程回复的排版效果。",
			attachments: [],
			createdAt: t - 40 * MIN,
			isPinned: true,
			reactions: {
				"🎉": [
					"matrix:@nijika:rain-tea.example",
					"matrix:@ryo:detached.example",
					"mock-lengxi",
				],
			},
		},
		{
			id: 2002,
			msgUid: "mock-inter-2",
			source: "matrix",
			kind: "user",
			msgType: "text",
			userKey: "matrix:@nijika:rain-tea.example",
			name: "伊地知虹夏",
			avatar: "/assets/decor/footer/nijika.webp",
			url: "https://lengxiqwq.com/friends/",
			site: "听雨茶室",
			siteUrl: "https://lengxiqwq.com/friends/",
			matrixSender: "@nijika:rain-tea.example",
			badge: "鼓手",
			badgeType: "accent",
			isAdmin: false,
			content: "大家晚上好呀！今天跨站大厅这边信号超稳，来喝一杯热红茶。",
			attachments: [],
			createdAt: t - 31 * MIN,
			reactions: {
				"🍵": ["mock-lengxi", "matrix:@ryo:detached.example"],
			},
		},
		{
			id: 2003,
			msgUid: "mock-inter-3",
			source: "matrix",
			kind: "user",
			msgType: "text",
			userKey: "matrix:@nijika:rain-tea.example",
			name: "伊地知虹夏",
			avatar: "/assets/decor/footer/nijika.webp",
			url: "https://lengxiqwq.com/friends/",
			site: "听雨茶室",
			siteUrl: "https://lengxiqwq.com/friends/",
			matrixSender: "@nijika:rain-tea.example",
			badge: "鼓手",
			badgeType: "accent",
			isAdmin: false,
			content: "顺手发一张干杯贴纸庆祝新皮肤上线！",
			attachments: [],
			createdAt: t - 30 * MIN - 30_000,
		},
		{
			id: 2004,
			msgUid: "mock-inter-4",
			source: "matrix",
			kind: "user",
			msgType: "text",
			userKey: "matrix:@nijika:rain-tea.example",
			name: "伊地知虹夏",
			avatar: "/assets/decor/footer/nijika.webp",
			url: "https://lengxiqwq.com/friends/",
			site: "听雨茶室",
			siteUrl: "https://lengxiqwq.com/friends/",
			matrixSender: "@nijika:rain-tea.example",
			badge: "鼓手",
			badgeType: "accent",
			isAdmin: false,
			content: "",
			attachments: [
				{
					type: "image",
					url: "/assets/stickers/bmoji/bmoji_cheers.png",
					name: "干杯",
					width: 128,
					height: 128,
					isSticker: true,
				},
			],
			createdAt: t - 30 * MIN - 15_000,
			reactions: {
				"❤️": ["mock-lengxi", "mock-chino"],
			},
		},
		{
			id: 2005,
			msgUid: "mock-inter-5",
			source: "matrix",
			kind: "user",
			msgType: "text",
			userKey: "matrix:@ryo:detached.example",
			name: "山田凉",
			avatar: "/assets/decor/footer/ryo.webp",
			url: "https://lengxiqwq.com/friends/",
			site: "Detached",
			siteUrl: "https://lengxiqwq.com/friends/",
			matrixSender: "@ryo:detached.example",
			badge: "贝斯手",
			badgeType: "tag",
			isAdmin: false,
			content: [
				"刚把 Matrix `m.thread` 的轻量缓存逻辑也顺手测了一遍：",
				"```ts",
				"const threadMeta = {",
				'  relType: "m.thread",',
				'  eventId: "$zakka_preview_root",',
				"  isFallingBack: true,",
				"};",
				"```",
				"暗色代码块背景和气泡的层级区分非常清晰。",
			].join("\n"),
			attachments: [],
			createdAt: t - 22 * MIN,
			threadSummary: {
				count: 2,
				latestReply: {
					msgUid: "mock-inter-5-reply-2",
					userKey: MOCK_CURRENT_USER.userKey,
					name: MOCK_CURRENT_USER.name,
					avatar: MOCK_CURRENT_USER.avatar,
					content: "已核对完 MSC3440 字段，回退展示完全兼容。",
					createdAt: t - 16 * MIN,
				},
				participants: [
					{
						userKey: "matrix:@ryo:detached.example",
						name: "山田凉",
						avatar: "/assets/decor/footer/ryo.webp",
					},
					{
						userKey: MOCK_CURRENT_USER.userKey,
						name: MOCK_CURRENT_USER.name,
						avatar: MOCK_CURRENT_USER.avatar,
					},
				],
			},
		},
		{
			id: 2006,
			msgUid: "mock-inter-6",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			replyTo: {
				msgUid: "mock-inter-5",
				userKey: "matrix:@ryo:detached.example",
				name: "山田凉",
				content: "刚把 Matrix `m.thread` 的轻量缓存逻辑也顺手测了一遍……",
			},
			content:
				"收到！而且切换任意全站皮肤后，聊天室的顶栏、侧栏、输入框和气泡都会实时跟着同步换装。",
			attachments: [],
			createdAt: t - 15 * MIN,
			reactions: {
				"👍": [
					"matrix:@nijika:rain-tea.example",
					"matrix:@ryo:detached.example",
				],
			},
		},
		{
			id: 2007,
			msgUid: "mock-inter-7",
			source: "matrix",
			kind: "user",
			msgType: "text",
			userKey: "matrix:@nijika:rain-tea.example",
			name: "伊地知虹夏",
			avatar: "/assets/decor/footer/nijika.webp",
			url: "https://lengxiqwq.com/friends/",
			site: "听雨茶室",
			siteUrl: "https://lengxiqwq.com/friends/",
			matrixSender: "@nijika:rain-tea.example",
			badge: "鼓手",
			badgeType: "accent",
			isAdmin: false,
			content:
				"@冷汐 · 预览模式 晚上记得一起听点歌台的新歌单，我已经把两首轻快曲目加进队列啦。",
			attachments: [],
			mentionKeys: [MOCK_CURRENT_USER.userKey],
			mentionEntities: [
				{
					offset: 0,
					length: 10,
					userKey: MOCK_CURRENT_USER.userKey,
				},
			],
			createdAt: t - 6 * MIN,
			reactions: {
				"❤️": ["mock-lengxi"],
			},
		},
		{
			id: 2008,
			msgUid: "mock-inter-8",
			kind: "user",
			msgType: "text",
			userKey: MOCK_CURRENT_USER.userKey,
			name: MOCK_CURRENT_USER.name,
			avatar: MOCK_CURRENT_USER.avatar,
			url: MOCK_CURRENT_USER.url,
			badge: "站长",
			badgeType: "host",
			customBadges: MOCK_CURRENT_USER.customBadges,
			isAdmin: false,
			content: "没问题，预览模式下右侧点歌台已经挂上演示曲目和待播队列了。",
			attachments: [],
			createdAt: t - 2 * MIN,
		},
	];
}

export function createMockRoomMusicState(roomId: string): RoomMusicState {
	const now = Date.now();
	const isInterconnect = roomId === "interconnect";
	return {
		protocolVersion: 2,
		stateVersion: 1,
		current: {
			uid: isInterconnect ? "mock-play-inter-1" : "mock-play-chat-1",
			track: {
				id: isInterconnect ? "mock-track-inter-1" : "mock-track-chat-1",
				provider: "local",
				title: isInterconnect
					? "雨上がりの喫茶店 (Acoustic)"
					: "星屑のレコード (Lo-Fi Ver.)",
				artist: isInterconnect ? "听雨互联电台" : "燕麦手账音乐盒",
				album: isInterconnect
					? "Interconnect Night Radio"
					: "Zakka Afternoon Sessions",
				cover: isInterconnect
					? "/assets/decor/atelier-v01/peek-4.webp"
					: "/assets/decor/atelier-v01/peek-2.webp",
				durationSec: 236,
				streamUrl: "",
				lrcUrl: "",
			},
			requesterKey: isInterconnect
				? "matrix:@nijika:rain-tea.example"
				: "mock-chino",
			requesterName: isInterconnect ? "伊地知虹夏" : "智乃",
			isFallback: false,
			startedAt: now - 74_000,
			durationSec: 236,
			skipVotes: [],
			phase: "playing",
		},
		queue: [
			{
				uid: "mock-queue-1",
				track: {
					id: "mock-track-q1",
					provider: "local",
					title: "ミルクティーと万年筆",
					artist: "Zakka Loft Trio",
					album: "Stationery Notes Vol.2",
					cover: "/assets/decor/atelier-v01/peek-3.webp",
					durationSec: 208,
				},
				requesterKey: "mock-bocchi",
				requesterName: "后藤一里",
				createdAt: now - 11 * MIN,
			},
			{
				uid: "mock-queue-2",
				track: {
					id: "mock-track-q2",
					provider: "local",
					title: "Midnight Vinyl & Raindrops",
					artist: "Studio Amber",
					album: "Warm Desk Lamp",
					cover: "/assets/decor/atelier-v01/peek-5.webp",
					durationSec: 245,
				},
				requesterKey: MOCK_CURRENT_USER.userKey,
				requesterName: MOCK_CURRENT_USER.name,
				createdAt: now - 5 * MIN,
			},
		],
		rotationQueue: [
			{
				id: "mock-rot-1",
				entryId: "mock-rot-1",
				title: "午后三点半的奶油面包",
				artist: "Boulangerie Quartet",
				album: "Oatmeal Paper",
				durationSec: 194,
				pic: "/assets/decor/atelier-v01/peek-1.webp",
				sourcePlaylistTitle: "手账铺午后精选",
			},
			{
				id: "mock-rot-2",
				entryId: "mock-rot-2",
				title: "星光邮筒的回信",
				artist: "Sakura Letter",
				album: "Postal Sketches",
				durationSec: 221,
				pic: "/assets/decor/atelier-v01/peek-6.webp",
				sourcePlaylistTitle: "手账铺午后精选",
			},
		],
		rotationDeckTotal: 2,
		rotationPoolTotal: 18,
		fallbackPlaylistName: "手账铺午后精选",
		fallbackPlaylistId: "mock-playlist-zakka",
		requesterOnline: true,
		votingEnabled: true,
		voteCount: 0,
		voteThreshold: 2,
		skipVoteNames: [],
		serverTime: now,
	};
}

export interface MockRoomSnapshot {
	messages: ChatMessageRecord[];
	pinnedUids: string[];
	pinnedDetails: ChatMessageRecord[];
	roomTopic: string;
	activeThreads: ChatActiveThreadItem[];
	onlineMembers: ChatOnlineMember[];
	roomOnlineMembers: ChatOnlineMember[];
	mentionDirectory: ChatMentionCandidate[];
	musicState: RoomMusicState;
	musicAudience: MusicAudience;
}

export function getMockRoomSnapshot(roomId: string): MockRoomSnapshot {
	const isInterconnect = roomId === "interconnect";
	const messages = isInterconnect
		? buildInterconnectRoomMessages()
		: buildChatRoomMessages();
	const pinnedDetails = messages.filter((msg) => msg.isPinned);
	const pinnedUids = pinnedDetails.map((msg) => msg.msgUid);
	const activeThreads: ChatActiveThreadItem[] = [];
	for (const msg of messages) {
		if (msg.threadSummary) {
			activeThreads.push({
				rootUid: msg.msgUid,
				rootMessage: msg,
				summary: msg.threadSummary,
			});
		}
	}
	const onlineMembers = MOCK_ONLINE_MEMBERS.map((member) =>
		member.userKey === MOCK_CURRENT_USER.userKey
			? { ...member, roomId }
			: { ...member },
	);
	const roomOnlineMembers = onlineMembers.filter(
		(member) => member.roomId === roomId,
	);

	return {
		messages,
		pinnedUids,
		pinnedDetails,
		roomTopic: isInterconnect
			? "跨站 Matrix 联邦茶室预览 · 展示友站来源徽章与全站多主题同步"
			: "燕麦手账茶室预览 · 体验气泡微动效、暗色模式与全站多主题一键切换",
		activeThreads,
		onlineMembers,
		roomOnlineMembers,
		mentionDirectory: MOCK_MENTION_DIRECTORY,
		musicState: createMockRoomMusicState(roomId),
		musicAudience: {
			onlineCount: roomOnlineMembers.length,
			listeningCount: Math.max(1, roomOnlineMembers.length - 1),
		},
	};
}

let mockOutgoingSeq = 5000;

export function createMockOutgoingMessage(params: {
	content: string;
	attachments?: ImageAttachment[];
	mentionEntities?: ChatMentionEntity[];
	replyTo?: ChatReplyRef | null;
	threadRootUid?: string;
}): ChatMessageRecord {
	mockOutgoingSeq += 1;
	const now = Date.now();
	const mentionKeys = (params.mentionEntities ?? [])
		.map((item) => item.userKey)
		.filter(Boolean);
	return {
		id: mockOutgoingSeq,
		msgUid: `mock-self-${mockOutgoingSeq}-${now.toString(36)}`,
		kind: "user",
		msgType: "text",
		userKey: MOCK_CURRENT_USER.userKey,
		name: MOCK_CURRENT_USER.name,
		avatar: MOCK_CURRENT_USER.avatar,
		url: MOCK_CURRENT_USER.url,
		badge: MOCK_CURRENT_USER.badge,
		badgeType: MOCK_CURRENT_USER.badgeType,
		customBadges: MOCK_CURRENT_USER.customBadges,
		isAdmin: MOCK_CURRENT_USER.isAdmin,
		content: params.content,
		attachments: params.attachments ?? [],
		mentionKeys: mentionKeys.length > 0 ? mentionKeys : undefined,
		mentionEntities:
			params.mentionEntities && params.mentionEntities.length > 0
				? params.mentionEntities
				: undefined,
		replyTo: params.replyTo ?? null,
		threadRootUid: params.threadRootUid || undefined,
		createdAt: now,
	};
}

export function toggleMockMessageReaction(
	messages: ChatMessageRecord[],
	msgUid: string,
	key: string,
	userKey: string = MOCK_CURRENT_USER.userKey,
): ChatMessageRecord[] {
	return messages.map((msg) => {
		if (msg.msgUid !== msgUid) return msg;
		const nextReactions: Record<string, string[]> = {
			...(msg.reactions ?? {}),
		};
		const existing = nextReactions[key] ?? [];
		if (existing.includes(userKey)) {
			const filtered = existing.filter((u) => u !== userKey);
			if (filtered.length === 0) {
				delete nextReactions[key];
			} else {
				nextReactions[key] = filtered;
			}
		} else {
			nextReactions[key] = [...existing, userKey];
		}
		return {
			...msg,
			reactions:
				Object.keys(nextReactions).length > 0 ? nextReactions : undefined,
		};
	});
}
