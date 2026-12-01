const progress = (completed = [], finished = false) => ({
  completed, answers: {}, finished, canFinish: finished, started: Boolean(completed.length),
});
const problem = (id, label, url) => ({ id, label, url });
const training = (id, title, summary, category, dueDate, blocks, state) => ({
  id, title, summary, category, dueDate, blocks, progress: state, kind: 'training',
  problemCount: blocks.flatMap(block => block.problems || []).length,
  questionCount: blocks.flatMap(block => block.questions || []).length,
});
const resource = (id, title, summary, category, date, text) => ({
  id, title, summary, category, updatedAt: date + 'T04:00:00Z', kind: 'resource',
  blocks: [{ id: 'reading', type: 'text', title: '阅读笔记', text }],
});

export const demo = [
  training('demo-dp', '动态规划入门训练', '从状态定义和转移方程出发，练习背包问题、序列 DP 与基础区间 DP。', '动态规划', '2026-12-08', [
    { id: 'intro', type: 'text', title: '训练目标', text: '写出状态含义和转移方程，再分析时间和空间复杂度。建议从一维 DP 开始，再尝试优化背包的空间用量。' },
    { id: 'practice', type: 'problems', title: '动态规划基础题单', problems: [
      problem('dp-1', '数字三角形', 'https://www.luogu.com.cn/problem/P1216'),
      problem('dp-2', '采药', 'https://www.luogu.com.cn/problem/P1048'),
      problem('dp-3', '最长上升子序列', 'https://leetcode.cn/problems/longest-increasing-subsequence/'),
      problem('dp-4', '石子合并', 'https://www.luogu.com.cn/problem/P1880'),
      problem('dp-5', '零钱兑换', 'https://leetcode.cn/problems/coin-change/'),
      problem('dp-6', '分割等和子集', 'https://leetcode.cn/problems/partition-equal-subset-sum/'),
    ] },
    { id: 'feedback', type: 'survey', title: '训练反馈', questions: [
      { id: 'q1', label: '本次训练中，哪一道题的状态转移最难理解？', options: [] },
    ] },
  ], progress(['dp-1', 'dp-2'])),
  training('demo-graph', '图论基础 · 搜索与最短路', '复习 DFS、BFS 的基本用法，逐步过渡到带权图上的最短路问题。', '图论', '2026-12-12', [
    { id: 'practice', type: 'problems', title: '图论基础题单', problems: [
      problem('g-1', '迷宫', 'https://www.luogu.com.cn/problem/P1605'),
      problem('g-2', '马的遍历', 'https://www.luogu.com.cn/problem/P1443'),
      problem('g-3', '单源最短路径', 'https://www.luogu.com.cn/problem/P4779'),
      problem('g-4', '最短路问题', 'https://www.luogu.com.cn/problem/P1144'),
    ] },
  ], progress()),
  training('demo-warmup', '基础算法热身', '用二分、前缀和与排序完成热身，熟悉提交与复盘流程。', '基础算法', '2026-11-28', [
    { id: 'practice', type: 'problems', title: '热身题单', problems: [
      problem('b-1', '二分查找', 'https://leetcode.cn/problems/binary-search/'),
      problem('b-2', '区间和检索', 'https://leetcode.cn/problems/range-sum-query-immutable/'),
      problem('b-3', '排序数组', 'https://leetcode.cn/problems/sort-an-array/'),
    ] },
  ], progress(['b-1', 'b-2', 'b-3'], true)),
  resource('demo-template', 'ACM 常用算法模板', '整理搜索、并查集、最短路等算法的适用条件和实现要点。', '算法模板', '2026-11-24',
    '并查集：适合维护连通分量，使用路径压缩和按大小合并。\n\nDijkstra：处理非负边权的单源最短路。使用优先队列并跳过已经失效的距离记录。\n\nBFS：处理无权图最短路，结点入队时即标记为已访问。'),
  resource('demo-review', '区域赛赛后复盘', '从选题、调试和时间分配三个角度梳理比赛过程。', '训练复盘', '2026-11-21',
    '读题后先按可解性排序，再安排上机顺序。\n\n调试时优先构造最小反例，保留会让程序出错的样例。\n\n赛后补题，记录遗漏的条件和可复用的思路。'),
  resource('demo-guide', '基地新人训练指南', '从配置编程环境到规划第一周的练习。', '入门指南', '2026-11-18',
    '准备支持 C++17 或更新版本的编译器。\n\n选择一个在线评测平台完成第一次提交，并记录常见的评测结果。\n\n每周留出固定时间复盘本周做过的题目。'),
].map(item => ({ ...item, teamId: 0, attachments: [], team: { id: 0, name: '示例训练队', canManage: false } }));
