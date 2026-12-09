/**
 * 全局常量与可调数值。
 * 数值改动集中在这里，避免散落到业务代码。
 */
module.exports = {
  APP_NAME: '喵喵迷阵',
  VERSION: '1.1.2',
  STAGE: 'S8',

  SAVE_KEY: 'md:save:v1',
  SAVE_BAK_KEY: 'md:save:bak',
  SAVE_SCHEMA: 4,
  // 主线内容版本：600 关章节制替换旧 300 关顺序制。
  // 旧档主线 completed/unlocked/lastLevel/resume 不再适用于新题面，
  // 规范化时重置主线进度，金币/图鉴/每日/签到等侧线数据保留。
  CONTENT_VERSION: 6,
  SAVE_DEBOUNCE_MS: 800,

  INITIAL_COINS: 100,
  INITIAL_TICKETS: 3,
  INITIAL_MAKEUP_CARDS: 0,

  // S2 结算
  LEVEL_COINS: 20,          // 首次通关基础金币
  LEVEL_PERFECT_BONUS: 0.5, // 三爪（无提示、无错格）加成
  RESULT_DELAY: 0.7,        // 通关后停留展示秒数，再进结算

  // S2 提示：优先扣提示券，没有券时可花金币代付
  HINT_COIN_COST: 45,
  // S7 第二提示：排除固定从金币扣除，不使用提示券
  EXCLUDE_COIN_COST: 15,

  // S7 分享海报：包内固定小程序码，只作入口，不联网、不记录邀请关系
  SHARE_QR_ENABLED: true,
  SHARE_QR_PATH: 'assets/share/entry-code.png',

  // S5.1 新手保护（只作用于主线前若干关）
  FREE_HINT_LEVELS: 10,     // 前 10 关提示免费
  MERCY_LEVELS: 5,          // 前 5 关不设失误上限（当前版本本来就不会因失误失败）
  IDLE_HINT_SECONDS: 20,    // 连续无操作多久后给一次温和提示
  TAP_HINT_LEVELS: 10,      // 前 10 关为引导关，显示位置级操作引导
  TAP_HINT_SECONDS_MIN: 3,  // 第 1 关无操作多久后提示“点两下”
  TAP_HINT_SECONDS_MAX: 10, // 第 10 关无操作多久后提示“点两下”（关卡越往后越放宽）

  CHAPTER_SIZE: 20,
  CHAPTER_COUNT: 30,

  // S4 起使用真实解锁链：通关第 N 关才解锁第 N+1 关。
  UNLOCK_ALL: false,

  // S5 每日挑战：全服同一套本地日历池，周日用 T4 池
  DAILY_BASE_COINS: 80,
  DAILY_STREAK_STEP: 10,
  DAILY_STREAK_BONUS_MAX: 70,
  DAILY_FRAGMENT_MIN: 1,
  DAILY_FRAGMENT_MAX: 2,
  DAILY_HISTORY_DAYS: 31,
  TIME_ROLLBACK_TOLERANCE_MS: 60 * 1000,

  // S5 签到：7 日循环 + 累计里程碑
  SIGNIN_REWARDS: [
    { coins: 20, tickets: 0, fragments: 0 },
    { coins: 30, tickets: 0, fragments: 0 },
    { coins: 40, tickets: 1, fragments: 0 },
    { coins: 50, tickets: 0, fragments: 0 },
    { coins: 60, tickets: 0, fragments: 0 },
    { coins: 80, tickets: 0, fragments: 0 },
    { coins: 120, tickets: 1, fragments: 1 }
  ],
  SIGNIN_MILESTONES: [
    { days: 7, coins: 50, tickets: 1, makeup: 0 },
    { days: 14, coins: 80, tickets: 0, makeup: 1 },
    { days: 30, coins: 120, tickets: 1, makeup: 0 },
    { days: 60, coins: 180, tickets: 0, makeup: 1 },
    { days: 100, coins: 300, tickets: 2, makeup: 0 }
  ],
  MAKEUP_WEEKLY_LIMIT: 1,
  MAKEUP_CARD_COST: 100,

  // S5 图鉴
  CRAFT_FRAGMENT_COST: 3,
  ACHIEVEMENT_CAT_THRESHOLD: 6,

  // S5 成就（奖励需在成就页手动领取）
  ACHIEVEMENTS: [
    { id: 'first_clear', type: 'clears', target: 1, coins: 50, tickets: 0 },
    { id: 'clear_50', type: 'clears', target: 50, coins: 100, tickets: 0 },
    { id: 'clear_150', type: 'clears', target: 150, coins: 180, tickets: 1 },
    { id: 'clear_300', type: 'clears', target: 300, coins: 300, tickets: 2 },
    { id: 'clear_600', type: 'clears', target: 600, coins: 600, tickets: 3 },
    { id: 'perfect_20', type: 'perfects', target: 20, coins: 150, tickets: 1 },
    { id: 'daily_7', type: 'daily', target: 7, coins: 120, tickets: 1 },
    { id: 'signin_7', type: 'signin', target: 7, coins: 100, tickets: 1 },
    { id: 'collection_8', type: 'collection', target: 8, coins: 160, tickets: 1 },
    { id: 'collection_16', type: 'collection', target: 16, coins: 300, tickets: 2 }
  ],

  // S5 商店（只收金币，不接支付）
  SHOP_ITEMS: [
    { id: 'ticket', type: 'ticket', price: 45, amount: 1 },
    { id: 'makeup', type: 'makeup', price: 100, amount: 1 },
    { id: 'skin-mint', type: 'skin', price: 300, amount: 1 },
    { id: 'skin-sakura', type: 'skin', price: 500, amount: 1 },
    { id: 'skin-night', type: 'skin', price: 800, amount: 1 }
  ],

  // S6 广告：只接微信官方激励视频/插屏，不接第三方 SDK。
  // 广告位 ID 是客户端可见配置；广告未审核或平台不可用时入口自动隐藏。
  ADS_ENABLED: true,
  AD_INTERSTITIAL_ENABLED: true,
  // 开发者工具没有真实广告环境，调用真实广告位会报
  // operateWXDataForAd:fail system apperror；这里跳过 SDK 调用，
  // 入口保留并提示用真机预览。真机不受影响。
  AD_BLOCK_DEVTOOLS: true,
  AD_UNITS: {
    // 一个激励视频位服务四个奖励场景：结算翻倍/提示补给/每日宝箱/补签卡补给
    rewarded: 'adunit-ef030453ad9cd42f',
    interstitial: 'adunit-0fcdf1ec93355317'
  },
  AD_LIMITS: {
    unlockClears: 10,          // 完成 10 关前不出现任何广告入口
    mainLevelMin: 11,          // 主线结算翻倍从第 11 关起
    dailyTotal: 8,             // 激励视频每日总次数
    result: 3,                 // 结算翻倍
    hint: 5,                   // 提示补给
    chest: 1,                  // 每日宝箱
    makeupPerWeek: 1,          // 补签卡补给，每自然周
    interstitialDaily: 3,
    interstitialGapMs: 120000, // 两次插屏至少间隔 120 秒
    retryMax: 2,
    cooldownMs: 60000          // 加载失败后隐藏入口 60 秒
  },
  AD_REWARDS: {
    chestCoins: 30,
    chestFragments: 1
  },

  // 无尽模式：第 2 章 20/20 后解锁；两种模式共用一套每日题序。
  // 限时按每层独立倒计时，误放扣时；悠闲不限时，误放 4 次结束。
  ENDLESS_UNLOCK_CLEARS: 40,
  ENDLESS_FLOOR_SECONDS: { 6: 90, 7: 120, 8: 150, 9: 180 },
  ENDLESS_MISTAKE_PENALTY_MS: 5000,
  ENDLESS_CASUAL_MAX_MISTAKES: 4,
  ENDLESS_COINS_PER_FLOOR: 6,
  ENDLESS_DAILY_COIN_CAP: 120,

  // S8 好友排行：只用微信托管数据 + 开放数据域，不接后端/云开发
  LEADERBOARD_KEY_DAILY: 'md_daily_v1',
  LEADERBOARD_KEY_MAIN: 'md_main_v1',
  LEADERBOARD_KEY_ENDLESS_TIMED: 'md_endless_time_v1',
  LEADERBOARD_KEY_ENDLESS_CASUAL: 'md_endless_casual_v1',
  LEADERBOARD_TOP_N: 10,
  // 排行入口开关；保留悬停能力，遇平台问题可随时改回 false 隐藏入口
  LEADERBOARD_ENTRY_ENABLED: true,

  // 游戏圈：只经微信 PageManager 打开，不预加载、不自动打开。
  // openlink 来自开发者后台已发布的游戏圈内容，必须原样保留，不能改写或拼接。
  GAME_CLUB_ENABLED: true,
  GAME_CLUB_OPENLINK: '-SSEykJvFV3pORt5kTNpS8slozdN2aUcvTO5_GBJwTc7fq-Mrl8aMKkxJrAyK_dwJFNm-OkiTUx-6t7kzwX5D-_HC4P4oLmuGb0bZTGteugNx5OCy6wA2Pwg8yaUhY2gXhkm9zCJCrHEt9DBdwApoNE2Op0v-gSDFvSN2tQoaWlI7xqPgDEziUs-8sABR4PMi76ZLAL2jPrMtbUN_DihE8GBzubGT0htoeY8tzpqfh9xsIg4Xt77auXuJuDWhyk4hdrfXM3izpwxT7Jg-S8T6wMC3MQbpHZqG2bdFH2fWoAUuTumS7JFreS_BVTrVVyE-iN703RcTwjdDP1k8VPBMQ'
};
