export const VARIANT_ID = "atelier-v01" as const;
export const THEME_ID = "macaron-v01" as const;

export interface AtelierV01Meta {
	id: string;
	name: string;
	tagline: string;
	brandLogoSrc: string;
	brandLogoAlt: string;
	swatches: [string, string, string, string];
}

export interface FooterPeekCharacter {
	id: string;
	name: string;
	anime: string;
	src: string;
	accentTone: "sky" | "pink" | "lemon" | "lavender" | "peach" | "mint";
	morning: string;
	afternoon: string;
	evening: string;
	night: string;
}

export const ATELIER_V01_META: AtelierV01Meta = {
	id: VARIANT_ID,
	name: "草莓蕾丝糖纸",
	tagline: "扇贝蕾丝糖纸、蝴蝶结褶皱吊签、格纹布面头像板与黄铜发条八音盒",
	brandLogoSrc: "/assets/decor/atelier-v01/brand-logo.webp",
	brandLogoAlt: "草莓蕾丝糖纸小店员徽章",
	swatches: ["#FAF2F1", "#DF7B97", "#63B496", "#F7DF9C"],
};

export const ATELIER_V01_FOOTER_PEEKERS: readonly FooterPeekCharacter[] = [
	{
		id: "peek-chino",
		name: "香风智乃",
		anime: "请问您今天要来点兔子吗？",
		src: "/assets/decor/atelier-v01/peek-1.webp",
		accentTone: "sky",
		morning: "早安……提比和我都刚泡好今天的草莓红茶，慢慢翻手账吧。",
		afternoon: "午后听着八音盒翻随笔，感觉时间都变柔软了呢……",
		evening: "傍晚的小店灯光暖暖的，辛苦逛完一整本手账啦。",
		night: "已经很晚了，提比都打瞌睡啦，早点盖好被子休息吧……",
	},
	{
		id: "peek-madoka",
		name: "鹿目圆",
		anime: "魔法少女小圆",
		src: "/assets/decor/atelier-v01/peek-2.webp",
		accentTone: "pink",
		morning: "早上好呀！愿今天的每一页糖纸手账都装满温柔的好运气 ♪",
		afternoon: "上面的丝带幸运签袋抽过了吗？会贴心地推荐 BGM 哦！",
		evening: "夕阳把蕾丝边染成了粉橘色，谢谢你一直看到页脚呀~",
		night: "晚安，明天也一定会是甜甜的、闪闪发光的一天！",
	},
	{
		id: "peek-mugi",
		name: "琴吹䌷",
		anime: "轻音少女！",
		src: "/assets/decor/atelier-v01/peek-3.webp",
		accentTone: "lemon",
		morning: "早安！我切好了刚出炉的草莓奶油蛋糕，当作阅读茶点吧~",
		afternoon: "下午茶时间到啦！按一下桌沿的草莓奶盖铃铛，大家会一起探头哦~",
		evening: "今天的杂货铺茶会超级开心，下次再一起听歌吧！",
		night: "深夜来一口温牛奶配小点心，祝你今晚做个甜甜的美梦 ♪",
	},
	{
		id: "peek-kanna",
		name: "康娜卡姆依",
		anime: "小林家的龙女仆",
		src: "/assets/decor/atelier-v01/peek-4.webp",
		accentTone: "lavender",
		morning: "早安……唔姆唔姆，草莓大福很好吃，这个博客也很好逛。",
		afternoon: "开源项目货架上的东西，真厉害……我也想收藏起来。",
		evening: "天黑了，大福还剩最后一个，分你一半。",
		night: "电量不足了……要充电睡觉了，晚安。",
	},
	{
		id: "peek-mahiro",
		name: "绪山真寻",
		anime: "别当欧尼酱了！",
		src: "/assets/decor/atelier-v01/peek-5.webp",
		accentTone: "peach",
		morning: "早、早安！才不是因为睡懒觉才从卡片后面探头的啦！",
		afternoon: "宅在房间里喝草莓牛奶逛独立博客……呜，确实超舒服的……",
		evening: "不知不觉就逛到傍晚了，记得去留言板留张小纸条再走哦！",
		night: "再刷五分钟就睡……真的！你也别熬太晚啦！",
	},
	{
		id: "peek-nene",
		name: "八寻宁宁",
		anime: "地缚少年花子君",
		src: "/assets/decor/atelier-v01/peek-6.webp",
		accentTone: "mint",
		morning: "早安！今天也要元气满满地收集草莓蕾丝贴纸和灵感哦！",
		afternoon: "点下面的 RSS 或 Atom 订阅，新文章上架第一时间就知道啦~",
		evening: "黄昏的杂货铺好浪漫，好像下一秒就会遇见奇妙的怪谈呢！",
		night: "抱着小萝卜玩偶祝你晚安，下次一定要再来小店串门呀！",
	},
] as const;
