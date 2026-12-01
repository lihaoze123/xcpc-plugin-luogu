# xcpc-plugin-luogu

[XCPC Workstation](https://github.com/lihaoze123/xcpc-workstation) 的洛谷（Luogu）OJ 数据源插件（`capabilities = ["oj_source"]`）。

## 功能特性

- **公开过题与 Elo 同步（无需登录）**：仅读取洛谷公开主页的过题列表与 Elo Rating，不收集账号 Cookie，也不抓取 `/record/list` 提交记录，严格遵循洛谷社区规范。
- **原生 8 档难度**：内置洛谷原生难度色标（入门 → NOI/NOI+/CTSC，含青色「提高」档），与技能树及内置题单自动联动。
- **比赛与单题导入**：拉取近期公开比赛列表，支持手动解析洛谷题面链接并导入单道题面与样例。

## 安装

在 XCPC Workstation 中前往 **设置 → 插件 → 添加 OJ…** 即可直接从默认索引一键安装，或在 [Releases](https://github.com/lihaoze123/xcpc-plugin-luogu/releases) 下载 `.zip` 后通过 `xcpc plugin install` / 桌面端本地导入。

## 开发与测试

```bash
npm test
npm run pack
```

## License

MIT
