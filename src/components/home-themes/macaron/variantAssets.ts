export const VARIANT_ID = "v01" as const;

export const BRAND_LOGO_STORAGE_KEY = "lengxi-macaron-brand-logo-v01";
const FOOTER_LAST_PICK_STORAGE_KEY = "lengxi-macaron-footer-last-ids";

export interface VariantMeta {
	id: string;
	name: string;
	englishName: string;
	tagline: string;
	swatches: [string, string, string, string];
}

export interface BrandLogoOption {
	id: string;
	label: string;
	src: string;
	subtitle: string;
}

export interface FooterMascotItem {
	id: string;
	name: string;
	anime: string;
	src: string;
	/** 贴纸底部桌沿横线距底边的高度百分比，用于将横线精准对齐页脚卡片顶边、让小手搭在边缘上方 */
	edgeOffsetPct: number;
	morning: string;
	afternoon: string;
	evening: string;
	night: string;
}

export const VARIANT_META: VariantMeta = {
	id: VARIANT_ID,
	name: "柔毛手缝 · 杂货铺手账",
	englishName: "Unified Stitched Macaron Zakka Journal",
	tagline:
		"以柔毛手工棉纸与全站统一马卡龙虚线缝边为主线，融汇和纸胶带、活页打孔、彩色回形针、热敏小票、木签筒与桌边探头店员",
	swatches: ["#FFFDF8", "#DF7B97", "#63B496", "#F7E5B4"],
};

export const BRAND_LOGO_LOCKUP = {
	id: "m04-l1",
	label: "冷汐的杂货铺",
	src: "/assets/decor/logos/brand-lockup.webp",
	subtitle: "奶金白大褂与红围巾小黑猫 · 融合手账招牌",
} as const;

/**
 * 23 位不重复页脚探头店员全集（按切页自动从中随机抽选 6 位上岗）
 */
export const FOOTER_MASCOTS: readonly FooterMascotItem[] = [
	{
		id: "bocchi",
		name: "后藤一里",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/bocchi.webp",
		edgeOffsetPct: 5.5,
		morning: "早、早安……裹在软软的拼布小被子里偷看你写代码……",
		afternoon: "躲在格子拼布毯后面听左边的音乐盒，好像就没那么紧张了……",
		evening: "谢谢你一直逛到封底，不嫌弃的话明天再来小店玩吧……！",
		night: "深夜裹紧小毯子戴上耳机，是最让人安心的时刻了……",
	},
	{
		id: "nijika",
		name: "伊地知虹夏",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/nijika.webp",
		edgeOffsetPct: 8.2,
		morning: "早安！咚咚锵——敲响今天的第一拍，元气开工吧 ♪",
		afternoon: "杂货铺货架上的自制项目和幸运签都超好玩，记得都试试看哦！",
		evening: "傍晚的暖灯亮起来啦，点一下桌沿小按铃大家会一齐露面哦~",
		night: "今天辛苦啦！留一盏暖黄色台灯给你，晚安好梦 ♪",
	},
	{
		id: "ryo",
		name: "山田凉",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/ryo.webp",
		edgeOffsetPct: 6.3,
		morning: "早上好。刚翻出一张冷门独立黑胶，品味很不错。",
		afternoon: "顺便问一下……这间杂货铺支持拿乐评换一杯冰美式吗？",
		evening: "天色暗下来时，低音贝斯和独立博客的相性最好。",
		night: "深夜戴着监听耳机独自逛小站，正是最高级的片刻。",
	},
	{
		id: "kita",
		name: "喜多郁代",
		anime: "孤独摇滚！",
		src: "/assets/decor/footer/kita.webp",
		edgeOffsetPct: 5.5,
		morning: "早安呀！喜多光环全开，今天也要闪闪发光地翻手账~",
		afternoon: "去互联茶室和大家一起点歌聊天吧，气氛超级棒的！",
		evening: "离开前要不要去留言板留下一张你的手写小纸条呀？",
		night: "晚风好温柔，明天也要常来冷汐的小杂货铺听歌哦~",
	},
	{
		id: "yui",
		name: "平泽唯",
		anime: "轻音少女！",
		src: "/assets/decor/footer/yui.webp",
		edgeOffsetPct: 5.3,
		morning: "早安！我带了草莓粉荧光笔，先给今天的重点划条亮晶晶的线吧~",
		afternoon: "放学后先别急着收书包呀，听完左边的音乐盒再走嘛！",
		evening: "夕阳照进小店啦，今天在冷汐的手账本里逛得开心吗？",
		night: "唔啊好困……把荧光笔盖好盖子，早点去盖被子睡觉吧~",
	},
	{
		id: "azusa",
		name: "中野梓",
		anime: "轻音少女！",
		src: "/assets/decor/footer/azusa.webp",
		edgeOffsetPct: 5.5,
		morning: "早、早上好！活页本我已经整理得很整齐了，请放心翻阅……",
		afternoon: "上面货架里的开源项目写得很认真哦，我偷偷抄进笔记里了！",
		evening: "练完吉他顺路来整理手账……别、别老盯着我的猫耳发箍看啦！",
		night: "熬夜对身体不好哦，记得给这页夹上书签明天再看吧。",
	},
	{
		id: "mugi",
		name: "琴吹䌷",
		anime: "轻音少女！",
		src: "/assets/decor/footer/mugi.webp",
		edgeOffsetPct: 7.0,
		morning: "早安！我切好了刚出炉的草莓奶油蛋糕，当作阅读茶点吧~",
		afternoon: "下午茶时间到啦！按一下桌沿的小按铃，大家会一起探头哦~",
		evening: "今天的杂货铺茶会超级开心，下次再一起听歌吧！",
		night: "深夜来一口温牛奶配小点心，祝你今晚做个甜甜的美梦 ♪",
	},
	{
		id: "chino",
		name: "香风智乃",
		anime: "请问您今天要来点兔子吗？",
		src: "/assets/decor/footer/chino.webp",
		edgeOffsetPct: 5.0,
		morning: "早安……为您盖好了草莓封蜡，今日份的手账信笺请查收。",
		afternoon: "提比在头顶睡得很安稳，左侧的音乐盒正放着温柔的歌 ♪",
		evening: "夕阳把信封染成了柔粉色，谢谢您认真读到页脚这里。",
		night: "夜深了，泡一杯温热的牛奶配慢节奏旋律再睡吧……晚安。",
	},
	{
		id: "cocoa",
		name: "保登心爱",
		anime: "请问您今天要来点兔子吗？",
		src: "/assets/decor/footer/cocoa.webp",
		edgeOffsetPct: 6.3,
		morning: "早安！刚缝好一只软乎乎的小兔玩偶，像姐姐一样给你打气~",
		afternoon: "来喝杯热茶吧！小兔和我都超喜欢逛冷汐的手账随笔呢！",
		evening: "黄昏的小杂货铺亮起暖灯啦，要不要去留言板留张纸条再走呀？",
		night: "抱着小兔一起说晚安，祝你今晚做一个软绵绵的好梦 ♪",
	},
	{
		id: "hanako",
		name: "花子君",
		anime: "地缚少年花子君",
		src: "/assets/decor/footer/hanako.webp",
		edgeOffsetPct: 6.9,
		morning: "呼呼~ 早安！杂货铺的第八大不可思议，就是连点站长头像 5 次哦！",
		afternoon: "白杖代悄悄告诉我，去互联茶室点歌的话心情会变好三倍呢~",
		evening: "天色暗下来啦，正是从封底后面探头和来访的小伙伴打招呼的好时候！",
		night: "这么晚还没睡呀？那我就和白杖代一起为你留一盏暖黄夜读灯吧~",
	},
	{
		id: "nene",
		name: "八寻宁宁",
		anime: "地缚少年花子君",
		src: "/assets/decor/footer/nene.webp",
		edgeOffsetPct: 6.7,
		morning: "早安！今天也要元气满满地收集可爱的手账贴纸和灵感哦！",
		afternoon: "点下面的 RSS 或 Atom 订阅，新文章上架第一时间就知道啦~",
		evening: "黄昏的杂货铺好浪漫，好像下一秒就会遇见奇妙的小故事呢！",
		night: "抱着小萝卜玩偶祝你晚安，下次一定要再来小店串门呀！",
	},
	{
		id: "nagisa",
		name: "古河渚",
		anime: "CLANNAD",
		src: "/assets/decor/footer/nagisa.webp",
		edgeOffsetPct: 6.8,
		morning: "早上好！樱花坡道吹来温暖的风，愿你今天写下的每一行字都很顺利。",
		afternoon: "把飘落的樱花瓣夹进手账本里，和小团子一起祝你拥有温柔的午后~",
		evening: "夕阳把小店染成暖蜜色了，谢谢你一直看到手账的最后一页呀。",
		night: "团子大家族陪你道一声晚安，明天也要一起加油哦。",
	},
	{
		id: "madoka",
		name: "鹿目圆",
		anime: "魔法少女小圆",
		src: "/assets/decor/footer/madoka.webp",
		edgeOffsetPct: 7.2,
		morning: "早上好呀！愿今天的每一页手账都装满温柔的好运气 ♪",
		afternoon: "上面的今日幸运签抽过了吗？会贴心地推荐 BGM 哦！",
		evening: "夕阳把纸页染成了粉橘色，谢谢你一直看到页脚呀~",
		night: "晚安，明天也一定会是甜甜的、闪闪发光的一天！",
	},
	{
		id: "rikka",
		name: "小鸟游六花",
		anime: "中二病也要谈恋爱！",
		src: "/assets/decor/footer/rikka.webp",
		edgeOffsetPct: 6.2,
		morning: "爆裂吧现实！清晨的邪王真眼已为这本手账魔导书解封！",
		afternoon: "哼哼，订阅下方的 RSS 契约，即可同步接收冷汐的新篇章！",
		evening: "黄昏的境界线降临了……放学后的互联茶室正等着结社成员！",
		night: "暗夜结界展开——连邪王真眼也该休眠了，祝你好梦！",
	},
	{
		id: "takagi",
		name: "高木同学",
		anime: "擅长捉弄的高木同学",
		src: "/assets/decor/footer/takagi.webp",
		edgeOffsetPct: 6.8,
		morning: "早安呀。我猜你刚刚是不是偷偷点了我的头像好几次？",
		afternoon: "要不要打个赌，上面的今日幸运签今天会给你抽到大吉哦~",
		evening: "放学后的教室最安静了，临走前去留言板传张小纸条吧？",
		night: "这么晚还在逛博客呀，明天可别打瞌睡咯，晚安~",
	},
	{
		id: "tamako",
		name: "北白川玉子",
		anime: "玉子市场",
		src: "/assets/decor/footer/tamako.webp",
		edgeOffsetPct: 5.5,
		morning: "早安！迪拉鸟今天也戴上小帽子了，商店街的明信片新鲜送达~",
		afternoon: "点一下旁边的桌沿小按铃，大家都会从封底后面蹦出来挥手哦！",
		evening: "黄昏的商店街亮灯啦，临走前要不要顺路去茶室坐一会儿呀？",
		night: "迪拉鸟已经在头顶打瞌睡啦，你也早点休息，明天见！",
	},
	{
		id: "umaru",
		name: "土间埋",
		anime: "干物妹！小埋",
		src: "/assets/decor/footer/umaru.webp",
		edgeOffsetPct: 8.0,
		morning: "早安呀！给仓鼠披风缝上爱心补丁，今天也要元气逛博客~",
		afternoon: "披着暖暖的小披风，配冰茶翻手账最惬意啦！",
		evening: "傍晚啦！快点一下旁边的桌沿小按铃，看大家一起探头~",
		night: "夜深啦，钻进小披风里暖呼呼地准备睡觉吧 zZZ",
	},
	{
		id: "hinata",
		name: "星野日向",
		anime: "天使降临到我身边！",
		src: "/assets/decor/footer/hinata.webp",
		edgeOffsetPct: 5.1,
		morning: "早安！！双色荧光笔准备完毕，今天也要元气满满地出发！",
		afternoon: "哇——冷汐的手账本里藏了好多好玩的小贴纸，快去首屏看看吧！",
		evening: "谢谢你一直逛到最后一页！下次放学我们还要一起玩哦！",
		night: "荧光笔收进笔袋啦！晚安安，明天醒来见~",
	},
	{
		id: "aharen",
		name: "阿波连玲奈",
		anime: "测不准的阿波连同学",
		src: "/assets/decor/footer/aharen.webp",
		edgeOffsetPct: 5.2,
		morning: "……早安。这张海盐蓝小票，送你当今天的入场纪念。",
		afternoon: "靠窗的位置很安静……适合慢慢把长文读完。",
		evening: "……逛到这里刚好休息一下，按铃看看大家吧。",
		night: "……夜深了。收好小票，早点盖好被子睡觉。",
	},
	{
		id: "azusa300",
		name: "梓",
		anime: "打了300年的史莱姆",
		src: "/assets/decor/footer/azusa300.webp",
		edgeOffsetPct: 6.1,
		morning: "早安！今天也别太拼命哦，像在高原小屋晒太阳一样慢悠悠翻手账吧~",
		afternoon:
			"帽子上别了刚压好的小花，旁边的蓝色史莱姆也在乖乖陪你逛开源项目呢。",
		evening: "慢节奏生活最重要啦！逛完这一页就伸个懒腰，去听首轻音乐吧 ♪",
		night: "高原小屋熄灯时间到咯，记得早睡才能保持满级元气，晚安~",
	},
	{
		id: "platelet",
		name: "血小板",
		anime: "工作细胞",
		src: "/assets/decor/footer/platelet.webp",
		edgeOffsetPct: 6.5,
		morning: "早安！小黄旗举好啦，今天的阅读之旅马上准点出发哦~",
		afternoon: "下午的杂货铺阳光暖暖的，前方进入文章归档区请慢行！",
		evening: "傍晚换班啦！今天也辛苦把整本手账逛完咯~",
		night: "夜灯亮起来了，早点休息明天再一起元气出发吧！",
	},
	{
		id: "idol",
		name: "甜心偶像",
		anime: "Love Live!",
		src: "/assets/decor/footer/idol.webp",
		edgeOffsetPct: 5.5,
		morning: "早安闪烁！刚绣完一颗甜草莓，今天的好心情准时送达 ♪",
		afternoon: "点下面的 RSS 或 Atom 订阅，新上架的手账随笔绝不错过！",
		evening: "舞台灯换成暖色台灯啦，谢谢你今天来杂货铺陪我们聊天~",
		night: "把绣绷收进针线盒啦，晚安，期待下一次闪亮相遇！",
	},
	{
		id: "teruteru",
		name: "晴天娃娃",
		anime: "冷汐的杂货铺",
		src: "/assets/decor/footer/teruteru.webp",
		edgeOffsetPct: 2.5,
		morning: "呼呼~ 挂在窗边为你祈愿一整天的海盐晴空！",
		afternoon: "只要心里放晴，翻开哪一页手账都是好天气~",
		evening: "把傍晚的晚霞折进书签里，明天也一定会是晴天哦！",
		night: "星星出来了，晴天娃娃帮你守着明天的好天气，晚安 ♪",
	},
] as const;

function shuffleList<T>(items: readonly T[]): T[] {
	const list = [...items];
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[list[i], list[j]] = [list[j], list[i]];
	}
	return list;
}

/**
 * 每次进入/切换页面时，从 25 位不重复角色池中随机抽选 6 位上岗；
 * 优先避开上一页刚出现过的 6 位，让每次翻页都有新鲜感。
 */
export function pickRandomFooterMascots(count = 6): FooterMascotItem[] {
	let lastIds = new Set<string>();
	if (typeof window !== "undefined") {
		try {
			const raw = window.sessionStorage.getItem(FOOTER_LAST_PICK_STORAGE_KEY);
			if (raw) {
				const parsed = JSON.parse(raw);
				if (Array.isArray(parsed)) {
					lastIds = new Set(
						parsed.filter((item): item is string => typeof item === "string"),
					);
				}
			}
		} catch {
			// 隐私模式下忽略 sessionStorage 异常
		}
	}

	const freshPool = FOOTER_MASCOTS.filter((m) => !lastIds.has(m.id));
	const recentPool = FOOTER_MASCOTS.filter((m) => lastIds.has(m.id));
	const picked = [...shuffleList(freshPool), ...shuffleList(recentPool)].slice(
		0,
		count,
	);

	if (typeof window !== "undefined") {
		try {
			window.sessionStorage.setItem(
				FOOTER_LAST_PICK_STORAGE_KEY,
				JSON.stringify(picked.map((m) => m.id)),
			);
		} catch {
			// 忽略写入异常
		}
	}

	return picked;
}
