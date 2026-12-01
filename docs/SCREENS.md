# 截图从哪里来

首页的 9 张图来自八个项目运行时的页面。地形的高程和洼深各拍一张，使用同一块默认地形和同一选点，浏览器里的分隔线控制两张图各显示多少。

| 文件 | 拍摄内容 |
| --- | --- |
| slot.jpg | SlotMosaic 中的一次真实求解。默认样例的校准室在周一第 2 节停用，被移动的课程用暖色表示。 |
| basin.jpg / depth.jpg | BasinSketch 的栅格画布。前者显示原始高程，后者显示溢流面与地面的高度差。 |
| tone.jpg | ToneWeft 原创曲《铜阶》的工作区。图中有时间、频率、探针和已应用的选区。 |
| frame.jpg | FrameQuarry 将原创短片 Four Horizons 定位到第 4 秒后拍摄的播放器。 |
| branch.jpg | BranchGlass 二分排错课的提交图及历史区。 |
| trace.jpg | TraceTrellis 完成两份自带性能记录读取后的火焰图面板。 |
| queue.jpg | QueueWeave 在默认客流下计算出的两套队长曲线。 |
| folio.jpg | FolioDelta 图片对照示例的第一条变化，读取自两份程序生成的 Word 文件。 |

重拍需要 Playwright 和 Chromium。脚本为每个应用创建隔离页面，等待数据载入，再对对应面板截图。默认访问作品的公开演示。字体、浏览器版本和操作系统可能改变像素细节。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node tools/capture.mjs
node tools/capture.mjs basin depth
node tools/browser-smoke.mjs
```

本地开发时，`PORTFOLIO_PREVIEW_URLS` 可设成项目名到本机运行地址的 JSON 对象。浏览器使用现有的 Chromium 时可以指定 `BROWSER_BIN`。测试验证中英文项目链接、筛选、搜索、地图控件、窄屏及禁用 JavaScript 后的页面。
