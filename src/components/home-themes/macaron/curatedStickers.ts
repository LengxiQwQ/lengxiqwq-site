export type CuratedStickerCategory = "music" | "daily" | "moe" | "zakka";

export interface CuratedStickerItem {
	id: string;
	/** 角色唯一归属键：同一角色的不同画风/姿势变体共享同一个 characterKey，随机抽选绝不撞脸 */
	characterKey: string;
	label: string;
	anime: string;
	category: CuratedStickerCategory;
	src: string;
	lines: string[];
}

/**
 * 站长亲手筛选的最终精选贴纸库（共 82 枚，归属 34 个独立角色/小物组）
 * 另配 Hero 必留的「冷汐的杂货铺 · 到此一游」圆形朱红邮戳。
 */
export const CURATED_STICKERS: readonly CuratedStickerItem[] = [
	{
		id: "curated-01-yui",
		characterKey: "yui",
		label: "平泽唯 · 抱吉他",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/平泽唯_抱吉他_v01.webp",
		lines: [
			"吉太也一起逛冷汐的杂货铺啦！先喝口红茶配小蛋糕吧~",
			"点右下角「换一批」，保证每次都是不同小伙伴来玩哦！",
		],
	},
	{
		id: "curated-02-yui",
		characterKey: "yui",
		label: "平泽唯 · 下午茶",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/平泽唯_下午茶蛋糕_v08.webp",
		lines: [
			"放学后最重要的事当然是先吃一块草莓蛋糕配热茶啦！",
			"左侧的音乐播放器装了好多宝藏日系歌，点一下就能听 ♪",
		],
	},
	{
		id: "curated-03-yui",
		characterKey: "yui",
		label: "平泽唯 · 吉太",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/平泽唯_吉太演奏_v10.webp",
		lines: [
			"今天也要和吉太一起开开心心地弹吉他~",
			"试试把鼠标放到文章标题上，波浪线会温柔地滑过去停住哦！",
		],
	},
	{
		id: "curated-04-yui",
		characterKey: "yui",
		label: "平泽唯 · 坐吃蛋糕",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/平泽唯_坐吃蛋糕_v10.webp",
		lines: [
			"唔姆唔姆！草莓奶油蛋糕配手账阅读最幸福啦！",
			"逛累了就去茶室和大家一起点歌聊天吧 ♪",
		],
	},
	{
		id: "curated-05-mugi",
		characterKey: "mugi",
		label: "琴吹䌷 · 草莓蛋糕",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/琴吹䌷_端草莓蛋糕_v01.webp",
		lines: [
			"我带了刚做好的草莓奶油蛋糕，配红茶慢慢看文章吧~",
			"点导航栏最左边还能切换 4 款不同的杂货铺看板娘徽章哦！",
		],
	},
	{
		id: "curated-06-azusa-kon",
		characterKey: "azusa-kon",
		label: "中野梓 · 猫耳梓喵",
		anime: "轻音少女",
		category: "music",
		src: "/assets/decor/curated/中野梓_猫耳梓喵_v01.webp",
		lines: [
			"戴上猫耳发箍帮忙看店……别、别一直盯着我看啦！",
			"下面货架摆着 Live Photo Box 和 Playlist Out，超实用！",
		],
	},
	{
		id: "curated-07-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 纸箱波奇",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_纸箱波奇_v01.webp",
		lines: [
			"呜呜……躲在熟透芒果纸箱里安静看博客最有安全感了……",
			"把我拖到壁纸最安静的角落陪你逛也可以哦！",
		],
	},
	{
		id: "curated-08-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 纸箱探头",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_纸箱波奇_v06.webp",
		lines: [
			"在纸箱里偷听杂货铺的音乐播放器超安心……",
			"点一下右下角的「换一批」，看看下一批是谁来串门吧~",
		],
	},
	{
		id: "curated-09-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 融化波奇",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_融化波奇_v06.webp",
		lines: [
			"社恐发作化成一滩草莓奶昔了……咕噜咕噜……",
			"只要躲在耳机里听吉他声就能慢慢恢复人形！",
		],
	},
	{
		id: "curated-10-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 害羞点赞",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_害羞点赞_v10.webp",
		lines: [
			"唔、这里真的超级适合安静看技术随笔……给你点个赞！",
			"按 Ctrl+K 可以立刻检索全站的文章和项目哦。",
		],
	},
	{
		id: "curated-11-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 纸箱发抖",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_纸箱发抖_v10.webp",
		lines: [
			"被、被发现藏在纸箱里啦！请温柔地对待社恐吉他手……",
			"下面的文章支持列表和双列两种手账视图切换哦。",
		],
	},
	{
		id: "curated-12-bocchi",
		characterKey: "bocchi",
		label: "后藤一里 · 芒果箱",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/后藤一里_芒果纸箱_v10.webp",
		lines: [
			"只要钻进纸箱，就能安心把整本手账从头逛到尾！",
			"欢迎常来冷汐的杂货铺听歌看文章~",
		],
	},
	{
		id: "curated-13-nijika",
		characterKey: "nijika",
		label: "伊地知虹夏 · 元气比耶",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/伊地知虹夏_元气比耶_v06.webp",
		lines: [
			"欢迎来到冷汐的杂货铺！今天的节拍也要稳稳敲响 ♪",
			"有空一定去互联茶室和大家一起点歌聊天呀！",
		],
	},
	{
		id: "curated-14-nijika",
		characterKey: "nijika",
		label: "伊地知虹夏 · 举鼓棒",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/伊地知虹夏_举鼓棒欢呼_v10.webp",
		lines: [
			"咚咚锵！今天的灵感和代码都会一路顺风通关！",
			"点右侧热敏小票的红泥章，真的会发出清脆盖章声哦~",
		],
	},
	{
		id: "curated-15-nijika",
		characterKey: "nijika",
		label: "伊地知虹夏 · 眨眼",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/伊地知虹夏_眨眼鼓棒_v10.webp",
		lines: [
			"下北泽的大天使来帮你给手账加油打气啦！",
			"右下角小圆点可以切换 5 幅不同氛围的高清壁纸哦。",
		],
	},
	{
		id: "curated-16-ryo",
		characterKey: "ryo",
		label: "山田凉 · 抱贝斯",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/山田凉_鼓嘴抱贝斯_v01.webp",
		lines: [
			"这间杂货铺的品位不错……顺便能借点零花钱买效果器吗？",
			"下面的音乐播放器里藏着几首很棒的歌，记得听听看。",
		],
	},
	{
		id: "curated-17-ryo",
		characterKey: "ryo",
		label: "山田凉 · 冷静贝斯",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/山田凉_冷静弹贝斯_v06.webp",
		lines: [
			"独处时听着低音贝斯翻独立博客，正是最高级的享受。",
			"点导航栏小风铃可以打开柔和的杂货铺文具音效。",
		],
	},
	{
		id: "curated-18-kita",
		characterKey: "kita",
		label: "喜多郁代 · 元气招手",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/喜多郁代_元气招手_v01.webp",
		lines: [
			"喜多光环全开！欢迎点击下面圆圆形的社交小吊牌联系站长~",
			"把贴纸拖到壁纸任何你喜欢的位置都会自动记住哦！",
		],
	},
	{
		id: "curated-19-kita",
		characterKey: "kita",
		label: "喜多郁代 · 闪耀吉他",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/喜多郁代_闪耀吉他_v06.webp",
		lines: [
			"闪亮登场！推门去互联茶室一起听歌气氛超级棒！",
			"逛到底部还有桌沿小按铃，按一下大家会一齐探头挥手哦~",
		],
	},
	{
		id: "curated-20-kita",
		characterKey: "kita",
		label: "喜多郁代 · 开心招手",
		anime: "孤独摇滚！",
		category: "music",
		src: "/assets/decor/curated/喜多郁代_开心招手_v10.webp",
		lines: [
			"Hi！今天也把好心情贴进冷汐的杂货铺手账里吧~",
			"右侧今日幸运签会推荐今日 BGM，待会记得抽一签！",
		],
	},
	{
		id: "curated-21-hanako",
		characterKey: "hanako",
		label: "花子君 · 白杖代",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/花子君_鬼火俏皮笑_v01.webp",
		lines: [
			"呼呼~ 欢迎来到杂货铺的七大不可思议，想许什么愿呢？",
			"白杖代说下面的文章和开源项目都藏着站长的心血哦！",
		],
	},
	{
		id: "curated-22-hanako",
		characterKey: "hanako",
		label: "花子君 · 扶帽坏笑",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/花子君_扶帽坏笑_v06.webp",
		lines: [
			"嘘~ 悄悄告诉你，连续点左侧站长头像 5 次有小笼包彩蛋！",
			"别光盯着我的帽子看啦，快去贴纸袋翻翻其他伙伴吧~",
		],
	},
	{
		id: "curated-23-nene",
		characterKey: "nene",
		label: "八寻宁宁 · 抱萝卜",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/八寻宁宁_抱小萝卜_v01.webp",
		lines: [
			"这只小萝卜玩偶软乎乎的！这本手账的配色我也好喜欢~",
			"去留言板留张手写纸条吧，站长一定能看到哦！",
		],
	},
	{
		id: "curated-24-nene",
		characterKey: "nene",
		label: "八寻宁宁 · 坐抱萝卜",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/八寻宁宁_坐抱萝卜_v06.webp",
		lines: [
			"坐在樱花树下慢慢看博客，感觉整个人都被治愈啦~",
			"右下角可以点「换一批」随时换不同角色出场，而且不会撞脸哦！",
		],
	},
	{
		id: "curated-25-nene",
		characterKey: "nene",
		label: "八寻宁宁 · 蹭萝卜",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/八寻宁宁_蹭脸萝卜_v10.webp",
		lines: [
			"软绵绵的午后时光，配着清清爽爽的奶油手账纸最舒服了！",
			"右边旅途相册里藏着站长拍的风景照，待会记得看看~",
		],
	},
	{
		id: "curated-26-nene",
		characterKey: "nene",
		label: "八寻宁宁 · 微笑",
		anime: "地缚少年花子君",
		category: "daily",
		src: "/assets/decor/curated/八寻宁宁_微笑抱萝卜_v10.webp",
		lines: [
			"欢迎光临冷汐的杂货铺！今天也要开心呀~",
			"点击左上角店招可以随时切换 4 款不同的看板娘 Logo 哦！",
		],
	},
	{
		id: "curated-27-mahiro",
		characterKey: "mahiro",
		label: "绪山真寻 · 趴地掌机",
		anime: "别当欧尼酱了！",
		category: "moe",
		src: "/assets/decor/curated/绪山真寻_趴地掌机_v06.webp",
		lines: [
			"呜哇……趴在地上打掌机顺便逛独立博客，太舒服了不想出门！",
			"把鼠标停在文章标题上，波浪线会温柔地慢慢停住哦~",
		],
	},
	{
		id: "curated-28-mahiro",
		characterKey: "mahiro",
		label: "绪山真寻 · 袖子探头",
		anime: "别当欧尼酱了！",
		category: "moe",
		src: "/assets/decor/curated/绪山真寻_袖子探头_v06.webp",
		lines: [
			"躲在大袖子后面偷偷看看你在翻哪一篇笔记……",
			"虽然有点害羞，但这里真的超适合常来逛呢！",
		],
	},
	{
		id: "curated-29-mahiro",
		characterKey: "mahiro",
		label: "绪山真寻 · 宽松卫衣",
		anime: "别当欧尼酱了！",
		category: "moe",
		src: "/assets/decor/curated/绪山真寻_宽松卫衣_v08.webp",
		lines: [
			"被发现缩在宽松卫衣里宅家看手账啦！",
			"点底部「手感」按钮还可以自己调整卡片悬停缩放和阴影哦。",
		],
	},
	{
		id: "curated-30-mahiro",
		characterKey: "mahiro",
		label: "绪山真寻 · 奶油针织",
		anime: "别当欧尼酱了！",
		category: "moe",
		src: "/assets/decor/curated/绪山真寻_奶油针织衫_v10.webp",
		lines: [
			"穿着暖呼呼的奶油针织衫逛杂货铺，幸福感拉满~",
			"右上角还能切换五种马卡龙点缀色和暗夜暖灯模式哦！",
		],
	},
	{
		id: "curated-31-chino",
		characterKey: "chino",
		label: "香风智乃 · 提比头顶",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_提比头顶_v01.webp",
		lines: [
			"提比在头顶睡得很安稳……为您泡好了热红茶，请慢用。",
			"往下翻翻就能看见精选项目展柜和文章随笔啦。",
		],
	},
	{
		id: "curated-32-chino",
		characterKey: "chino",
		label: "香风智乃 · 兔屋制服",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_兔屋制服_v02.webp",
		lines: [
			"今天也为您准备了安静的午后茶座，请随意翻阅笔记。",
			"下面的音乐播放器装了温柔的日系歌单，按播放键试试吧 ♪",
		],
	},
	{
		id: "curated-33-chino",
		characterKey: "chino",
		label: "香风智乃 · 明信片",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_读明信片_v03.webp",
		lines: [
			"收到一封来自远方友邻的明信片……提比也很开心呢。",
			"右侧「友情链接」可以点刷新随机逛逛其他有趣博客哦。",
		],
	},
	{
		id: "curated-34-chino",
		characterKey: "chino",
		label: "香风智乃 · 雨衣漫步",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_黄雨衣漫步_v04.webp",
		lines: [
			"穿上鹅黄色小雨衣和提比出门散步，连雨天也温柔起来了。",
			"贴纸位置会自动存进浏览器，下次来还是你摆好的样子。",
		],
	},
	{
		id: "curated-35-chino",
		characterKey: "chino",
		label: "香风智乃 · 托腮",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_托腮提比_v06.webp",
		lines: [
			"托着腮帮子听杂货铺的背景音乐，提比都要睡着啦……",
			"按 Ctrl+K 可以快速翻找想看的任何一篇文章。",
		],
	},
	{
		id: "curated-36-chino",
		characterKey: "chino",
		label: "香风智乃 · 观星",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_望远镜观星_v09.webp",
		lines: [
			"拿着小望远镜看看今晚杂货铺里又收藏了哪些闪亮灵感。",
			"右侧热敏小票会实时统计今日来访的小伙伴人数哦。",
		],
	},
	{
		id: "curated-37-chino",
		characterKey: "chino",
		label: "香风智乃 · 软糯提比",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_软糯提比_v10.webp",
		lines: [
			"提比软绵绵地趴在头顶，欢迎慢慢翻阅冷汐的日常手账。",
			"点右下角「贴纸袋」可以挑你最喜欢的变体原地换装哦。",
		],
	},
	{
		id: "curated-38-chino",
		characterKey: "chino",
		label: "香风智乃 · 托腮打盹",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/香风智乃_托腮打盹_v10.webp",
		lines: [
			"安静的午后，和提比一起在杂货铺守候来访的你。",
			"欢迎常来坐坐，喝杯热茶再走吧~",
		],
	},
	{
		id: "curated-39-cocoa",
		characterKey: "cocoa",
		label: "保登心爱 · 欢迎光临",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/保登心爱_欢迎咖啡_v02.webp",
		lines: [
			"欢迎来到冷汐的杂货铺！先来一杯现冲热咖啡吧~",
			"点右下角「换一批」可以召唤不同的萌系伙伴来陪你逛！",
		],
	},
	{
		id: "curated-40-syaro",
		characterKey: "syaro",
		label: "纱路 · 午后红茶",
		anime: "请问您今天要来点兔子吗？",
		category: "moe",
		src: "/assets/decor/curated/纱路_害羞红茶_v01.webp",
		lines: [
			"这杯是红茶绝对不是咖啡哦……这样就能安心读完长文啦！",
			"右侧今日幸运签记得抽一签看看今日宜忌哦~",
		],
	},
	{
		id: "curated-41-hakase",
		characterKey: "hakase",
		label: "博士 · 趴地画鲨鱼",
		anime: "日常",
		category: "daily",
		src: "/assets/decor/curated/博士_趴地画鲨鱼_v06.webp",
		lines: [
			"画了一只超帅的蓝鲨鱼！名乃快看！站长快看！",
			"听说连续点左侧站长头像 5 次有隐藏小笼包彩蛋哦！",
		],
	},
	{
		id: "curated-42-hakase",
		characterKey: "hakase",
		label: "博士 · 瑞士卷",
		anime: "日常",
		category: "daily",
		src: "/assets/decor/curated/博士_抱瑞士卷_v10.webp",
		lines: [
			"草莓瑞士卷归我！这本手账干干净净的好舒服呀~",
			"往下滚一点就能看到左侧的更新台历和音乐播放器！",
		],
	},
	{
		id: "curated-43-hakase",
		characterKey: "hakase",
		label: "博士 · 趴地涂鸦",
		anime: "日常",
		category: "daily",
		src: "/assets/decor/curated/博士_趴地素描_v10.webp",
		lines: [
			"翘起小脚丫趴在杂货铺地板上画涂鸦，最开心啦！",
			"右下角的贴纸袋里装满了你亲手挑出来的 82 枚宝藏贴纸！",
		],
	},
	{
		id: "curated-44-hakase",
		characterKey: "hakase",
		label: "博士 · 抱鲨鱼",
		anime: "日常",
		category: "daily",
		src: "/assets/decor/curated/博士_抱鲨鱼玩偶_v10.webp",
		lines: [
			"鲨鱼玩偶超可爱对不对！把它贴在壁纸最显眼的地方吧！",
			"今天也要元气满满地逛杂货铺呀！",
		],
	},
	{
		id: "curated-45-nagisa",
		characterKey: "nagisa",
		label: "古河渚 · 抱大团子",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/古河渚_怀抱大团子_v03.webp",
		lines: [
			"团子大家族也来杂货铺做客啦，温柔的故事值得慢慢收藏。",
			"每一篇笔记都像摊开的手账页一样暖心耐看呢。",
		],
	},
	{
		id: "curated-46-nagisa",
		characterKey: "nagisa",
		label: "古河渚 · 贴脸团子",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/古河渚_贴脸粉团子_v06.webp",
		lines: [
			"把圆滚滚的粉团子贴在脸颊旁，感觉今天也会有好事发生！",
			"去留言板留下一句温暖的话语吧~",
		],
	},
	{
		id: "curated-47-nagisa",
		characterKey: "nagisa",
		label: "古河渚 · 星星抱枕",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/古河渚_抱星星抱枕_v09.webp",
		lines: [
			"捧着暖呼呼的小星星，祝你在这里度过一段温柔时光。",
			"暗夜模式下整本手账就像在暖光台灯下翻阅一样护眼哦。",
		],
	},
	{
		id: "curated-48-nagisa",
		characterKey: "nagisa",
		label: "古河渚 · 团子",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/古河渚_微笑团子_v10.webp",
		lines: [
			"樱花坡道与手账本真的好相配呀，欢迎常来逛逛~",
			"点右下角小圆点还能换不同的高清二次元壁纸哦。",
		],
	},
	{
		id: "curated-49-nagisa",
		characterKey: "nagisa",
		label: "古河渚 · 眨眼团子",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/古河渚_眨眼蹭团子_v10.webp",
		lines: [
			"团子软绵绵的！逛累了就点首温柔的歌听一会儿吧 ♪",
			"感谢来到冷汐的小杂货铺，今天也要顺顺利利呀！",
		],
	},
	{
		id: "curated-50-dango",
		characterKey: "dango",
		label: "团子大家族 · 叠叠乐",
		anime: "CLANNAD",
		category: "daily",
		src: "/assets/decor/curated/团子大家族_邮差叠叠_v03.webp",
		lines: [
			"叠成三层小团子来给杂货铺送信啦~",
			"无论怎么随机换一批，团子们都会安安稳稳陪着你！",
		],
	},
	{
		id: "curated-51-rikka",
		characterKey: "rikka",
		label: "小鸟游六花 · 邪王真眼",
		anime: "中二病也要谈恋爱",
		category: "daily",
		src: "/assets/decor/curated/小鸟游六花_中二眼罩_v01.webp",
		lines: [
			"爆裂吧现实！粉碎吧 Bug！邪王真眼已为杂货铺展开守护结界！",
			"按 Ctrl+K 即可召唤全站瞬移检索魔法阵……",
		],
	},
	{
		id: "curated-52-rikka",
		characterKey: "rikka",
		label: "小鸟游六花 · 施法",
		anime: "中二病也要谈恋爱",
		category: "daily",
		src: "/assets/decor/curated/小鸟游六花_张手施法_v06.webp",
		lines: [
			"不可视境界线就在这本手账的下一页，快往下翻开看看！",
			"连点站长头像 5 次会解除隐藏封印哦（大概）。",
		],
	},
	{
		id: "curated-53-rikka",
		characterKey: "rikka",
		label: "小鸟游六花 · 漆黑之伞",
		anime: "中二病也要谈恋爱",
		category: "daily",
		src: "/assets/decor/curated/小鸟游六花_撑伞中二_v09.webp",
		lines: [
			"手持永恒之枪（折叠伞），守护冷汐的杂货铺不被 Bug 入侵！",
			"点导航栏小风铃可以开启结界轻音效哦。",
		],
	},
	{
		id: "curated-54-rikka",
		characterKey: "rikka",
		label: "小鸟游六花 · 跃起指天",
		anime: "中二病也要谈恋爱",
		category: "daily",
		src: "/assets/decor/curated/小鸟游六花_单脚指天_v10.webp",
		lines: [
			"漆黑烈焰使的盟友们，一起去互联茶室点歌吧！",
			"右侧今日幸运签可以占卜今天的命运运势哦！",
		],
	},
	{
		id: "curated-55-madoka",
		characterKey: "madoka",
		label: "鹿目圆 · 温柔微笑",
		anime: "魔法少女小圆",
		category: "moe",
		src: "/assets/decor/curated/鹿目圆_双手合十_v01.webp",
		lines: [
			"欢迎推开冷汐杂货铺的木门，今天也祝你遇见温柔小确幸~",
			"每一篇文章都认真整理得清清爽爽，慢慢读不用着急。",
		],
	},
	{
		id: "curated-56-madoka",
		characterKey: "madoka",
		label: "鹿目圆 · 坐姿抱膝",
		anime: "魔法少女小圆",
		category: "moe",
		src: "/assets/decor/curated/鹿目圆_坐姿抱膝_v06.webp",
		lines: [
			"坐在樱花飘落的窗边静静翻手账，心里暖暖的。",
			"如果你喜欢这里，欢迎去留言板留下一句问候呀！",
		],
	},
	{
		id: "curated-57-madoka",
		characterKey: "madoka",
		label: "鹿目圆 · 软坐抱膝",
		anime: "魔法少女小圆",
		category: "moe",
		src: "/assets/decor/curated/鹿目圆_星光抱膝_v10.webp",
		lines: [
			"愿你今天的每一次努力都能开出温柔的花朵~",
			"底部切换栏还能一键尝试不同手账工艺和手感设置哦！",
		],
	},
	{
		id: "curated-58-platelet",
		characterKey: "platelet",
		label: "血小板 · 举小黄旗",
		anime: "工作细胞",
		category: "moe",
		src: "/assets/decor/curated/血小板_举黄旗_v01.webp",
		lines: [
			"小黄旗举起来！前方进入手账文章阅读区，请安心浏览~",
			"大卡片已经稳稳固定住不会乱晃啦，阅读超稳！",
		],
	},
	{
		id: "curated-59-platelet",
		characterKey: "platelet",
		label: "血小板 · 挥旗小跑",
		anime: "工作细胞",
		category: "moe",
		src: "/assets/decor/curated/血小板_挥旗小跑_v06.webp",
		lines: [
			"哒哒哒跑过来迎接你！今天杂货铺也元气营业中~",
			"下面项目展柜的 GitHub Star 是实时更新的哦！",
		],
	},
	{
		id: "curated-60-platelet",
		characterKey: "platelet",
		label: "血小板 · 引导小旗",
		anime: "工作细胞",
		category: "moe",
		src: "/assets/decor/curated/血小板_引导小旗_v08.webp",
		lines: [
			"大家排好队不要挤，点「换一批」绝不会撞出两个我哦！",
			"逛累了可以在左边音乐播放器放一首轻快的歌 ♪",
		],
	},
	{
		id: "curated-61-platelet",
		characterKey: "platelet",
		label: "血小板 · 站岗",
		anime: "工作细胞",
		category: "moe",
		src: "/assets/decor/curated/血小板_站岗挥旗_v10.webp",
		lines: [
			"前方路面修补完毕，欢迎顺滑浏览全站笔记！",
			"点左上角店铺徽章还能换 4 款不同看板娘 Logo 哦。",
		],
	},
	{
		id: "curated-62-platelet",
		characterKey: "platelet",
		label: "血小板 · 元气奔跑",
		anime: "工作细胞",
		category: "moe",
		src: "/assets/decor/curated/血小板_元气奔跑_v10.webp",
		lines: [
			"努力工作中！帮你把每一枚贴纸都擦得亮晶晶的！",
			"有空常来冷汐的杂货铺逛逛呀~",
		],
	},
	{
		id: "curated-63-umaru",
		characterKey: "umaru",
		label: "土间埋 · 趴地掌机",
		anime: "干物妹！小埋",
		category: "moe",
		src: "/assets/decor/curated/土间埋_趴地打掌机_v01.webp",
		lines: [
			"披上仓鼠斗篷趴在地上打掌机，顺便逛冷汐的杂货铺！",
			"生活就是要这么舒舒服服地宅在喜欢的小天地里呀~",
		],
	},
	{
		id: "curated-64-umaru",
		characterKey: "umaru",
		label: "土间埋 · 翘脚手柄",
		anime: "干物妹！小埋",
		category: "moe",
		src: "/assets/decor/curated/土间埋_翘脚打手柄_v06.webp",
		lines: [
			"手柄、薯片、可乐、还有好读的手账博客，齐活啦！",
			"把鼠标停在项目标题上看看，波浪线滑得超顺滑哦~",
		],
	},
	{
		id: "curated-65-umaru",
		characterKey: "umaru",
		label: "土间埋 · 零食时间",
		anime: "干物妹！小埋",
		category: "moe",
		src: "/assets/decor/curated/土间埋_零食袋_v08.webp",
		lines: [
			"刚囤了一大袋小零食，准备挑几篇长文慢慢看！",
			"右侧最新动态像撕页便签一样整齐，一眼就能看完~",
		],
	},
	{
		id: "curated-66-umaru",
		characterKey: "umaru",
		label: "土间埋 · 仓鼠冰茶",
		anime: "干物妹！小埋",
		category: "moe",
		src: "/assets/decor/curated/土间埋_仓鼠冰茶_v10.webp",
		lines: [
			"仓鼠披风配冰琥珀红茶，宅家刷博客的最高规格！",
			"贴纸随便拖到哪里，下次打开还会牢牢待在那里哦。",
		],
	},
	{
		id: "curated-67-kanna",
		characterKey: "kanna",
		label: "康娜 · 咔滋点心",
		anime: "小林家的龙女仆",
		category: "moe",
		src: "/assets/decor/curated/康娜卡姆依_咔滋点心_v01.webp",
		lines: [
			"软绵绵的奶油点心，真好吃……嗯，不得了。",
			"点右下角红印章小票，会有清脆的盖章声音哦。",
		],
	},
	{
		id: "curated-68-kanna",
		characterKey: "kanna",
		label: "康娜 · 奶油大福",
		anime: "小林家的龙女仆",
		category: "moe",
		src: "/assets/decor/curated/康娜卡姆依_奶油大福_v10.webp",
		lines: [
			"大福软软的，像这本燕麦奶油手账纸一样舒服……",
			"按 Ctrl+K 可以立刻找想看的笔记，很方便。",
		],
	},
	{
		id: "curated-69-tohru",
		characterKey: "tohru",
		label: "托尔 · 女仆招手",
		anime: "小林家的龙女仆",
		category: "moe",
		src: "/assets/decor/curated/托尔_女仆招手_v01.webp",
		lines: [
			"欢迎来到冷汐的杂货铺！要不要尝尝特制龙尾烤肉（开玩笑的）~",
			"这里打扫得一尘不染，请像在自己家一样放松吧！",
		],
	},
	{
		id: "curated-70-azusa-slime",
		characterKey: "azusa-slime",
		label: "梓 · 抱双史莱姆",
		anime: "打了300年史莱姆",
		category: "moe",
		src: "/assets/decor/curated/梓_抱双史莱姆_v06.webp",
		lines: [
			"慢悠悠地度过午后，怀里两只软萌史莱姆也超喜欢这里~",
			"不用赶时间，像喝下午茶一样慢慢逛完这本手账吧！",
		],
	},
	{
		id: "curated-71-takagi",
		characterKey: "takagi",
		label: "高木同学 · 俏皮眨眼",
		anime: "擅长捉弄的高木同学",
		category: "daily",
		src: "/assets/decor/curated/高木同学_俏皮眨眼_v01.webp",
		lines: [
			"猜猜你等会儿会不会去留言板留下一张纸条呢？",
			"我猜你待会一定会点「换一批」看看还有谁藏在贴纸袋里~",
		],
	},
	{
		id: "curated-72-takagi",
		characterKey: "takagi",
		label: "高木同学 · 微笑",
		anime: "擅长捉弄的高木同学",
		category: "daily",
		src: "/assets/decor/curated/高木同学_粉笔微笑_v08.webp",
		lines: [
			"嘻嘻，被我发现你在偷偷逛冷汐的杂货铺啦！",
			"下面的文章都写得很有趣，输了的话要留评论哦~",
		],
	},
	{
		id: "curated-73-aharen",
		characterKey: "aharen",
		label: "阿波连玲奈 · 淡定比耶",
		anime: "测不准的阿波连同学",
		category: "daily",
		src: "/assets/decor/curated/阿波连玲奈_淡定比耶_v08.webp",
		lines: [
			"……离得近一点，才看得清手账上的精致小细节。耶。",
			"这本手账的纸面很干净，读起来很舒服……",
		],
	},
	{
		id: "curated-74-tamako",
		characterKey: "tamako",
		label: "北白川玉子 · 麻糬",
		anime: "玉子市场",
		category: "daily",
		src: "/assets/decor/curated/北白川玉子_麻糬迪拉鸟_v01.webp",
		lines: [
			"热腾腾的手工白麻糬出炉啦！迪拉鸟也在肩头跟你打招呼~",
			"商店街般温暖的小杂货铺，欢迎常来串门哦！",
		],
	},
	{
		id: "curated-75-hinata",
		characterKey: "hinata",
		label: "星野日向 · 元气欢呼",
		anime: "天使降临到我身边",
		category: "moe",
		src: "/assets/decor/curated/星野日向_元气张手_v01.webp",
		lines: [
			"喵内——！快来看呀，冷汐的杂货铺超级可爱！",
			"今天也要元气满满地把喜欢的内容装进收藏夹！",
		],
	},
	{
		id: "curated-76-witch",
		characterKey: "witch",
		label: "抱书少女",
		anime: "冷汐杂货铺收藏",
		category: "moe",
		src: "/assets/decor/curated/抱书少女_经典版.webp",
		lines: [
			"把每一次折腾仔细装订成耐看的手账本，谢谢你一直保留着我~",
			"右侧还藏着一筒今日幸运签，待会记得抽一签！",
		],
	},
	{
		id: "curated-77-teru",
		characterKey: "teru",
		label: "晴天娃娃 · 微笑",
		anime: "晴日小物",
		category: "zakka",
		src: "/assets/decor/curated/晴天娃娃_小花微笑_v04.webp",
		lines: [
			"挂一只微笑晴天娃娃，保佑今天写代码零报错、天天好天气！",
			"点右下角小圆点可以随心换 5 张不同心情的大壁纸~",
		],
	},
	{
		id: "curated-78-idol-mic",
		characterKey: "idol-mic",
		label: "甜心偶像 · 麦克风",
		anime: "Love Live!",
		category: "music",
		src: "/assets/decor/curated/甜心偶像_手持麦克风_v06.webp",
		lines: [
			"灯光就位！推门去互联茶室点一首你最爱的动漫歌吧 ♪",
			"左边音乐播放器支持无底色滚动双语歌词哦！",
		],
	},
	{
		id: "curated-79-cassette",
		characterKey: "cassette",
		label: "草莓 A 面卡带",
		anime: "杂货铺小物",
		category: "zakka",
		src: "/assets/decor/curated/杂货小物_草莓A面卡带_v06.webp",
		lines: [
			"SIDE A 已经装进卡带机啦，按下播放键听听午后歌单吧 ♪",
			"把小物件贴在壁纸边缘当装饰超有手账感！",
		],
	},
	{
		id: "curated-80-vinyl",
		characterKey: "vinyl",
		label: "草莓黑胶唱片",
		anime: "杂货铺小物",
		category: "zakka",
		src: "/assets/decor/curated/杂货小物_草莓黑胶唱片_v06.webp",
		lines: [
			"33⅓ RPM 慢速旋转，把好听的旋律和文字一起收藏进唱片里。",
			"喜欢的话还能把贴纸随意拖拽排成你的专属拼贴墙！",
		],
	},
	{
		id: "curated-81-pedal",
		characterKey: "pedal",
		label: "晴空吉他效果器",
		anime: "杂货铺小物",
		category: "zakka",
		src: "/assets/decor/curated/杂货小物_晴空效果器_v06.webp",
		lines: [
			"踩下晴空效果器，给今天的独立博客时光加上一层清爽混响！",
			"精选项目区摆着站长亲手做的桌面与音乐小工具哦。",
		],
	},
	{
		id: "curated-82-cat-headphones",
		characterKey: "cat-headphones",
		label: "耳机午睡猫",
		anime: "杂货铺小物",
		category: "zakka",
		src: "/assets/decor/curated/杂货小物_耳机午睡猫_v06.webp",
		lines: [
			"戴上大耳机蜷在奶油手账桌边打盹，世界瞬间安静下来喵~",
			"逛到底部按一下桌沿小铃铛，大家都会探头跟你说再见哦！",
		],
	},
] as const;

export const CURATED_EMPTY_STICKER =
	"/assets/decor/curated/后藤一里_纸箱波奇_v06.webp";
export const CURATED_SEARCH_EMPTY_STICKER =
	"/assets/decor/curated/博士_趴地画鲨鱼_v06.webp";

export const CURATED_STICKER_STORAGE_KEY = "lengxi-hero-stickers-curated-v8";

export type HeroStampGroup = "ticket" | "seal";

export type HeroStampVariant =
	| "airmail-slip"
	| "livehouse-stub"
	| "herbarium-tag"
	| "washi-date"
	| "shop-postal"
	| "teahouse-oval"
	| "kyoto-hanko"
	| "exlibris-crest"
	| "school-punch";

export interface CuratedHeroStampItem {
	id: HeroStampVariant;
	group: HeroStampGroup;
	label: string;
	topText: string;
	bottomText: string;
	codeText?: string;
	width: number;
	lines: string[];
}

export interface ShopPostalPhrase {
	topText: string;
	bottomText: string;
	line: string;
}

/**
 * 经典圆形朱红邮戳「冷汐的杂货铺」动态文案池（每次刷新页面 / 换一批都会随机切换不同组合，不重复上一条）
 */
export const SHOP_POSTAL_PHRASES: readonly ShopPostalPhrase[] = [
	{
		topText: "冷汐的杂货铺",
		bottomText: "到此一游",
		line: "咚！盖上一枚「冷汐的杂货铺 · 到此一游」圆形朱红邮戳~",
	},
	{
		topText: "冷汐文具铺",
		bottomText: "手账留念",
		line: "咔哒！今天的逛店足迹已经妥善盖进手账本啦~",
	},
	{
		topText: "冷汐的杂货铺",
		bottomText: "今日营业",
		line: "暖光小铺今日元气营业中，随便坐下来翻翻文章吧~",
	},
	{
		topText: "冷汐小茶室",
		bottomText: "午后茶歇",
		line: "泡好一壶热红茶配小蛋糕，去茶室点首歌歇一会儿吧 ♪",
	},
	{
		topText: "冷汐的杂货铺",
		bottomText: "晴日来访",
		line: "晴风拂过手账页，欢迎今天来杂货铺串门的小伙伴~",
	},
	{
		topText: "冷汐杂货铺",
		bottomText: "慢逛一会",
		line: "不赶时间，像逛日系文具杂货铺一样慢慢翻阅吧~",
	},
	{
		topText: "冷汐的杂货铺",
		bottomText: "灵感签收",
		line: "叮咚！今日份技术灵感与好心情已盖章签收！",
	},
	{
		topText: "冷汐手账本",
		bottomText: "欢迎串门",
		line: "感谢常来串门！滚下去还能在热敏小票上亲自盖访客红章哦~",
	},
	{
		topText: "冷汐的杂货铺",
		bottomText: "放学打卡",
		line: "叮！放学后逛独立博客打卡成功，今天也要开开心心~",
	},
	{
		topText: "冷汐的杂货铺",
		bottomText: "已盖红章",
		line: "朱泥落印！这一页手账已经为你盖上专属纪念红章啦~",
	},
] as const;

const SHOP_POSTAL_SESSION_KEY = "lengxi-shop-postal-phrase-idx";

/** 每次页面刷新 / 换一批自动轮换一条与上次不同的「冷汐的杂货铺」邮戳文案 */
export function pickFreshShopPostalPhrase(
	excludeBottomText?: string,
): ShopPostalPhrase {
	let prevIdx = -1;
	try {
		const raw = sessionStorage.getItem(SHOP_POSTAL_SESSION_KEY);
		if (raw !== null) prevIdx = Number.parseInt(raw, 10);
	} catch {}
	const candidates = SHOP_POSTAL_PHRASES.map((phrase, idx) => ({
		phrase,
		idx,
	})).filter(
		({ phrase, idx }) =>
			idx !== prevIdx &&
			(!excludeBottomText || phrase.bottomText !== excludeBottomText),
	);
	const pool =
		candidates.length > 0
			? candidates
			: SHOP_POSTAL_PHRASES.map((phrase, idx) => ({ phrase, idx }));
	const chosen = pool[Math.floor(Math.random() * pool.length)];
	try {
		sessionStorage.setItem(SHOP_POSTAL_SESSION_KEY, String(chosen.idx));
	} catch {}
	return chosen.phrase;
}

/**
 * 9 款手账票根 / 纪念章组合池（已移除「冷汐邮局」樱花邮票；4 款矩形票根/便签 + 5 款圆/椭圆/方形印章）
 */
export const CURATED_HERO_STAMPS: readonly CuratedHeroStampItem[] = [
	{
		id: "airmail-slip",
		group: "ticket",
		label: "航空便信笺签",
		topText: "AIR MAIL",
		bottomText: "晴日航空便",
		codeText: "PAR AVION",
		width: 96,
		lines: [
			"蓝红双色航空便回执已贴妥，今日邮路晴朗无阻~",
			"往下滚还能在右侧热敏小票上亲自盖章留念哦！",
		],
	},
	{
		id: "livehouse-stub",
		group: "ticket",
		label: "下北泽卡带票根",
		topText: "SIDE A · 042",
		bottomText: "下北泽茶室",
		codeText: "LIVE",
		width: 96,
		lines: [
			"检票入场！左侧卡带播放器装了好多宝藏日系曲目 ♪",
			"也可以直接推门去互联茶室和大家一起点歌聊天！",
		],
	},
	{
		id: "herbarium-tag",
		group: "ticket",
		label: "花房压花标本签",
		topText: "HERBARIUM",
		bottomText: "日光压花采集",
		codeText: "NO.07",
		width: 94,
		lines: [
			"采集一株晴日小花夹进手账页，慢慢翻阅每一篇笔记吧~",
			"拖动任意纪念章和贴纸都可以按你的喜好自由排版哦！",
		],
	},
	{
		id: "washi-date",
		group: "ticket",
		label: "和纸胶带日期签",
		topText: "手账留念",
		bottomText: "今日营业中~",
		codeText: "ZAKKA",
		width: 96,
		lines: [
			"撕下一小段马卡龙和纸胶带，记下今天来访的日期~",
			"打开右下角「贴纸袋」还能在「印章票根」里自由挑款叠贴！",
		],
	},
	{
		id: "shop-postal",
		group: "seal",
		label: "冷汐的杂货铺 · 纪念红章",
		topText: "冷汐的杂货铺",
		bottomText: "到此一游",
		width: 84,
		lines: [
			"咚！盖上一枚「冷汐的杂货铺」圆形朱红邮戳，每次刷新文案都会变哦~",
			"滚下去还能在右侧热敏小票上亲自盖访客红章哦！",
		],
	},
	{
		id: "teahouse-oval",
		group: "seal",
		label: "甜品茶室椭圆印",
		topText: "TEA ROOM",
		bottomText: "草莓红茶 · 营业",
		width: 96,
		lines: [
			"午后茶室新鲜出炉草莓蛋糕与热红茶，慢慢看文章吧~",
			"右侧还有一筒今日幸运签，待会记得抽一签看看运势！",
		],
	},
	{
		id: "kyoto-hanko",
		group: "seal",
		label: "京都和纸朱红方印",
		topText: "冷汐杂货",
		bottomText: "和纸留念",
		width: 74,
		lines: [
			"朱泥落印！温润和纸手账本已为您盖好京都町家印记~",
			"点导航栏小风铃可以切换柔和的杂货铺盖章轻音效哦。",
		],
	},
	{
		id: "exlibris-crest",
		group: "seal",
		label: "星月童话藏书票",
		topText: "EX LIBRIS",
		bottomText: "冷汐藏书",
		width: 86,
		lines: [
			"星月藏书票已盖印，把每一次折腾仔细装订成耐看的手账本~",
			"按 Ctrl+K 可以立刻全站瞬移搜索想看的文章与项目。",
		],
	},
	{
		id: "school-punch",
		group: "seal",
		label: "放学后打卡章",
		topText: "放学打卡",
		bottomText: "今日摸鱼 ✓",
		codeText: "PASS",
		width: 92,
		lines: [
			"叮！今日份放学后逛杂货铺打卡成功~",
			"祝你今天写代码顺顺利利、心情像草莓汽水一样冒泡！",
		],
	},
] as const;

export const CURATED_STAMP_BY_ID = new Map<string, CuratedHeroStampItem>(
	CURATED_HERO_STAMPS.map((item) => [item.id, item]),
);

const TICKET_STAMPS = CURATED_HERO_STAMPS.filter((s) => s.group === "ticket");
const SEAL_STAMPS = CURATED_HERO_STAMPS.filter((s) => s.group === "seal");

/** 纪念章安全锚点（优先落在壁纸左侧樱花留白区，避让右侧壁纸人物主体） */
export const CURATED_STAMP_ANCHORS: ReadonlyArray<{
	x: number;
	y: number;
	rot: number;
	z: number;
}> = [
	{ x: 22.5, y: 24, rot: -8, z: 16 },
	{ x: 22.5, y: 24, rot: -8, z: 16 },
];

const VARIANT_DEFAULT_STAMPS: Record<string, HeroStampVariant[]> = {
	v01: ["shop-postal"],
	v02: ["washi-date", "teahouse-oval"],
	v03: ["airmail-slip", "shop-postal"],
	v04: ["washi-date", "exlibris-crest"],
	v05: ["washi-date", "school-punch"],
	v06: ["livehouse-stub", "shop-postal"],
	v07: ["herbarium-tag", "kyoto-hanko"],
	v08: ["airmail-slip", "school-punch"],
	v09: ["herbarium-tag", "kyoto-hanko"],
	v10: ["herbarium-tag", "exlibris-crest"],
};

export function getDefaultHeroStampsForVariant(
	variantId: string,
): CuratedHeroStampItem[] {
	const list = VARIANT_DEFAULT_STAMPS[variantId] ?? ["shop-postal"];
	return list
		.map((id) => CURATED_STAMP_BY_ID.get(id))
		.filter((item): item is CuratedHeroStampItem => Boolean(item));
}

/**
 * 「换一批」随机配对 1 枚矩形邮票/票根 + 1 枚圆/椭圆/方形印章，
 * 优先避开当前场上已展示的款式，让每次刷新都有新鲜组合。
 */
export function pickUniqueHeroStampPair(
	prevStampIds?: Iterable<string>,
): CuratedHeroStampItem[] {
	const prev = new Set<string>(prevStampIds ?? []);
	const freshTickets = TICKET_STAMPS.filter((s) => !prev.has(s.id));
	const freshSeals = SEAL_STAMPS.filter((s) => !prev.has(s.id));
	const ticketPool = freshTickets.length > 0 ? freshTickets : TICKET_STAMPS;
	const sealPool = freshSeals.length > 0 ? freshSeals : SEAL_STAMPS;
	return [
		ticketPool[Math.floor(Math.random() * ticketPool.length)],
		sealPool[Math.floor(Math.random() * sealPool.length)],
	];
}

export const CURATED_ALLOWED_SRCS = new Set<string>(
	CURATED_STICKERS.map((item) => item.src),
);

export const CURATED_BY_SRC = new Map<string, CuratedStickerItem>(
	CURATED_STICKERS.map((item) => [item.src, item]),
);

export const CURATED_BY_ID = new Map<string, CuratedStickerItem>(
	CURATED_STICKERS.map((item) => [item.id, item]),
);

/**
 * 首屏舒朗不杂乱的 6 枚精选角色锚点（避让中央扉页与右侧壁纸人物面部/衣身，配左侧「冷汐的杂货铺」圆形邮戳）
 */
export const CURATED_HERO_ANCHORS: ReadonlyArray<{
	x: number;
	y: number;
	w: number;
	rot: number;
	z: number;
}> = [
	{ x: 9.5, y: 24, w: 102, rot: -5, z: 18 },
	{ x: 9.2, y: 53, w: 96, rot: 4, z: 19 },
	{ x: 11.2, y: 80, w: 94, rot: -4, z: 17 },
	{ x: 23.5, y: 82, w: 86, rot: 5, z: 17 },
	{ x: 91.5, y: 24, w: 100, rot: 5, z: 20 },
	{ x: 91.2, y: 70, w: 96, rot: -4, z: 21 },
];

/** 6 位互不重复的代表角色用于首屏 SSR 初始呈现（平泽唯、波奇、花子君、智乃、博士、抱书少女） */
export const CURATED_DEFAULT_INDICES = [0, 6, 20, 30, 40, 75] as const;

function shuffleCopy<T>(arr: readonly T[]): T[] {
	const copy = [...arr];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

/** 按 characterKey 分桶缓存，确保同角色的不同变体绝不会同时被随机抽中 */
const STICKERS_BY_CHARACTER: ReadonlyMap<
	string,
	readonly CuratedStickerItem[]
> = (() => {
	const map = new Map<string, CuratedStickerItem[]>();
	for (const item of CURATED_STICKERS) {
		const bucket = map.get(item.characterKey);
		if (bucket) bucket.push(item);
		else map.set(item.characterKey, [item]);
	}
	return map;
})();

export const CURATED_UNIQUE_CHARACTER_COUNT = STICKERS_BY_CHARACTER.size;

export function resolveCharacterKey(item: {
	characterKey?: string;
	poolId?: string;
	assetId?: string;
	src?: string;
}): string | null {
	if (item.characterKey) return item.characterKey;
	if (item.src) {
		const found = CURATED_BY_SRC.get(item.src);
		if (found) return found.characterKey;
	}
	if (item.poolId) {
		const found = CURATED_BY_ID.get(item.poolId);
		if (found) return found.characterKey;
	}
	if (item.assetId) {
		const found = CURATED_BY_ID.get(item.assetId);
		if (found) return found.characterKey;
	}
	return null;
}

/**
 * 严格按「不重复角色」随机抽取一批贴纸（默认 6 枚）：
 * 1. 优先选择上一批未登场的角色组；
 * 2. 每个角色组内随机挑选恰好 1 枚变体；
 * 3. 数学保证返回数组中任意两枚的 characterKey 绝对互不相同！
 */
export function pickUniqueCharacterBatch(
	count = CURATED_HERO_ANCHORS.length,
	prevCharacterKeys?: Iterable<string>,
	prevIds?: Iterable<string>,
): CuratedStickerItem[] {
	const prevKeys = new Set<string>(prevCharacterKeys ?? []);
	const prevIdSet = new Set<string>(prevIds ?? []);
	const allKeys = Array.from(STICKERS_BY_CHARACTER.keys());

	const freshKeys = shuffleCopy(allKeys.filter((k) => !prevKeys.has(k)));
	const fallbackKeys = shuffleCopy(allKeys.filter((k) => prevKeys.has(k)));
	const chosenKeys = [...freshKeys, ...fallbackKeys].slice(0, count);

	const picked: CuratedStickerItem[] = [];
	for (const key of chosenKeys) {
		const variants = STICKERS_BY_CHARACTER.get(key) ?? [];
		if (variants.length === 0) continue;
		const freshVariants = variants.filter((v) => !prevIdSet.has(v.id));
		const pool = freshVariants.length > 0 ? freshVariants : variants;
		picked.push(pool[Math.floor(Math.random() * pool.length)]);
	}
	return picked;
}

/**
 * 「随机贴一枚」专用：仅从当前壁纸上尚未出现的角色组里随机抽取 1 枚。
 * 若传入 category，优先从该分类的未登场角色中按角色等概率抽取；该分类已满时自动回退到全库未登场角色。
 * 若全部独立角色都已在场上，返回 null（绝不制造重复角色）。
 */
export function pickOneUniqueCharacter(
	existingCharacterKeys: Iterable<string>,
	category?: CuratedStickerCategory,
): CuratedStickerItem | null {
	const used = new Set<string>(existingCharacterKeys);
	if (category) {
		const catCandidates: Array<{
			key: string;
			variants: CuratedStickerItem[];
		}> = [];
		for (const [key, variants] of STICKERS_BY_CHARACTER.entries()) {
			if (used.has(key)) continue;
			const matched = variants.filter((v) => v.category === category);
			if (matched.length > 0) {
				catCandidates.push({ key, variants: matched });
			}
		}
		if (catCandidates.length > 0) {
			const pickedGroup =
				catCandidates[Math.floor(Math.random() * catCandidates.length)];
			return pickedGroup.variants[
				Math.floor(Math.random() * pickedGroup.variants.length)
			];
		}
	}

	const availableKeys = Array.from(STICKERS_BY_CHARACTER.keys()).filter(
		(k) => !used.has(k),
	);
	if (availableKeys.length === 0) return null;
	const chosenKey =
		availableKeys[Math.floor(Math.random() * availableKeys.length)];
	const variants = STICKERS_BY_CHARACTER.get(chosenKey) ?? [];
	if (variants.length === 0) return null;
	return variants[Math.floor(Math.random() * variants.length)];
}

/**
 * 过滤并按 characterKey 去重（用于恢复 localStorage 缓存，杜绝同一角色重复出现）
 */
export function deduplicateSavedStickers<
	T extends {
		kind: string;
		src?: string;
		poolId?: string;
		assetId?: string;
		characterKey?: string;
		stampId?: string;
	},
>(items: readonly T[]): T[] {
	const seenChars = new Set<string>();
	const seenStamps = new Set<string>();
	const clean: T[] = [];
	for (const item of items) {
		if (item.kind === "stamp") {
			const sid =
				item.stampId && CURATED_STAMP_BY_ID.has(item.stampId)
					? item.stampId
					: "shop-postal";
			if (!seenStamps.has(sid)) {
				seenStamps.add(sid);
				clean.push({ ...item, stampId: sid });
			}
			continue;
		}
		if (item.kind !== "character" || !item.src) continue;
		if (!CURATED_ALLOWED_SRCS.has(item.src)) continue;
		const key = resolveCharacterKey(item);
		if (!key || seenChars.has(key)) continue;
		seenChars.add(key);
		clean.push({ ...item, characterKey: key });
	}
	return clean;
}
