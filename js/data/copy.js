/**
 * 文案集中管理。改文案只改这里，界面代码不写死中文。
 */
module.exports = {
  title: '喵喵迷阵',
  // 首页标题双色排布："喵喵"用正文色，"迷阵"用主题橙，避免整行过于板正
  titleMain: '喵喵',
  titleAccent: '迷阵',
  subtitle: '猫咪逻辑方阵',

  btnStart: '开 始 游 戏',
  btnContinue: '继 续 探 索',

  cardDaily: '每日挑战',
  cardDailySub: '每日一题',
  cardAlbum: '猫咪图鉴',
  cardAlbumSub: '收集猫咪',
  cardShop: '小 商 店',
  cardShopSub: '金币道具',
  homeCheckin: '签到',
  homeRank: '排行榜',
  homeSettings: '设置',
  homeGameClub: '游戏圈',
  homeDailyDone: '已通关 · %d 连胜',
  homeDailyNew: '今日 %d×%d 挑战',
  homeAlbumSub: '%d / %d 只猫咪',
  homeShopSub: '%d 张提示券',

  homeStat: '累计放置 %d 只猫',

  chapterTitle: '第 %d 章',
  chapterProgress: '%d / %d',
  levelTitle: '第 %d 关',
  levelmapTitle: '关卡选择',
  levelLocked: '先完成前面的关卡',
  levelLockedS2: '敬请期待',
  tierNames: ['入门', '简单', '普通', '困难', '专家'],

  ruleColor: '每区一猫',
  ruleRowCol: '行列各一',
  ruleTouch: '猫不相邻',

  hudFoundLabel: '已找',
  hudMistakes: '失误 %d',

  toolUndo: '撤销',
  toolRestart: '重开',
  toolExclude: '排除',
  toolHint: '提示',

  tagline: '点一下打叉 · 再点放猫 · 再点清空',

  // 玩法说明
  guideTitle: '玩法说明',
  guideGoalTitle: '怎么算赢？',
  guideGoalLine1: '每行、每列、每个色区，各放 1 只猫。',
  guideGoalLine2: '猫与猫不能相邻（含斜对角）。',
  guideTapTitle: '点一下格子会怎样',
  guideTap1: '单击：打叉（X），这格不放猫',
  guideTap2: '再点：放一只猫',
  guideTap3: '再点：清空这一格',
  guideEmptyMark: '空',
  guideGuardTitle: '工具与保护',
  guideExcludeLine: '排除不用选格，自动标确定空格，不删猫。',
  guideGuardLine1: '前 5 关不会失败，放心试。',
  guideGuardLine2: '前 10 关提示免费，不花券和金币。',
  guideGuardLine3: '带小锁的猫是题目放好的，不能移动。',
  guideNext: '下一步',
  guideDone: '知道啦',
  guideHelpMark: '?',
  guideCloseMark: '×',

  // 首次出现规则时的单页提示（每关最多一张，读过后不再出现）
  coachDone: '知道啦',
  coachCards: {
    given: {
      title: '带锁的猫',
      lines: [
        '带小锁的猫是题目放好的，不能移动。',
        '还差 1 只猫：点两下空格，',
        '第一下打叉，第二下才放猫。'
      ]
    },
    rowcol: {
      title: '行、列各一只',
      lines: [
        '每一行、每一列都只能有 1 只猫。',
        '先看只剩一个空位的行或列。'
      ]
    },
    region: {
      title: '每区一猫',
      lines: [
        '每个颜色区也只能有 1 只猫。',
        '猫和猫斜着挨着也不行。'
      ]
    },
    focus: {
      title: '找突破口',
      lines: [
        '发光的格子是这题的突破口。',
        '点两下把猫放进去试试。'
      ]
    },
    freehint: {
      title: '提示免费',
      lines: [
        '前 10 关的提示不花券和金币。',
        '卡住时点下面的「提示」。'
      ]
    },
    mark: {
      title: '先打叉再推理',
      lines: [
        '不确定的格子先点一下打叉。',
        '一行/列/区只剩一格时，就放猫。'
      ]
    },
    bigboard: {
      title: '5×5 入门',
      lines: [
        '棋盘变大成 5×5 了。',
        '先找只剩一个候选的色区。'
      ]
    }
  },

  toastDailyUnavailable: '今日题库暂不可用',
  toastLocked: '先完成前面的关卡',
  toastRestarted: '已重新开始本关',
  toastNoUndo: '没有可撤销的操作',
  toastResumed: '已恢复上次的盘面',
  toastNextChapter: '已经是最新一章',
  toastPrevChapter: '已经是第一章',
  toastChapterLocked: '通关上一章后才能进入',
  toastDebugOn: '调试信息已开启',
  toastDebugOff: '调试信息已关闭',

  toastHintTicket: '提示券 -1 · 已放下一只猫',
  toastHintCoin: '金币 -%d · 已放下一只猫',
  toastHintFree: '教学提示 · 已放下一只猫',
  toastNoHintRes: '提示券不足，金币也不够',
  toastNoHintCell: '先处理盘面冲突，再用提示',
  toastExcludeFree: '自动排除 · 已标出 %d 个确定空格',
  toastExcludeCoin: '金币 -%d · 自动标出 %d 个确定空格',
  toastNoExcludeRes: '金币不足，无法使用排除',
  toastNoExcludeCell: '暂时没有可以排除的格子',
  toastExcludeConflict: '先处理盘面冲突，再用排除',
  toastGivenLocked: '带小锁的猫不能移动',
  toastMistakeSafe: '没关系，前 5 关不会失败，改一改继续',
  toastIdleHint: '卡住了？可以点下面的「提示」',
  tapHintDouble: '点两下',
  tapHintOnce: '点一下',
  hintFreeBadge: '免',

  errorRow: '同一行不能有两只猫',
  errorCol: '同一列不能有两只猫',
  errorRegion: '每个区域只能有一只猫',
  errorAdjacent: '两只猫不能相邻（含对角）',
  toastConflict: '这只猫的位置有冲突',

  resultTitle: '喵呜，通关啦',
  resultSub: '第 %d 关 · %d × %d',
  resultPaws3: '完美拆解，一次都没错',
  resultPaws2: '没有借助提示，很棒',
  resultPaws1: '猫咪为你鼓掌',
  resultTime: '用时',
  resultMoves: '步数',
  resultBest: '最佳用时 %s',
  resultBestNew: '新纪录 · 最佳用时 %s',
  resultBestTag: '最佳',
  resultBestTagNew: '新纪录',
  resultCoins: '金币 +%d',
  resultFragments: '碎片 +%d',
  resultUnlockCatOne: '新猫咪 %s',
  resultUnlockCats: '新猫咪 ×%d',
  resultUnlockAchievements: '新成就 ×%d',
  resultUnlockBoth: '%s · %s',
  resultReplay: '再次通关，本关无重复奖励',
  resultNext: '下 一 关',
  resultMap: '返 回 地 图',
  resultHome: '返 回 首 页',
  resultAllDone: '现有章节已全部通关',

  // S6 广告：只做可选奖励，不阻断任何玩法
  adLoading: '广告加载中…',
  adLoadingShort: '加载中',
  adUnavailable: '广告暂时不可用，请稍后再试',
  adNotEnded: '完整观看视频才能领取奖励',
  adResultBtn: '看视频 · 金币翻倍',
  adResultDone: '已领取 +%d',
  adChestBtn: '看视频',
  adChestToast: '宝箱奖励：金币 +%d · 碎片 +%d',
  adHintTitle: '提示不足',
  adHintBody1: '提示券已用完，金币也不够。',
  adHintBody2: '完整看完视频，得 1 张提示券。',
  adHintOk: '看视频',
  adHintCancel: '先不用',
  adHintToast: '获得 1 张提示券',
  adMakeupBtn: '看视频',
  adMakeupToast: '获得 1 张补签卡',

  // S5 每日挑战
  dailyTitle: '每日挑战',
  dailyCardLabel: '今日谜题',
  dailySub: '%s · %s',
  dailyStreak: '连胜 %d 天',
  dailyBest: '最佳连胜 %d',
  dailyTotal: '累计完成 %d 天',
  dailyDateLabel: '%d月%d日 · %s',
  dailyMeta: '%s · %d × %d',
  dailyStatStreak: '连胜',
  dailyStatBest: '最佳',
  dailyStatTotal: '累计',
  dailyStreakBonus: '连胜加成最高 +%d',
  dailyDoneBadge: '今日已通关',
  dailyGoal: '完成今日谜题，保持连胜',
  dailyRewardTitle: '首次通关奖励',
  dailyRewardDesc: '%d 金币起 · 1–2 猫爪碎片',
  dailyHistoryTitle: '最近 7 天',
  dailyPlay: '开始今日挑战',
  dailyContinue: '继续今日挑战',
  dailyPending: '上次进度已保存，继续挑战',
  dailyReplay: '今日已通关 · 再玩一次',
  dailyGuarded: '系统时间异常，今日奖励暂停',
  dailyWeekdays: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  dailyGameTitle: '每日挑战',
  dailyGameTag: '每日',
  dailyResultTitle: '今日挑战完成',
  dailyResultSub: '连胜 %d 天 · %d × %d',
  dailyResultRewards: '金币 +%d · 碎片 +%d',
  dailyResultReplay: '今日奖励已领取，重玩不计连胜',
  dailyResultGuarded: '系统时间异常，本次不计奖励与连胜',
  toastDailyReward: '金币 +%d · 碎片 +%d',
  toastDailyReplay: '今日奖励已领取',
  toastDailySaved: '进度已保存，稍后可继续',
  toastDailyResumed: '已恢复今日挑战进度',

  // S5 签到
  checkinTitle: '每日签到',
  checkinStreak: '连续签到 %d 天',
  checkinTotal: '累计 %d 天',
  checkinDay: '第 %d 天',
  checkinDayShort: '%d 天',
  checkinShop: '去商店',
  checkinBtn: '签 到',
  checkinDone: '今日已签到',
  checkinMakeup: '补签昨天（消耗 1 张）',
  checkinMakeupNeed: '漏签 1 天，可用补签卡保住连签',
  checkinMissed: '已断签，本次签到从第 1 天开始',
  checkinCards: '补签卡 %d 张',
  checkinStatStreak: '连续',
  checkinStatTotal: '累计',
  checkinStatCards: '补签卡',
  checkinMakeupLimit: '本周已补签，明天再来',
  checkinMilestone: '累计里程碑',
  checkinMilestoneDays: '%d 天',
  checkinRewardCoins: '%d币',
  checkinRewardTicket: '+1 券',
  checkinRewardFragment: '+1 碎',
  checkinRewardCat: '猫咪',
  checkinRewardMakeup: '补签卡',
  toastCheckinDone: '签到成功，明天见',
  toastCheckinToday: '今天已经签过啦',
  toastMakeupDone: '补签成功，连签保住了',
  toastNoMakeupCard: '没有补签卡，可在商店购买',
  toastMakeupLimit: '本周补签次数已用完',
  toastTimeGuarded: '系统时间异常，请校准后再领取奖励',

  // S5 图鉴
  albumTitle: '猫咪图鉴',
  albumCount: '%d / %d 已收集',
  albumAchievements: '成就 %d/%d',
  albumLocked: '未解锁',
  albumEquipped: '出战中',
  albumEquip: '设为棋盘猫咪',
  albumEquippedDone: '已装备',
  albumCraft: '用 %d 碎片合成',
  albumCraftNeed: '碎片不足（%d / %d）',
  albumFragments: '猫爪碎片 ×%d',
  albumCondition: '解锁条件：%s',
  albumConditionClears: '通关 %d 关（%d / %d）',
  albumConditionSignin: '累计签到 %d 天（%d / %d）',
  albumConditionDaily: '完成每日挑战 %d 天（%d / %d）',
  albumConditionAchievements: '达成 %d 个成就（%d / %d）',
  albumConditionCraft: '消耗 %d 片猫爪碎片合成',
  albumBackToGrid: '返回图鉴',
  rarityNames: { common: '普通', rare: '稀有', epic: '史诗' },
  toastCatEquipped: '%s 已站上棋盘',
  toastCatCrafted: '%s 加入图鉴',
  toastFragmentsShort: '猫爪碎片不足',

  // S5 成就
  achievementsTitle: '成就',
  achievementsCount: '%d / %d 已达成',
  achievementsClaimable: '%d / %d 已达成 · %d 项可领',
  achievementClaim: '领取 %d 金币',
  achievementClaimTicket: '领取 %d 金币 + %d 券',
  achievementClaimed: '已领取',
  achievementClaimBtn: '领取',
  achievementRewardShort: '%d 金币',
  achievementRewardShortTicket: '%d 金币 + %d 券',
  achievementLocked: '未达成',
  achievementProgress: '%d / %d',
  toastAchievementClaimed: '奖励已领取',
  achievements: {
    first_clear: { name: '初次落爪', desc: '完成第 1 个主线关卡' },
    clear_50: { name: '渐入佳境', desc: '主线通关 50 关' },
    clear_150: { name: '半程旅猫', desc: '主线通关 150 关' },
    clear_300: { name: '喵界传奇', desc: '主线通关全部 300 关' },
    perfect_20: { name: '三爪收藏家', desc: '20 关拿到 3 猫爪' },
    daily_7: { name: '七日谜题', desc: '累计完成 7 天每日挑战' },
    signin_7: { name: '七日之约', desc: '累计签到 7 天' },
    collection_8: { name: '猫猫成群', desc: '收集 8 只猫咪' },
    collection_16: { name: '全猫之家', desc: '收集全部 16 只猫咪' }
  },

  // S5 商店
  shopTitle: '小商店',
  shopSubtitle: '金币购买 · 离线可用',
  shopBalance: '金币 %d',
  shopCoin: '金币',
  shopWallet: '提示券 %d · 补签卡 %d',
  shopBuy: '%d 金币',
  shopOwned: '已拥有',
  shopUse: '使用',
  shopUsing: '使用中',
  shopNotEnough: '金币不足',
  toastNotEnoughCoins: '金币不足',
  toastBoughtTicket: '提示券 +%d',
  toastBoughtMakeup: '补签卡 +%d',
  toastBoughtSkin: '获得新棋盘皮肤',
  toastSkinUsed: '棋盘皮肤已切换',
  toastGameClubFail: '游戏圈暂时打不开，请稍后再试',
  shopItems: {
    ticket: { name: '提示券', desc: '立即放下一只正确的猫' },
    makeup: { name: '补签卡', desc: '补回漏签的 1 天' },
    'skin-mint': { name: '薄荷棋盘', desc: '区域色板 · 棋盘皮肤' },
    'skin-sakura': { name: '樱花棋盘', desc: '区域色板 · 棋盘皮肤' },
    'skin-night': { name: '夜空棋盘', desc: '区域色板 · 棋盘皮肤' }
  },

  // S7 设置
  settingsTitle: '设置',
  settingsPrefs: '偏好',
  settingsSound: '音效',
  settingsSoundSub: '轻触、落猫与通关提示音',
  settingsMotion: '降低动效',
  settingsMotionSub: '减少弹跳、震动与彩纸',
  settingsLeftHand: '左手工具栏',
  settingsLeftHandSub: '底部按钮左右镜像',
  settingsHelp: '玩法说明',
  settingsHelpSub: '再看一遍怎么玩',
  settingsPrivacy: '隐私政策',
  settingsPrivacySub: '数据、权限与本地存储说明',
  settingsAbout: '关于喵喵迷阵',
  settingsAboutLine1: '离线可玩 · 进度只保存在本机',
  settingsAboutLine2: '无账号 · 无内购 · 广告可选',

  // 隐私政策
  privacyTitle: '隐私政策',
  privacyUpdated: '更新日期：2026-12-09 · 适用于《喵喵迷阵》微信小游戏',
  privacyIntro: '《喵喵迷阵》是一款离线单机小游戏。我们只保留让游戏正常运行所必需的数据，并尽量让这些数据留在你的设备上。分享、好友排行与游戏圈入口都只在你主动操作时才会调用；广告只在你主动点击“看视频”时播放，插屏只在少数返回地图时出现。',
  privacySections: [
    {
      title: '1. 我们不收集个人信息',
      body: '游戏不需要注册账号，也不会要求你填写或上传姓名、手机号、位置、通讯录、相册、麦克风或摄像头信息。好友排行只在你主动开启后读取微信好友成绩，详见第 4 条。游戏圈由微信提供，详见第 6 条。'
    },
    {
      title: '2. 游戏数据只保存在本机',
      body: '关卡进度、金币、提示券、补签卡、猫咪图鉴、成就、每日挑战、签到记录与偏好设置，都保存在当前设备的微信小游戏本地缓存中，默认不会上传到服务器。清除微信缓存、删除小游戏或更换设备后，这些数据可能无法恢复。'
    },
    {
      title: '3. 核心玩法离线运行',
      body: '闯关、每日挑战、签到、图鉴、成就与商店等核心玩法都完全离线运行，不依赖服务器。当前版本不包含账号登录、云存档、支付或第三方统计服务。广告只在你主动点击“看视频”时播放，插屏只在少数返回地图时出现，详见第 10 条。好友排行与主动分享需要联网，游戏圈入口也需要联网；它们都只在玩家主动操作时触发，好友排行默认关闭，关闭或断网都不影响任何玩法。'
    },
    {
      title: '4. 好友排行榜（可选，默认关闭）',
      body: '你可以在「好友排行」页主动开启该功能。开启时，微信会请求好友信息权限，游戏只上传两项成绩：当天每日挑战的首次通关用时与猫爪数、主线首次通关的关卡数。成绩通过微信托管数据保存，仅用于在本游戏内向你和一起玩过的微信好友展示，不包含昵称、头像、手机号或位置。好友昵称与头像由微信在开放数据域内临时读取并绘制，游戏不会保存到本地，也不会上传到我们的服务器。排行榜不设任何奖励。你可以随时在排行设置中关闭并删除已托管的成绩，本地关卡进度不受影响。'
    },
    {
      title: '5. 分享功能（由你主动触发）',
      body: '你可以主动点击游戏内的分享按钮，或在微信右上角菜单中选择转发。分享卡片由本机实时绘制，只包含关卡、用时、步数、连胜、图鉴完成度等游戏数据，不包含昵称、头像、手机号或位置信息。竖版海报中的二维码是微信官方固定入口码，仅用于进入本游戏，不包含个人信息，也不记录邀请关系。分享内容不会上传到我们的服务器，我们也无法获知你分享给了谁。转发由微信提供并需要联网，只有在你主动操作时才会调用；不分享不影响任何玩法与奖励。'
    },
    {
      title: '6. 游戏圈（由你主动打开）',
      body: '首页的游戏圈入口会使用微信提供的页面能力，打开本游戏在微信游戏圈中的页面，优先展示本游戏发布的内容。游戏圈由微信运营；只有你主动点击入口时才会打开，打开时需要联网，游戏不会自动打开。页面可能展示本游戏和其他玩家发布的内容，具体展示与互动规则以微信游戏圈为准。本游戏不读取、发布、点赞或评论游戏圈中的内容，也不会上传你的昵称、头像或游戏存档；你在页面内的浏览、互动等行为由微信按其规则处理。打开失败不会影响闯关、奖励或存档。'
    },
    {
      title: '7. 设备能力',
      body: '音效通过设备扬声器播放，并遵循系统静音设置。只有在你主动保存分享海报时，才会请求将图片写入系统相册；游戏不会读取相册内容，也不会读取与玩法无关的设备信息，或在后台采集、上传任何数据。'
    },
    {
      title: '8. 未成年人',
      body: '游戏不收集任何个人信息，也不包含内购。广告为可选激励内容，只有玩家主动点击“看视频”时才会播放，插屏只在少数返回地图时出现。核心玩法不包含陌生人社交；游戏圈是微信提供的公开社区，只有你主动点击时才会打开，本游戏不读取或上传其中的内容。好友排行默认关闭，只展示一起玩过的微信好友，开启与关闭都由玩家主动操作；分享只在玩家主动操作时触发，不会自动发送。'
    },
    {
      title: '9. 政策更新',
      body: '如果未来增加账号功能、云服务或其它需要联网的能力，我们会在功能上线前更新本政策，并在需要时单独征得你的同意。'
    },
    {
      title: '10. 广告（可选，由你主动触发）',
      body: '游戏只使用微信官方激励视频与插屏广告，不接入第三方广告 SDK、云开发或自建服务器。激励视频只在你主动点击“看视频”按钮后播放，完整观看才会获得金币、提示券、补签卡或猫爪碎片；提前关闭、加载失败或断网都不会获得奖励，也不会扣除任何资源。插屏广告只在少数从结算返回地图时出现，每日次数有限，使用首日不展示，且不会出现在对局、规则卡、分享面板或确认弹窗中。广告由微信广告平台提供，我们不会向广告方提供你的昵称、头像或游戏进度。每日可观看次数与奖励固定写在当前版本中，不通过远程配置下发。即使不观看任何广告，所有关卡、每日挑战、签到与收集内容仍可正常游玩。'
    },
    {
      title: '11. 联系我们',
      body: '如对本政策有疑问，可通过微信小游戏菜单中的「反馈与投诉」入口提交。'
    }
  ],

  // 分享（P1–P3）：文案只包含游戏数据，不出现昵称/头像等个人信息
  shareBrand: '喵喵迷阵',
  shareTagline: '猫咪逻辑方阵',
  shareFoot: '微信搜索「喵喵迷阵」',
  shareFootSub: '离线可玩 · 不收集个人信息',
  shareQrTitle: '微信扫码进入《喵喵迷阵》',
  shareLabelLevel: '主线关卡',
  shareLabelDaily: '每日挑战',
  shareLabelAlbum: '猫咪图鉴',
  shareLabelChapter: '章节达成',
  shareLevelHead: '第 %d 关',
  shareChapterHead: '第 %d 章',
  shareDailyHead: '每日挑战',
  shareAlbumHead: '猫咪图鉴',
  shareCleared: '通关啦',
  shareChapterDone: '章节完成',
  shareToday: '今日谜题',
  shareDateTitle: '%d月%d日',
  shareStreakPill: '连胜 %d 天',
  shareBestStreak: '最佳 %d 天',
  shareTotalDays: '累计 %d 天',
  shareCollected: '已收集 %d / %d',
  shareStatTime: '用时',
  shareStatMoves: '步数',
  shareStatPaws: '猫爪',
  shareStatStreak: '连胜',
  shareStatDays: '累计天数',
  shareStatBoard: '棋盘',
  shareStatDiff: '难度',
  shareBoardSize: '%d × %d',
  shareChapterRange: '主线关卡 · 第 %d–%d 关',
  shareLevelTitle: '我在《喵喵迷阵》通关第 %d 关，用时 %s！',
  shareChapterTitle: '我完成了《喵喵迷阵》第 %d 章！',
  shareDailyTitle: '我在《喵喵迷阵》完成了 %s 的每日挑战，连胜 %d 天！',
  shareDailyOpenTitle: '今天的《喵喵迷阵》每日挑战，来一起解谜？',
  shareAlbumTitle: '我在《喵喵迷阵》解锁了猫咪「%s」！',
  shareDefaultTitle: '《喵喵迷阵》——猫咪逻辑方阵，离线也能玩！',
  shareSheetTitle: '分享一下',
  shareSheetSub: '分享图只包含游戏数据，不含个人信息',
  shareFriend: '发送给好友',
  shareFriendSub: '通关卡片 · 5:4',
  sharePoster: '分享海报',
  sharePosterSave: '保存海报',
  sharePosterSub: '竖版海报 · 可分享或存相册',
  sharePosterSaveSub: '竖版海报 · 保存到相册',
  shareCancel: '取消',
  sharePreparing: '正在生成分享图…',
  shareOffline: '分享需要网络连接',
  shareUnsupported: '当前微信版本暂不支持分享',
  sharePosterSaved: '海报已保存到相册',
  sharePosterDenied: '未获得相册权限，未保存海报',
  sharePosterFail: '保存失败，请稍后再试',
  sharePosterUnsupported: '当前微信版本暂不支持海报',
  shareLockedChapter: '分享的章节尚未解锁',

  // 首次付费排除确认
  excludeConfirmTitle: '要自动排除空格吗？',
  excludeConfirmBody1: '不用选格，只标确定空格，不删猫。',
  excludeConfirmBody2: '本次 %d 金币；撤销不退金币。',
  excludeConfirmCancel: '取消',
  excludeConfirmOk: '确认排除',

  // 每日挑战退出确认
  dailyExitTitle: '先回去吗？',
  dailyExitBody1: '这局每日挑战的进度会保存，',
  dailyExitBody2: '下次可以从「每日挑战」继续。',
  dailyExitCancel: '继续挑战',
  dailyExitOk: '保存并退出',

  // S8 好友排行（只展示微信好友，不设奖励）
  rankTitle: '好友排行',
  rankTabDaily: '今日挑战',
  rankTabMain: '主线进度',
  rankIntroTitle: '和微信好友比一比',
  rankIntro1: '今日榜按当天首次通关的用时排名，用时越短越靠前；',
  rankIntro2: '用时相同，猫爪越多越靠前。',
  rankIntro3: '主线榜按首次通关的关卡数排名，关数相同名次并列。',
  rankIntro4: '只显示一起玩过的微信好友，不显示陌生人。',
  rankIntro5: '排行榜默认关闭，不设任何奖励。',
  rankPrivacyNote: '开启时会申请好友信息权限，可随时关闭并删除成绩。',
  rankEnable: '开启好友排行',
  rankEnabling: '正在开启…',
  rankDeniedTitle: '还需要好友权限',
  rankDeniedBody1: '微信尚未允许本游戏读取好友排行数据。',
  rankDeniedBody2: '可以到设置里重新允许，或先返回单机游玩。',
  rankOpenSetting: '去设置开启',
  rankBack: '先返回',
  rankDisable: '关闭好友排行',
  rankUnsupportedTitle: '当前微信版本暂不支持好友排行',
  rankUnsupportedBody: '不影响闯关、每日挑战和其它功能。',
  rankLoading: '正在加载好友排行…',
  rankEmpty: '还没有好友上榜',
  rankEmptySub: '好友开启排行并完成挑战后，会出现在这里。',
  rankError: '好友排行暂时加载失败',
  rankErrorSub: '请检查网络后点右上角刷新重试。',
  rankAuthError: '好友权限不可用',
  rankAuthErrorSub: '请到设置中允许好友信息权限，再刷新重试。',
  rankMe: '我',
  rankNoDaily: '今日还未通关',
  rankNoMain: '还没有通关记录',
  rankDailyScore: '用时 %s · %d 爪',
  rankMainScore: '已通关 %d 关',
  rankRefresh: '刷新',
  rankSettings: '排行设置',
  rankNote: '仅显示微信好友成绩 · 不设奖励',
  rankSettingsTitle: '排行设置',
  rankSettingsSub: '关闭后会删除托管成绩，处理失败会稍后重试。',
  rankToggleLabel: '参与好友排行',
  rankToggleSub: '只上传游戏成绩，不上传昵称头像',
  rankDeleteLabel: '删除我的排行成绩',
  rankDeleteSub: '并关闭好友排行；本地关卡进度不受影响。',
  rankSheetDone: '完成',
  rankDeleteConfirmTitle: '关闭好友排行？',
  rankDeleteConfirmBody1: '关闭后会删除已托管的好友榜成绩，',
  rankDeleteConfirmBody2: '本地进度与奖励不受影响，删除失败会联网重试。',
  rankDeleteConfirmOk: '关闭并删除',
  rankDeleteConfirmCancel: '保留',
  rankOffline: '好友排行需要网络连接',
  rankActionFail: '操作失败，请稍后再试',
  rankRemoved: '已关闭好友排行并清理成绩',
  rankEnabled: '好友排行已开启',

  version: 'v%s · %s'
};
