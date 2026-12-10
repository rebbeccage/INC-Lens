# INC Lens

塑料公约案文对照与修订工具。纯静态网页，无需后端、数据库或 API 密钥。

## 打开或安装

[打开 INC Lens](https://rebbeccage.github.io/INC-PactLens/)

| 设备 | 安装方法 |
| --- | --- |
| Android 手机或平板 | 在 Chrome 中打开上方网址，点菜单 → 添加到主屏幕 → 安装。如果设备仅提供创建快捷方式，也可从该入口启动。 |
| iPhone 或 iPad | 用 Safari 打开上方网址，点分享 → 添加到主屏幕 → 添加。如出现“作为网页 App 打开”，请启用。 |
| Mac | macOS 14 或以上可在 Safari 中点“文件 → 添加到程序坞”。macOS 12 或以上也可[下载 Mac 应用](https://github.com/rebbeccage/INC-PactLens/raw/refs/heads/main/downloads/INC-Lens-macOS.zip)，解压后将 INC Lens 拖入“应用程序”。该包同时支持 Apple 芯片和 Intel，采用本地签名，未经 Apple 公证。如系统阻止打开，可使用上方网页安装方式。 |
| Windows 或其他桌面设备 | 用 Chrome 打开网址，选择菜单 → 投放、保存和分享 → 将网页安装为应用，或使用地址栏的安装图标。 |

首次打开需要联网。手机和桌面应用均使用同一线上案文库。研究稿和标黄保存在使用它们的浏览器或应用中；在不同设备或应用之间转移前请导出 Word。

## 功能

- 按 INC 会议浏览 20 份案文，可按语言筛选，支持中英文检索、语言切换和条款定位。
- 对照模式按“删除、新增、表述替换”查看差异及原文证据。
- 修订模式编辑左稿；清理预览仅显示最终正文。
- Word 可导出保留原生修订的修订版，或不含修订标记的清理版。
- 研究稿保存在当前浏览器。

## 上传到 GitHub

1. 解压更新包，打开 [INC-PactLens 仓库](https://github.com/rebbeccage/INC-PactLens)，确认当前分支为 `main`。
2. 选择 **Add file → Upload files**。拖入解压目录里的文件和子目录，保留相对路径。Mac 可按 Command + Shift + . 显示隐藏文件。
3. 填写提交标题 `Speed up mobile loading and add installable INC Lens apps`，点 **Commit changes**。
4. 在 **Settings → Pages** 查看既有发布方式。若为 **Deploy from a branch**，确认分支为 `main`、目录为 `/ (root)`。在 **Actions** 中等待 **pages build and deployment** 显示绿色完成。
5. 打开上方站点，刷新后从首页进入工作台。仓库 README 中的 Mac 下载入口应能直接取得 ZIP。

案文更新后，从仓库根目录运行 `node scripts/prepare-library.mjs` 刷新轻量目录和压缩正文，并同步新增封面的 WebP 预览。然后按 [维护流程](AGENTS.md) 检查。

## 本地预览

在本文件夹打开终端，执行：

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

浏览器打开 <http://localhost:8080/>。

## 数据与隐私

研究稿和此前导入的文本仅保存在原浏览器中。导出 Word 在浏览器内完成；清除浏览器数据或更换域名前，请先导出稿件。

本发布包不含本机路径、凭据、浏览器记录或 Git 历史。预置附件的发布副本已清除个人编辑信息及本地路径等隐藏元数据，正文保持不变。启用网页发布后，站点会提供这些预置案文和附件；仓库私有不代表网页私有。

## 开发与许可

Node.js 22+ 可运行 `npm run check`、`npm test`、`npm run build`，构建结果位于 `_site/`。

案文说明见 [文件目录](docs/SOURCE_DOCUMENTS.md)，功能说明见 [研究功能](docs/RESEARCH_FEATURES.md)。第三方组件遵循 [各自许可](THIRD_PARTY_NOTICES.md)；本项目不对案文材料另行授予许可。
