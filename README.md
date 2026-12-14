# INC Lens

塑料公约案文对照与修订工具。纯静态网页，无需后端、数据库或 API 密钥。

## 打开或安装

[打开 INC Lens](https://rebbeccage.github.io/INC-PactLens/) · [下载 Mac 版 1.1（ZIP）](https://github.com/rebbeccage/INC-PactLens/raw/refs/heads/main/downloads/INC-Lens-macOS.zip?v=1.1)

| 设备 | 安装方法 |
| --- | --- |
| Android | 用 Chrome 打开网站，选择“添加到主屏幕”，按提示安装或创建快捷方式。 |
| iPhone 或 iPad | 用 Safari 打开网站，选择“分享 → 添加到主屏幕 → 添加”。 |
| Mac | 解压下载的 ZIP，将 INC Lens 拖入“应用程序”。更新时先退出旧版，再替换同名应用。 |
| Windows | 用 Chrome 打开网站，选择地址栏的安装图标，按提示安装。 |

Mac 版支持 macOS 12 及以上的 Apple 芯片和 Intel 机型。安装包采用本地签名，未经 Apple 公证。若系统阻止打开，可直接使用网页版，或在 macOS 14 及以上通过 Safari 的“文件 → 添加到程序坞”安装。

各端均需联网访问同一网站。网站更新后，重新打开应用即可使用新版对照功能。Mac 版 1.1 也支持按 ⌘R 重新载入当前页面。手机端无需重新安装。

## 功能

- 按会议和语言浏览 20 份案文，支持中英文检索、语言切换和条款联动。
- 对照模式以英文原件核验两份中文案文的变化。主案文用蓝色下划线标出新增，参考案文用红色删除线标出删文。灰线表示只能定位到段落。
- “有什么区别”按删除、新增、表述替换汇总变化，包含方括号变化。对照中文时，摘要显示中文，可定位译文并展开英文依据。
- 修订模式可编辑主案文、查看修订痕迹、预览清理版，或导出带修订痕迹的 Word 文件及清理版。

## 维护与更新

更新网站时，保留文件的相对路径。Mac 安装包存放在 `downloads/INC-Lens-macOS.zip`，上传时保留这个 ZIP。上传后可从上方入口下载新安装包。网站完成部署后，应用才能加载新的对照功能。

更新案文后，在仓库根目录运行 `node scripts/prepare-library.mjs` 刷新目录和压缩正文，同步新增封面的 WebP 预览，再按[维护流程](AGENTS.md)检查。

## 本地预览

在仓库根目录执行以下命令。

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

浏览器打开 <http://localhost:8080/>。

## 数据与隐私

研究稿、标黄和此前导入的文本仅保存在当前浏览器或应用中，不会跨设备同步。更换设备、应用或域名，或清除数据前，请先将研究稿导出为 Word。

本发布包不含本机路径、凭据、浏览器记录或 Git 历史。预置附件的发布副本已清除个人编辑信息及本地路径等隐藏元数据，正文保持不变。启用网页发布后，站点会提供这些预置案文和附件。请单独核对网页的访问权限。

## 开发与许可

Node.js 22+ 可运行 `npm run check`、`npm test`、`npm run build`，构建结果位于 `_site/`。

案文说明见 [文件目录](docs/SOURCE_DOCUMENTS.md)，功能说明见 [研究功能](docs/RESEARCH_FEATURES.md)。第三方组件遵循 [各自许可](THIRD_PARTY_NOTICES.md)。本项目不对案文材料另行授予许可。
