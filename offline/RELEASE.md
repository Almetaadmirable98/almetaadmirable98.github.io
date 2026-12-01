解压后运行 ZIP 根目录的 **Portfolio.exe**（Windows）或 **Portfolio**（Linux / macOS）。它会在浏览器中打开作品集。七个项目的样例、网页及 Word 比较需要的 Python 运行包都在本地，首次启动可以断网。

| 电脑 | 下载文件 | 构建与验证 |
| --- | --- | --- |
| Windows x64 | TTKK-Portfolio-windows-x64.zip | Windows runner 解压并运行，浏览器验证七个工具 |
| Linux x64 | TTKK-Portfolio-linux-x64.zip | Linux runner 解压并运行，浏览器验证七个工具 |
| Apple 芯片 Mac | TTKK-Portfolio-macos-arm64.zip | 交叉编译，逐文件校验；本次发行未在 Apple 芯片实机运行 |

**SHA256SUMS** 可校验整份下载。每个 ZIP 内另有逐文件校验表、精确源码提交和第三方运行库说明。源码链接和 GitHub 主页需要网络。

Extract the entire archive and run the included launcher. The first launch works offline, including the Python runtime for comparing two Word files. Windows x64 and Linux x64 are exercised end-to-end under Chromium. The macOS ARM64 launcher is cross-compiled for this release.
