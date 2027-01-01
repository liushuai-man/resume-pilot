# 缩略图-预览功能实现方案

## 核心原则

**不存储图片，采用 CSS 缩放实时渲染。**

- 缩略图 = 真实简历预览组件 + CSS `transform: scale()` + `overflow: hidden`
- 不生成 Canvas / SVG / 截图，不额外存储缩略图文件
- 任何样式/数据变更实时反映在缩略图上

## 当前实现

首页 HistoryResume 和模板卡片通过 ThumbnailPreview 复用 DocumentPreview 的第一页。预览弹窗展示整份文档。
创建、自动保存和手动保存只更新数据，不写截图，不清理历史图片。模板 API 只读已有图片字段及布局，离线生成见[开发说明](../operations/development.md)。

编辑器使用当前内存文档，历史卡片使用卡片对应的文档。游客和登录用户共用 PrintDocument 与专用打印页的分页布局，等待字体和图片后打开打印对话框。选择“另存为 PDF”、A4、无边距、背景图形并关闭页眉页脚。输出字体取决于客户端。旧 GET /api/resume/:id/export-pdf 保留鉴权及归属校验，向所有者返回 HTTP 410，旧页面需刷新。

对于已有的 `_markdown.version = 1` 文档，首页和打印复用 Markdown 区域渲染，按浏览器原生分栏内容流分页。旧版表单仅提供只读预览和打印，不把 Markdown 写回为结构化简历。解析失败时显示错误，禁止打印空文档。
