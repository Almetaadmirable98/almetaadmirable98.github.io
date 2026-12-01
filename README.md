# TTKK-TK · 项目作品集

**[打开中文作品集](https://ttkk-tk.github.io/)**　·　[English portfolio](https://ttkk-tk.github.io/en/)　·　[GitHub 个人主页](https://github.com/TTKK-TK)

八个在线工具都有可运行演示、源码和可复现的验证方法。首页可以拖动地图分隔线，在同一块地形的两张实测截图之间切换。目录按用途筛选，也可以搜索技术和作品名。

**[下载 Windows x64 离线版（13.0 MB）](https://github.com/TTKK-TK/TTKK-TK.github.io/releases/download/offline-v1.0.0/TTKK-Portfolio-windows-x64.zip)** · [Linux、Apple 芯片 Mac 和校验清单](https://github.com/TTKK-TK/TTKK-TK.github.io/releases/tag/offline-v1.0.0)。解压后打开 `Portfolio.exe`，七个工具及 Word 比较所需的运行包都从本机读取。[构建与断网验收](offline/README.md)

## 本地预览

```sh
node tools/serve.mjs
node --test
node tools/build.mjs --check
```

打开 <http://127.0.0.1:4179>。两种语言的 HTML 已生成，浏览作品和查看验证入口无需 JavaScript。筛选、搜索和交互地图使用原生浏览器接口。

项目条目位于 [data/projects.mjs](data/projects.mjs)。修改后运行 `node tools/build.mjs` 更新中英文页面。[截图说明](docs/SCREENS.md)列出实际来源和重拍方式。网站直接使用本仓库中的资源，无第三方字体或流量分析服务。
