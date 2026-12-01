# xcpc-plugin-luogu

[XCPC Workstation](https://github.com/lihaoze123/xcpc-workstation) 的洛谷（Luogu）OJ 数据源插件（`capabilities = ["oj_source"]`）。

## 功能特性

- **过题与提交同步**：同步洛谷过题进度、提交记录与 Elo Rating，支持无 Cookie 优雅降级与可选网页登录 / 手动 Cookie 凭据。
- **原生 8 档难度**：内置洛谷原生难度色标（入门 → NOI/NOI+/CTSC，含青色「提高」档），与技能树及内置题单自动联动。
- **比赛与题面导入**：拉取近期公开比赛列表，支持解析洛谷题面链接并导入题面与样例。

## 安装

在 XCPC Workstation 中前往 **设置 → 插件 → 添加 OJ…** 即可直接从默认索引一键安装，或在 [Releases](https://github.com/lihaoze123/xcpc-plugin-luogu/releases) 下载 `.zip` 后通过 `xcpc plugin install` / 桌面端本地导入。

## 开发与测试

```bash
npm test
npm run pack
```

## License

MIT
